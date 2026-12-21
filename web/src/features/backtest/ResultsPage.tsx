import { useIsMutating, useMutationState, useQuery } from "@tanstack/react-query"
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { api } from "@/lib/api"
import { shiftTimes, useZoneOffset } from "@/lib/sessionZone"
import { useConfigStore } from "@/store/configStore"
import { useLayoutStore } from "@/store/layoutStore"
import { StatCard, ACCENTS, GOOD, CRITICAL, NEUTRAL } from "@/components/cards/StatCard"
import {
  WatchlistPanel, MarketSummaryPanel, TradeStatsPanel, AccountSummaryPanel, AlertsPanel,
} from "@/components/panels/MarketPanels"
import { TradeLogTable } from "@/components/tables/TradeLogTable"
import {
  PositionsTable, OrdersTable, OrderHistoryTable, BalanceHistoryTable,
  TradingJournalTable, openPositionCount,
} from "@/components/tables/TradingPanels"
import { CandlestickPatternsTable } from "@/components/tables/CandlestickPatternsTable"
import { ChartPatternsTable } from "@/components/tables/ChartPatternsTable"
import { MonthlyReturnsHeatmap } from "@/components/charts/MonthlyReturnsHeatmap"
import { OptimizerPanel } from "@/components/tables/OptimizerPanel"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { ResultsTabStrip } from "@/features/backtest/ResultsTabStrip"
import { Card } from "@/components/ui/card"
import { LoadingBlock } from "@/components/ui/loader"
import { FlaskConical, FlaskRound,
  TrendingUp, TrendingDown, Trophy, Gauge,
  // The page already imports a CandlestickChart component; alias the icon.
  CandlestickChart as CandlestickIcon,
  // Every tab's icon is declared here again: the strip shows each one inline
  // whenever it fits, and only folds the rest into its menu.
  ClipboardList, BarChart3, CalendarDays, LineChart, Shapes, Sparkles, Waves,
  Sigma, Hash, ArrowUpRight, ArrowDownRight,
  // The reference's trading dock.
  Wallet, Inbox, History, Landmark, NotebookPen,
  // The collapsible right rail.
  ChevronsLeft, ChevronsRight, Star, Bell, Activity, LayoutGrid, GitCompareArrows,
} from "lucide-react"
import { DivergencesTable } from "@/components/tables/DivergencesTable"
import { useTimeframeDivergences } from "@/features/backtest/useTimeframeDivergences"
import { ClustersTable } from "@/components/tables/ClustersTable"
import { useKeyLevels, useTimeframeTrend } from "@/features/backtest/useChartContext"
import { useCvdClusters } from "@/features/backtest/useCvdClusters"
import { useCompositeBars } from "@/features/backtest/useCompositeBars"
import { MultiChartGrid } from "@/features/backtest/MultiChartGrid"
import { useFollowLive } from "@/features/backtest/useFollowLive"
import { useLiveSession } from "@/features/live/useLiveSession"
import { PaperTradingPanel } from "@/features/live/PaperTradingPanel"
import { ResearchPanel } from "@/features/backtest/ResearchPanel"
import { RunGauge, RunProgress } from "@/features/backtest/RunGauge"
import { RUN_BACKTEST_KEY } from "@/features/backtest/useRunBacktest"

/**
 * The four Plotly charts are split out of the main bundle.
 *
 * plotly.js is 96 MB installed and roughly 4.5 MB of the 5.19 MB production
 * bundle -- by far the largest thing the app ships. Every visitor was
 * downloading and PARSING all of it before anything appeared, and measured cold
 * on the deployed site that cost 6.57s to first render: 1.9s of download and
 * about 4.7s of script evaluation.
 *
 * Nothing here needs it up front. This page returns the "configure a backtest"
 * sentence until a backtest id exists, Live Replay is a table, and Export has no
 * chart at all -- so on first paint there is no Plotly figure on screen in any
 * tab. Splitting it means the chart code is fetched the moment a result is
 * actually rendered, and never for someone who only opens the app.
 *
 * These are the only four modules that import Plotly. WinLossDonut and
 * MonthlyReturnsHeatmap draw with plain SVG and stay in the main chunk, so the
 * summary view is unaffected.
 *
 * Named exports, hence the .then() mapping -- React.lazy resolves `default`.
 */
const CandlestickChart = lazy(() =>
  import("@/components/charts/CandlestickChart").then((m) => ({ default: m.ZonedCandlestickChart })))
const ElliottWaveChart = lazy(() =>
  import("@/components/charts/ElliottWaveChart").then((m) => ({ default: m.ElliottWaveChart })))
const EquityChart = lazy(() =>
  import("@/components/charts/EquityChart").then((m) => ({ default: m.EquityChart })))
const PnlDistributionChart = lazy(() =>
  import("@/components/charts/PnlDistributionChart").then((m) => ({ default: m.PnlDistributionChart })))

/** Shown while a chart chunk is in flight. */
function ChartLoading() {
  return <LoadingBlock label="Loading chart" hint="preparing the plot" />
}

/**
 * Signed dollars, with the minus BEFORE the symbol: -$18.60, not $-18.60.
 *
 * `avg_loss` is the mean of every P&L at or below zero (see
 * src/backtesting/metrics.py), so it arrives negative and a naive `$${n}`
 * prints the sign in the middle of the number.
 */
/**
 * A price move, for the Avg Win / Avg Loss pair.
 *
 * null means there were no trades on that side to average -- not a move of
 * zero. An em dash says "nothing to measure"; "0.0 pts" would claim the
 * trades happened and went nowhere.
 */
const points = (n: number | null | undefined) =>
  n == null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(1)} pts`

const money = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString(undefined, {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })}`


export function ResultsPage() {
  const backtestId = useConfigStore((s) => s.backtestId)
  const resultsTab = useConfigStore((s) => s.resultsTab)
  /** The right rail's open state. Per session rather than persisted: it is a
   *  "give the chart room for a moment" control, not a preference. */
  const [railOpenState, setRailOpenState] = useState(true)
  // Focus mode (store/layoutStore.ts) hides the metric cards and this rail; opening
  // the rail from its collapsed strip ends Focus.
  const focus = useLayoutStore((st) => st.focus)
  const setFocus = useLayoutStore((st) => st.setFocus)
  const railOpen = railOpenState && !focus
  const setRailOpen = (open: boolean) => { if (open) setFocus(false); setRailOpenState(open) }
  const setResultsTab = useConfigStore((s) => s.setResultsTab)
  const [ewScale, setEwScale] = useState<number | "all">("all")

  const summaryQ = useQuery({
    queryKey: ["backtest", backtestId, "summary"],
    // The last result stays on screen while the next loads: unmounting the chart dropped full
    // screen on every timeframe switch (user, 2026-11-30).
    placeholderData: (prev) => prev,
    queryFn: () => api.getBacktest(backtestId!),
    enabled: !!backtestId,
  })
  const tradesQ = useQuery({
    queryKey: ["backtest", backtestId, "trades"],
    // The last result stays on screen while the next loads: unmounting the chart dropped full
    // screen on every timeframe switch (user, 2026-11-30).
    placeholderData: (prev) => prev,
    queryFn: () => api.getTrades(backtestId!),
    enabled: !!backtestId,
  })
  const priceDataQ = useQuery({
    queryKey: ["backtest", backtestId, "price-data"],
    // The last result stays on screen while the next loads: unmounting the chart dropped full
    // screen on every timeframe switch (user, 2026-11-30).
    placeholderData: (prev) => prev,
    queryFn: () => api.getPriceData(backtestId!),
    enabled: !!backtestId,
  })
  // A run on live data whose date range includes today keeps moving.
  useFollowLive(backtestId, summaryQ.data?.data_source)
  // The paper session is driven here, not in its tab, so it keeps getting closed bars
  // whichever tab is open (a hidden tab unmounts, and a session without bars is reaped).
  const live = useLiveSession(priceDataQ.data?.bars)
  // Economic releases over the chart's days and the next 24 h (Feature 8).
  const barsNow = priceDataQ.data?.bars
  const calFrom = barsNow?.[0]?.t.slice(0, 10)
  const calTo = barsNow?.length ? barsNow[barsNow.length - 1].t.slice(0, 10) : undefined
  const calendarQ = useQuery({
    queryKey: ["calendar", calFrom, calTo, "chart"],
    queryFn: () => {
      const next = new Date(`${calTo}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 2)
      const end = next.toISOString().slice(0, 10)
      // The server takes at most 400 days: stretching to today refused every chart of an
      // old date (2026-12-11), and a years-long chart gets its last 400 days of events.
      next.setUTCDate(next.getUTCDate() - 400)
      const floor = next.toISOString().slice(0, 10)
      return api.calendar(calFrom! < floor ? floor : calFrom!, end)
    },
    enabled: !!calFrom && !!calTo, staleTime: 30 * 60_000,
  })

  const equityQ = useQuery({
    queryKey: ["backtest", backtestId, "equity-curve"],
    // The last result stays on screen while the next loads: unmounting the chart dropped full
    // screen on every timeframe switch (user, 2026-11-30).
    placeholderData: (prev) => prev,
    queryFn: () => api.getEquityCurve(backtestId!),
    enabled: !!backtestId,
  })
  // The side panel's 10 / 3 / 1 Leg Deviation sliders. The chart used to ask
  // for the defaults whatever they said, so moving one changed nothing (2026-11-14).
  const dev10 = useConfigStore((s) => s.zigzagDev10)
  const dev3 = useConfigStore((s) => s.zigzagDev3)
  const dev1 = useConfigStore((s) => s.zigzagDev1)
  const zigzagQ = useQuery({
    queryKey: ["backtest", backtestId, "zigzag", dev3, dev10, dev1],
    queryFn: () => api.getZigZag(backtestId!, dev3 / 100, dev10 / 100, dev1 / 100),
    enabled: !!backtestId,
    // Keep the old swings on screen while new ones load, so a slider drag does not blank the chart.
    placeholderData: (prev) => prev,
  })
  // CVD Divergence on every timeframe (2026-12-02/03): loaded only while the chart shows the
  // study or the CVD Divergences tab is open; the chart's count table and the tab share it.
  const [divShown, setDivShown] = useState(false)
  const tfDivergences = useTimeframeDivergences(backtestId ?? undefined, summaryQ.data?.timeframe, { dev3, dev10, dev1 },
                                                divShown || resultsTab === "divergences",
                                                summaryQ.data?.data_source !== "synthetic")
  const [clusterShown, setClusterShown] = useState(false)
  const cvdClusters = useCvdClusters(backtestId ?? undefined, summaryQ.data?.timeframe, { dev3, dev10 },
                                     clusterShown || resultsTab === "divergences",
                                     summaryQ.data?.data_source !== "synthetic")
  const [levelsShown, setLevelsShown] = useState(false)
  const [trendShown, setTrendShown] = useState(false)
  const keyLevelsQ = useKeyLevels(backtestId ?? undefined, levelsShown)
  const trendQ = useTimeframeTrend(backtestId ?? undefined, { dev3, dev10 }, trendShown)
  // Sir's Composite on the chart: the ten composite timeframes, loaded only while the study is on.
  const [compositeShown, setCompositeShown] = useState(false)
  const compositeBars = useCompositeBars(backtestId ?? undefined, summaryQ.data?.timeframe, compositeShown,
                                         summaryQ.data?.data_source !== "synthetic")
  // Volume Footprint (2026-12-20): the run's 1-minute bars, loaded only while the study is on. Same
  // query key as the Composite's 1m, so turning both on fetches once.
  const [footprintShown, setFootprintShown] = useState(false)
  const footprintQ = useQuery({
    queryKey: ["backtest", backtestId, "composite-bars", "1m"],
    queryFn: () => api.getPriceData(backtestId!, "1m"),
    enabled: footprintShown && !!backtestId, staleTime: Infinity,
  })
  const footprintMinutes = useMemo(() => !footprintShown ? null : footprintQ.isError ? "missing" as const
    : footprintQ.data ? footprintQ.data.bars.map((b) => ({ t: b.t, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 })) : null,
  [footprintShown, footprintQ.isError, footprintQ.data])
  // Elliott Wave: its own top-level tab with its own chart -- never an overlay
  // on Price & Trades. Params are omitted so the server's own D-13 defaults
  // apply and client/server cannot drift (SRS FR-1e.4).
  const elliottWaveQ = useQuery({
    queryKey: ["backtest", backtestId, "elliott-wave"],
    queryFn: () => api.getElliottWave(backtestId!),
    enabled: !!backtestId,
  })
  const dataSource = useConfigStore((st) => st.dataSource)
  // Shares the config panel's request (same key) purely to name the
  // instrument in the chart header. Absent, the header omits the description
  // and the exchange rather than inventing either.
  const symbolsQ = useQuery({
    queryKey: ["symbols", dataSource],
    queryFn: () => api.symbols(dataSource),
    staleTime: 5 * 60_000,
  })
  const instrument = (symbolsQ.data ?? []).find((m) => m.symbol === summaryQ.data?.symbol)


  const monthlyReturnsQ = useQuery({
    queryKey: ["backtest", backtestId, "monthly-returns"],
    queryFn: () => api.getMonthlyReturns(backtestId!),
    enabled: !!backtestId,
  })
  const candlestickPatternsQ = useQuery({
    queryKey: ["backtest", backtestId, "candlestick-patterns"],
    queryFn: () => api.getCandlestickPatterns(backtestId!, 0),
    enabled: !!backtestId,
  })
  const chartPatternsQ = useQuery({
    queryKey: ["backtest", backtestId, "chart-patterns"],
    queryFn: () => api.getChartPatterns(backtestId!),
    enabled: !!backtestId,
  })
  // The dial (RunGauge) stands where the results will be: idle before the first run,
  // climbing while a run is out and its results load, and at 100% for a moment over them when they land.
  const running = useIsMutating({ mutationKey: RUN_BACKTEST_KEY }) > 0
  const s = summaryQ.data
  const isLoading = summaryQ.isLoading || tradesQ.isLoading || priceDataQ.isLoading
  const anyError = summaryQ.error || tradesQ.error || priceDataQ.error || equityQ.error || zigzagQ.error
  // Showing the previous result while the new one loads.
  const refreshing = summaryQ.isPlaceholderData || tradesQ.isPlaceholderData || priceDataQ.isPlaceholderData
  const waiting = running || refreshing || (!!backtestId && (isLoading || !s) && !anyError)
  // A timeframe switch (its run carries a timeframe) keeps the chart and skips the big dial: the
  // toolbar says "Loading 3m…" instead (user, 2026-11-30: it felt like the page reloaded).
  const switching = useMutationState({ filters: { mutationKey: RUN_BACKTEST_KEY, status: "pending" },
    select: (m) => !!(m.state.variables as { timeframe?: string } | undefined)?.timeframe }).some(Boolean)
  const quiet = useRef(false)
  if (running) quiet.current = switching
  const bigDial = !quiet.current
  const [landed, setLanded] = useState(false)
  const wasWaiting = useRef(waiting)
  const idBefore = useRef(backtestId)  // the result on screen when the wait began
  useEffect(() => {
    const finished = wasWaiting.current && !waiting
    if (waiting && !wasWaiting.current) idBefore.current = backtestId
    wasWaiting.current = waiting
    // 100% only when a NEW result landed -- a failed re-run leaves the old one and says so.
    if (!finished || anyError || backtestId === idBefore.current) return
    setLanded(true)
    const id = setTimeout(() => setLanded(false), 700)
    return () => clearTimeout(id)
  }, [waiting, backtestId, anyError])

  // First run: the dial stands alone. A re-run (Run Backtest again, or a timeframe switch) lays it over the chart below.
  // Every tab in the zone the chart is shown in, as CandlestickChart shifts its own: on Central the Trade Log still read
  // Eastern, an hour off its trade on the chart (2026-12-22). Daily and larger candles have no clock time to move.
  const zone = useZoneOffset((z) => z.offset), off = /^(1d|1w|1mo)$/i.test(summaryQ.data?.timeframe ?? "") ? 0 : zone
  const trades = useMemo(() => shiftTimes(tradesQ.data ?? [], off), [tradesQ.data, off])
  const equity = useMemo(() => shiftTimes(equityQ.data ?? [], off), [equityQ.data, off])
  const candlePatterns = useMemo(() => shiftTimes(candlestickPatternsQ.data ?? [], off), [candlestickPatternsQ.data, off])
  const chartPatterns = useMemo(() => shiftTimes(chartPatternsQ.data ?? [], off), [chartPatternsQ.data, off])
  const waves = useMemo(() => shiftTimes(elliottWaveQ.data, off), [elliottWaveQ.data, off])
  const waveBars = useMemo(() => shiftTimes(priceDataQ.data?.bars ?? [], off), [priceDataQ.data, off])

  if (running && !s) return <RunGauge stage="running" />
  // Before the first run: the dial at 0% (user, 2026-11-29: the "Configure your backtest" box removed).
  if (!backtestId) return <RunGauge stage="idle" />

  if (waiting && !running && !s) return <RunGauge stage="loading" />
  if (anyError) {
    return <div className="p-8 text-destructive">Error: {String(anyError)}</div>
  }
  if (!s) return <RunGauge stage="loading" />

  /**
   * The mark for open positions: the close of the last bar the chart drew.
   *
   * Deliberately the SAME series the chart renders, so a position's unrealised
   * P&L can never disagree with the candle the user is looking at. null while
   * price data is still loading -- the Positions panel prints an em dash for
   * that rather than falling back to the entry price, which would show every
   * open trade at exactly break-even and read as a real quote.
   */
  const bars = priceDataQ.data?.bars ?? []
  const lastPrice = bars.length ? bars[bars.length - 1].c : null
  const openCount = openPositionCount(tradesQ.data ?? [])

  const retColor = s.total_return_pct >= 0 ? GOOD : CRITICAL
  const winColor = s.win_rate >= 50 ? GOOD : NEUTRAL

  /**
   * Profit factor. The API sends null when there is no finite ratio, and the
   * trade counts say which kind of "no finite ratio" it was: winners with no
   * losers is unbounded, nothing won and nothing lost is undefined.
   */
  const pf = s.profit_factor == null
    ? (s.winning_trades > 0
        ? { text: "∞", color: GOOD, sub: "no losing trades" }
        : { text: "—", color: NEUTRAL, sub: s.total_trades === 0 ? "no trades" : "no wins or losses" })
    : { text: s.profit_factor.toFixed(2), color: s.profit_factor >= 1 ? GOOD : CRITICAL, sub: undefined }

  return (
    // Root fills the bounded height App.tsx hands down (its scroll div is
    // flex-1 min-h-0). KPI row/toolbar/footer stay natural height
    // (shrink-0); the hero row below is the ONE flex-1 element, so it --
    // and the chart's already-flex-1 chain inside it -- finally resolves
    // against a real viewport-derived number instead of a guessed minHeight.
    // A three-column page: the config rail is App.tsx's left aside, this is
    // the centre, and the market rail is the column on the right. Below xl the
    // rail moves UNDER the chart as a row of three -- the same components, one
    // instance. Rendering a second hidden copy for small screens would poll
    // Schwab twice every fifteen seconds to show one of them.
    //
    // xl:h-full, not h-full. Below xl this column stack is TALLER than the
    // viewport -- config panel, nine cards, a chart and three market panels --
    // and h-full told it otherwise. Its children then overflowed a box that
    // claimed to be the right size, which is not a scroll: measured at 768px,
    // the Total Trades card and the Avg Win card overlapped by 65px and the
    // chart was squeezed to nothing. Above xl the rail is a real column beside
    // the chart, everything fits, and the viewport-bound flex chain that lets
    // the chart claim the leftover height is exactly right -- so it is kept,
    // and only there. The same reasoning is why flex-1/min-h-0/overflow-y-auto
    // are xl:-prefixed all the way down this file.
    <div className="relative xl:h-full flex flex-col gap-1.5 px-3 pt-0.5 pb-3 xl:pb-1.5 w-full max-w-none">
      {/* A re-run: the thin progress line over the results, which stay on screen (2026-12-18). */}
      {bigDial && (running || refreshing || landed) && <div className="run-gauge-over"><RunProgress stage={running || refreshing ? "running" : "done"} /></div>}
      {/* THE TOP ROW: eight metrics, ONE grid.
           It used to be two containers -- six cards in a grid, then Avg Win
           and Avg Loss in a separate 338px box nudged 25px down and rendered
           `dense`. Three differences at once (own width, own vertical offset,
           own type scale) is why that pair read as detached and oversized
           rather than as the last two cards of a row. They are cells of the
           same grid now, so they are the same width, height, padding and type
           as the other six by construction -- not by two sets of numbers being
           kept in agreement. Nothing was renamed and no value is computed
           differently; only the box each one sits in changed. */}
      <div className={`shrink-0 min-w-0 ${focus ? "hidden" : ""}`}>
      <div className="grid kpi-row gap-2 min-w-0 items-stretch">
        <StatCard label="Total Return" icon={<TrendingUp className="h-4 w-4" />} accent={ACCENTS[0]}
                  value={`${s.total_return_pct >= 0 ? "+" : ""}${s.total_return_pct.toFixed(1)}%`}
                  valueColor={retColor} />
        <StatCard label="Sharpe Ratio" icon={<Gauge className="h-4 w-4" />} accent={ACCENTS[1]} value={s.sharpe_ratio.toFixed(2)} />
        <StatCard label="Max Drawdown" icon={<TrendingDown className="h-4 w-4" />} accent={ACCENTS[2]}
                  value={`${s.max_drawdown_pct.toFixed(1)}%`} valueColor={CRITICAL} />
        <StatCard label="Win Rate" icon={<Trophy className="h-4 w-4" />} accent={ACCENTS[3]}
                  value={`${s.win_rate.toFixed(0)}%`} valueColor={winColor} />
        {/* Every value below comes from the same summary the other cards read
            (`profit_factor`, `total_trades`, `avg_win`, `avg_loss`) — nothing
            is recomputed here, so a card cannot disagree with the report. */}
        <StatCard label="Profit Factor" icon={<Sigma className="h-4 w-4" />} accent={ACCENTS[5]}
                  value={pf.text} valueColor={pf.color} sub={pf.sub} />
        <StatCard label="Total Trades" icon={<Hash className="h-4 w-4" />} accent={ACCENTS[2]}
                  value={s.total_trades.toLocaleString()} />
        {/* IN POINTS, as the reference shows them -- and derived, not
            relabelled. avg_win_points is the mean price move across the
            winning trades, computed on the server from each trade's entry and
            exit (api/serializers.py::_avg_points). It is null when there were
            no trades on that side, and an em dash says so rather than "0.0
            pts", which would read as "won nothing" instead of "won nothing
            yet". The dollar figure is not lost: it is a row in Trade
            Statistics directly below, and it is what the exported report
            carries.

            No sub-line here: "no losing trades" already appears under Profit
            Factor and in the panel beneath. */}
        <StatCard label="Avg Win" icon={<ArrowUpRight className="h-4 w-4" />}
                  accent={ACCENTS[3]}
                  value={points(s.avg_win_points)}
                  valueColor={s.winning_trades > 0 ? GOOD : NEUTRAL}
                  title={`${money(s.avg_win)} average on ${s.winning_trades} winning trade(s)`} />
        <StatCard label="Avg Loss" icon={<ArrowDownRight className="h-4 w-4" />}
                  accent={ACCENTS[0]}
                  value={points(s.avg_loss_points)}
                  valueColor={s.losing_trades > 0 ? CRITICAL : NEUTRAL}
                  title={`${money(s.avg_loss)} average on ${s.losing_trades} losing trade(s)`} />
      </div>
      </div>
      {/* The two columns, BELOW the top row: chart workspace and market rail. */}
      <div className="xl:min-h-0 xl:flex-1 flex flex-col xl:flex-row gap-3">
      <div className="xl:min-h-0 xl:flex-1 min-w-0 flex flex-col gap-2">
      {/* ── KPI row — sparklines/donut removed per explicit request (numbers
           only, no graphs) so this row is as short as possible, handing
           the freed vertical space straight to the chart below via the
           existing flex-1 hero row -- same mechanism every prior round
           used, just less content generating the height this time.
           items-stretch, and .stat-card centres its own content. This was
           items-start for exactly one reason -- a stretched card used to
           leave its label and value stranded at the top with dead space
           under them -- but that was a symptom of the card not being a flex
           column, not a reason to let a row hold three different heights. ── */}
      {/* ── NINE CELLS, ONE GRID ──────────────────────────────────────────
           Profit Factor, Total Trades, Avg Win and Avg Loss used to be
           readable only inside the Trade Log and the exported report, even
           though the summary already carries all four. They are cards now,
           in the SAME grid as the other five and using the same .stat-card
           markup, which is what makes them identical in height, width and
           padding -- a second container beside this one is exactly how a
           KPI row ends up misaligned with itself.

           Avg Win and Avg Loss are NOT here: they head the right rail, above
           the watchlist, which is where the reference puts them and which
           leaves this row seven cards instead of nine. At nine, "Win % /
           Loss %" and "Profit Factor" both wrapped to two lines on a 1700px
           screen — the row was squeezing the labels to hold cards that read
           better beside the trade statistics anyway.

           SIX cards, as the reference has. "Win % / Loss %" moved to the
           Trade Statistics panel -- the number is still one glance away,
           and this row now holds what the reference holds.

           Columns step 2 -> 3 -> 3 -> 6 so the row never has to squeeze. ── */}

      {/* Controlled, not defaultValue: the header's Chart / Strategy Lab /
          Analytics links open the view they name, which they cannot do if the
          tab strip owns its own state. */}
      <Tabs value={resultsTab} onValueChange={setResultsTab}
            className="xl:flex-1 xl:min-h-0 flex flex-col gap-0">
        {/* ── Hero row: chart (fills remaining space) + narrow fixed sidebar ──
             This is a FLEX row now, not a CSS Grid. Grid rows default to
             auto-sizing (fit-content) unless grid-template-rows is set
             explicitly -- items-stretch only stretches items *within* a
             row's height, so with the old grid the row itself never grew
             past its content's height, leaving the leftover flex-1 space
             as blank area below the chart. Flexbox doesn't have that
             pitfall: a flex-row's children stretch to the container's full
             cross-size by default, so flex-1 on the chart column now
             actually reaches the bottom of the available viewport space. ── */}
        <div className="xl:flex-1 xl:min-h-0 flex flex-col xl:flex-row gap-3 items-stretch mt-1">
          <div className="relative min-w-0 xl:flex-1 flex flex-col space-y-2 xl:overflow-y-auto">
            {/* h-[60vh] below xl: with no flex-1 chain to inherit from, a chart
                 whose only height instruction is "fill the parent" fills nothing. */}
            <TabsContent value="price" className="mt-0 h-[60vh] xl:h-auto xl:flex-1 flex flex-col min-h-0">
              <Card className="p-1.5 border border-[color:var(--hairline-soft)] w-full flex-1 flex flex-col min-h-0 overflow-y-auto">
                {/* The chart draws its own header now, so that the instrument
                    line and the Indicators / Save / full-screen controls share
                    one row. Rendering ChartHeader here as well would put the
                    instrument on the page twice. */}
                {/* overflow-y-auto on the Card above: the chart keeps a height
                    floor so its study rows stay readable (CandlestickChart's
                    chartMinHeight, ~770px with five rows and the swing titles).
                    On a 720px screen the floor is taller than the card, and a
                    Card clips by default, so the range buttons under the
                    chart were cut off with no way to scroll to them (e2e
                    layering, 2026-11-12). Scrolling inside the card reaches
                    them and leaves every height as it was -- holding the floor
                    up the chain instead (min-h-min) froze the chart at one
                    size whatever the window did. */}
                {priceDataQ.data && zigzagQ.data && (
                  <div className="flex-1 min-h-0">
                    <Suspense fallback={<ChartLoading />}>
                      <CandlestickChart
                        symbol={s.symbol}
                        strategyName={s.strategy_name}
                        description={instrument?.name}
                        exchange={instrument?.exchange}
                        interval={s.timeframe}
                        bars={priceDataQ.data.bars}
                        live={priceDataQ.data.live ? (priceDataQ.data.stream ? "streaming" : "polling") : undefined}
                        liveSignals={priceDataQ.data.live_signals}
                        econEvents={calendarQ.data?.events}
                        indicators={priceDataQ.data.indicators}
                        volumeContext={priceDataQ.data.volume_context}
                        fetchCompare={(sym) => api.compareSymbol(backtestId!, sym)}
                        timeframeDivergences={tfDivergences}
                        onDivergenceShown={setDivShown}
                        cvdClusters={cvdClusters}
                        onClusterShown={setClusterShown}
                        keyLevels={keyLevelsQ.data}
                        onLevelsShown={setLevelsShown}
                        timeframeTrend={trendQ.data}
                        onTrendShown={setTrendShown}
                        compositeBars={compositeBars}
                        compositeOpen={(s.session_start ?? "18:00").slice(0, 5)}
                        onCompositeShown={setCompositeShown}
                        footprintMinutes={footprintMinutes}
                        onFootprintShown={setFootprintShown}
                        zigzag={zigzagQ.data}
                        trades={tradesQ.data ?? []}
                      />
                    </Suspense>
                  </div>
                )}
              </Card>
            </TabsContent>
            <TabsContent value="equity" className="mt-0">
              <Card className="p-2 border border-[color:var(--hairline-soft)] w-full">
                <Suspense fallback={<ChartLoading />}>
                  <EquityChart points={equity} initialCapital={s.initial_capital} />
                </Suspense>
              </Card>
            </TabsContent>
            <TabsContent value="trades" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <TradeLogTable trades={trades} />
              </Card>
            </TabsContent>
            {/* ── The reference's trading dock. Every figure on these five is
                 derived from the trades and the equity curve this page already
                 holds, so nothing here can disagree with the Trade Log or the
                 Equity Curve, and no panel invents a fill or a balance. ── */}
            <TabsContent value="positions" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <PositionsTable trades={trades} lastPrice={lastPrice} symbol={s?.symbol ?? ""} />
              </Card>
            </TabsContent>
            <TabsContent value="orders" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <OrdersTable trades={trades} symbol={s?.symbol ?? ""} />
              </Card>
            </TabsContent>
            <TabsContent value="orderhistory" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <OrderHistoryTable trades={trades} symbol={s?.symbol ?? ""} />
              </Card>
            </TabsContent>
            <TabsContent value="balance" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <BalanceHistoryTable equity={equity}
                                     initialCapital={s?.initial_capital ?? 0} />
              </Card>
            </TabsContent>
            <TabsContent value="journal" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <TradingJournalTable trades={trades} backtestId={backtestId} />
              </Card>
            </TabsContent>
            <TabsContent value="pnl" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <Suspense fallback={<ChartLoading />}>
                  <PnlDistributionChart trades={trades} />
                </Suspense>
              </Card>
            </TabsContent>
            <TabsContent value="monthly" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                {monthlyReturnsQ.data && <MonthlyReturnsHeatmap data={monthlyReturnsQ.data} />}
              </Card>
            </TabsContent>
            <TabsContent value="candles" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <CandlestickPatternsTable patterns={candlePatterns} />
              </Card>
            </TabsContent>
            <TabsContent value="divergences" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <ClustersTable data={cvdClusters} />
                <DivergencesTable data={tfDivergences}
                                  note={summaryQ.data?.data_source === "synthetic" && summaryQ.data.timeframe !== "1m"
                                    ? `Timeframes finer than ${summaryQ.data.timeframe} need real data (Schwab or CSV), because the demo data is made separately for each timeframe. Run on 1m to see every timeframe.`
                                    : undefined} />
              </Card>
            </TabsContent>
            <TabsContent value="chartpatterns" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <ChartPatternsTable patterns={chartPatterns} />
              </Card>
            </TabsContent>
            <TabsContent value="optimizer" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <OptimizerPanel />
              </Card>
            </TabsContent>
            <TabsContent value="multichart" className="mt-0">
              <MultiChartGrid />
            </TabsContent>
            <TabsContent value="research" className="mt-0">
              <Card className="p-4 border border-[color:var(--hairline-soft)] w-full">
                <ResearchPanel backtestId={backtestId} />
              </Card>
            </TabsContent>
            <TabsContent value="paper" className="mt-0">
              <PaperTradingPanel live={live} />
            </TabsContent>
            <TabsContent value="elliottwave" className="mt-0 h-[60vh] xl:h-auto xl:flex-1 flex flex-col min-h-0">
              <Card className="p-2 border border-[color:var(--hairline-soft)] w-full flex-1 flex flex-col min-h-0">
                {priceDataQ.data && (
                  <div className="flex-1 min-h-0">
                    <Suspense fallback={<ChartLoading />}>
                      <ElliottWaveChart
                        symbol={s.symbol}
                        strategyName={s.strategy_name}
                        bars={waveBars}
                        data={waves}
                        isLoading={elliottWaveQ.isLoading}
                        error={elliottWaveQ.error}
                        scaleFilter={ewScale}
                        onScaleFilter={setEwScale}
                      />
                    </Suspense>
                  </div>
                )}
              </Card>
            </TabsContent>

            {/* ── THE TAB STRIP, UNDER THE CHART ──
                 It sat above the panel it switches, which put three rows of
                 chrome between the KPI cards and the first candle. The
                 reference docks it beneath, the way a terminal does: the
                 chart starts straight after the metrics and the strip reads
                 as the row of things you can put in the space below it.

                 Inside the chart column on purpose, not spanning the page --
                 it switches this column's content and has nothing to say
                 about the market rail beside it.

                 shrink-0 so it keeps its height when the chart claims the
                 rest, and mt-auto so it sits at the BOTTOM of the column
                 rather than floating directly under a short panel. ── */}
          {/* ── Tab bar. Export Report + Live Replay now live in the header (App.tsx),
               next to each other with the requested ~56px gap -- removed the
               duplicates that used to sit here to avoid two visible "Live Replay"
               entry points; same setPage("replay")/reportUrl() calls either way. ── */}
          <div className="shrink-0 mt-auto flex items-center min-w-0 pt-1">
            {/* THE REFERENCE'S BOTTOM DOCK, in its order: Positions, Orders,
                Order History, Trade Log, P&L Analysis, Monthly Returns,
                Balance History, Trading Journal -- then the analyses.

                Chart stays first and never folds. In the reference the chart
                is not a tab at all, so there is no position in that row for
                it; burying the app's primary view behind a menu would be a
                worse trade than one extra tab.

                The strip measures itself: it shows every tab that fits and
                moves only the rest behind "...". See ResultsTabStrip for what
                the fixed ten-plus-four split it replaced got wrong. */}
            <ResultsTabStrip value={resultsTab} onSelect={setResultsTab} tabs={[
              { value: "price", label: "Chart", icon: <CandlestickIcon className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              // Second, so it is always on the strip, never behind "..." (user, 2026-12-03).
              { value: "divergences", label: "CVD Divergences", icon: <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "equity", label: "Equity Curve", icon: <LineChart className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "positions", label: `Positions${openCount > 0 ? ` (${openCount})` : ""}`, icon: <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "orders", label: "Orders", icon: <Inbox className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "orderhistory", label: "Order History", icon: <History className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "trades", label: "Trade Log", icon: <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "pnl", label: "P&L Analysis", icon: <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "monthly", label: "Monthly Returns", icon: <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "balance", label: "Balance History", icon: <Landmark className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "journal", label: "Trading Journal", icon: <NotebookPen className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "candles", label: "Candlestick Patterns", icon: <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "chartpatterns", label: "Chart Patterns", icon: <Shapes className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "optimizer", label: "Strategy Optimizer", icon: <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "elliottwave", label: "Elliott Wave", icon: <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "multichart", label: "Multi-chart", icon: <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "research", label: "Research", icon: <FlaskRound className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
              { value: "paper", label: "Paper Trading", icon: <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
            ].map((t) => ({ ...t, content: <>{t.icon} {t.label}</> }))} />
          </div>
          </div>
        </div>
      </Tabs>
    </div>
      {/* COLLAPSED: a narrow rail of icons rather than nothing.
          Hiding the panels entirely leaves no clue they exist and no way back
          except a control somewhere else on the page. The strip keeps the
          affordance where the panels were, and each icon says which panel it
          brings back. Only from xl up -- below that the rail is a grid under
          the chart, not a column beside it, and there is no width to win. */}
      {!railOpen && (
        <aside className="hidden xl:flex shrink-0 w-9 flex-col items-center gap-1 border-l
                          border-[color:var(--hairline-soft)] py-2"
               aria-label="Market and trade panels, collapsed">
          <button type="button" onClick={() => setRailOpen(true)}
                  title="Show the market and trade panels"
                  aria-label="Show the market and trade panels"
                  className="rounded p-1.5 text-muted-foreground hover:bg-[color:var(--raise-3)]
                             hover:text-foreground">
            <ChevronsLeft className="h-4 w-4" aria-hidden />
          </button>
          <span className="my-0.5 h-px w-5 bg-[color:var(--hairline-soft)]" aria-hidden />
          {[
            { Icon: Star, label: "Watchlist" },
            { Icon: BarChart3, label: "Market Summary" },
            { Icon: Bell, label: "Alerts" },
            { Icon: Activity, label: "Trade Statistics" },
            { Icon: Wallet, label: "Account Summary" },
          ].map(({ Icon, label }) => (
            <button key={label} type="button" onClick={() => setRailOpen(true)}
                    title={label} aria-label={`Show ${label}`}
                    className="rounded p-1.5 text-muted-foreground hover:bg-[color:var(--raise-3)]
                               hover:text-foreground">
              <Icon className="h-4 w-4" aria-hidden />
            </button>
          ))}
        </aside>
      )}

      {/* xl:min-h-0 is what MAKES the overflow-y-auto beside it work.
          A flex item defaults to min-height:auto, which refuses to shrink
          below its content -- so the rail grew past the viewport instead of
          scrolling, and its lower panels (Trade Statistics, Account Summary)
          were laid out hundreds of pixels below the fold where nothing could
          reach them. It only showed once Alerts made the stack five panels
          tall, and only on Linux, where the fonts are a little taller: the
          local run passed and CI's did not. Same flex-1/min-h-0/overflow
          trio the rest of this file uses. */}
      <aside className={`relative shrink-0 grid grid-cols-1 lg:grid-cols-3 gap-3
                        xl:flex xl:flex-col xl:w-[285px] xl:gap-1
                        xl:min-h-0 xl:overflow-y-auto
                        ${railOpen ? "" : "xl:hidden"}`}
             aria-label="Market and trade panels">
        {/* The collapse control lives with the panels it hides. */}
        <div className="hidden xl:flex justify-end">
          <button type="button" onClick={() => setRailOpen(false)}
                  title="Hide the market and trade panels"
                  aria-label="Hide the market and trade panels"
                  className="rounded p-1 text-muted-foreground hover:bg-[color:var(--raise-3)]
                             hover:text-foreground">
            <ChevronsRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {/* STACKED, NOT TABBED. An earlier pass put Watchlist, Market Summary
            and Alerts behind one tab strip to save vertical space. The current
            reference shows all of them open at once, and it is right: a
            watchlist you have to click to see is not a watchlist, and the
            whole point of the rail is answering "what is the market doing"
            without taking an action. The rail scrolls independently instead,
            and collapses entirely when the chart needs the width. */}
        <WatchlistPanel />
        <MarketSummaryPanel />
        {/* Alerts, judged against the bars this chart is drawn from -- the
            same array, so the panel and the level on the chart agree. */}
        <AlertsPanel bars={bars} />
        <TradeStatsPanel s={s} />
        {/* Account Summary sits below Trade Statistics, as the reference has
            it: the stats describe the trading, the account describes the
            capital it was done with. */}
        <AccountSummaryPanel s={s} openPositions={openCount} />
      </aside>
      </div>
    </div>
  )
}
