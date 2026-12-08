// Multi-Timeframe Live View: configure a strategy, pick one or more
// timeframes, then watch them all trade forward together over a WebSocket.
//
// The server runs one ReplayEngine per timeframe off a single market clock
// (src/backtesting/multi_replay.py) and sends ONE message per tick carrying
// every pane that produced a bar. Coarse panes appear in far fewer messages
// than fine ones -- a 1h pane updates on 1 tick in 60 against a 1m base --
// which is what keeps the grid showing one shared moment in the market.
//
// Selecting a single timeframe yields a grid of one, so the original
// single-pane behaviour is the degenerate case rather than a separate path.

import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { SchwabAuthWidget } from "@/components/SchwabAuthWidget"
import { SymbolOption } from "@/components/SymbolOption"
import { InstrumentPicker } from "@/components/InstrumentPicker"
import { ChevronsUpDown } from "lucide-react"
import { SourceMark } from "@/components/SourceMark"
import { StrategyMark } from "@/components/StrategyMark"
import { motion, useReducedMotion, SPRING } from "@/components/motion/primitives"
import { AnimatePresence } from "framer-motion"
import { Clock, Info, Globe, Landmark, CalendarRange, BarChart3, Check,
         Activity, TrendingDown, Ruler, ArrowRight } from "lucide-react"
import { SummaryPanel, makeSummaryRows, ParamCard } from "./SetupPanels"
import { IconField, TfGlyph } from "./SetupFields"
import { TimeframePills } from "./TimeframePills"
import { DateField } from "@/components/ui/date-field"
import { DollarSign, Boxes, Link2, Gauge as GaugeIcon, RotateCcw } from "lucide-react"
import { DeviationColorSettings } from "@/components/DeviationColorSettings"
import { DayCountStepper } from "@/components/DayCountStepper"
import { steppedEndDate } from "@/lib/dayRange"
import { INTRADAY_TIMEFRAMES, TF_MINUTES, startDateForTimeframes } from "@/lib/chartSetup"
import { SESSION_PRESETS, SESSION_ZONES, fromZone, toZone, useZoneOffset } from "@/lib/sessionZone"
import { buildDeviationColorGroups, colorFor } from "@/lib/deviationColors"
import { averageColumn, buildLevelColorMap, buildPocColumns, sideVsAverage } from "@/lib/pocColumns"
import { avgWord, priceZone } from "@/lib/structureZones"
import { buyerSellerSplit, loadVolumeAvgSettings, saveVolumeAvgSettings, volumeAverageAtWithContext } from "@/lib/volumeAverage"
import { profileWindowStart, sessionWindowStart } from "@/lib/profileWindow"
import { InfoDot } from "@/components/ui/info-dot"
import {
  loadPalettes, savePalettes, resetPalettes, type DeviationPalettes,
} from "@/lib/deviationColorSettings"
import type { ReplayBar, ReplayTrade, ReplaySignal, ReplayWsMessage, ReplayFrameMessage, ReplayBackfill } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Card } from "@/components/ui/card"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { GOOD, CRITICAL, NEUTRAL } from "@/components/cards/StatCard"
// Reuses the exact profile implementation the Backtest chart uses, so the
// numbers in this table and on that chart come from one algorithm.
import { computeVolumeProfile } from "@/lib/volumeProfile"
import { Loader, LoadingBlock } from "@/components/ui/loader"
import { TickProgress } from "@/components/ui/tick-progress"
import { StatTile } from "@/components/cards/StatTile"
import { SectionHeader } from "@/components/SectionHeader"
import { FullscreenButton, PanelToolButton } from "@/components/PanelTools"
import { usePanelFullscreen } from "@/lib/usePanelFullscreen"
import { Settings2, Columns3 } from "lucide-react"
import { SettingsWindow, StudiesPanel, type StudyGroup, type StudyItem } from "@/components/charts/StudiesPanel"
import { STUDY_DESCRIPTIONS } from "@/lib/studyDescriptions"
import { VolumeAvgPanel } from "@/components/charts/VolumeAvgPanel"
import { DeltaSettings, DivergenceSettings, EmaClusterSettings } from "@/components/charts/OrderFlowSettings"
import { SwingCountSettings } from "@/components/charts/SwingEventSettings"
import { useConfigStore } from "@/store/configStore"
import { daysFor } from "@/lib/chartSetup"
import { useStudySettings } from "@/store/studySettingsStore"
import { Layers, Wallet, Coins, ClipboardList, Target, ArrowUpRight,
         ArrowDownRight, TriangleAlert } from "lucide-react"
import { StepSection } from "./StepSection"
import { SummaryChips, SetupFooterHint } from "./SetupChrome"
import { TimeField } from "@/components/ui/time-field"
import { addMinutesNaive, barCloseLabel, barOpenLabel, nowEasternLabel } from "@/lib/clock"
import {
  FOLLOW_POLL_MS,
  IDLE_FOLLOW,
  applyExtendReply,
  canReceiveNewBars,
  followLabel,
  lagNote,
  minutesBehind,
  shouldAutoFollow,
  shouldPoll,
  shouldResumeAfterExtend,
  type FollowState,
  isLostSession,
  waitForServer,
} from "@/lib/followLive"
import { delta as signed, price } from "@/lib/priceFormat"
import { buyerControl, swingBreakeven } from "@/lib/swingStrength"
import { orderFlowNow } from "@/lib/cvdDivergence"
import { emaClusterNow, emaDeltaFor, ZONE_WORDS } from "@/lib/emaCluster"
import { timeframeMinutes } from "@/features/backtest/useTimeframeDivergences"
import type { SwingStretch } from "@/lib/types"
import { CompositePanel } from "@/features/replay/CompositePanel"

type Status = "idle" | "loading" | "ready" | "playing" | "paused" | "done"

/** Levels offered. 1 and 2 are what broker platforms default to. */
// 4 and 5 added so the grid can offer the same range the price chart's
// VWAP presets do. Nothing about the calculation changes: each level is a
// multiple of the same sigma, recovered from the shipped 2-sigma payload,
// and the defaults below are untouched -- these are two more boxes to tick,
// not a new behaviour.
const ALL_DEV_LEVELS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5] as const

/**
 * Session windows worth having to hand, in ET.
 *
 * Globex first: it is the one that matches a broker platform's DAY VWAP for
 * futures, and it is the one nobody types from memory.
 */
/**
 * The weekday an ISO date falls on, or "" if it is not a date yet.
 *
 * Shown under each end of the range because a trading span is chosen in
 * weekdays: "Thursday to Monday" is what tells you the range covers three
 * sessions rather than five, and reading that off two bare dates is work the
 * interface can do for you. Parsed as UTC to match toISO/parseISO elsewhere --
 * a local parse shifts the day backwards for anyone west of Greenwich.
 */
function weekdayOf(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "")
  if (!m) return ""
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return Number.isNaN(d.getTime())
    ? ""
    : ["Sunday", "Monday", "Tuesday", "Wednesday",
       "Thursday", "Friday", "Saturday"][d.getUTCDay()]
}

/**
 * What each money and speed field does, for its circled "i".
 *
 * Written here rather than inline so the four read as one set and stay the
 * same length. They say what the field CONTROLS and what changes when you move
 * it -- never whether a value is a good idea, which is not something a form
 * field can know.
 */
const FIELD_INFO: Record<string, string> = {
  "Initial capital ($)":
    "The cash the simulated account starts with. Every percentage on the results -- return, drawdown -- is measured against this number, so changing it rescales those without changing which trades were taken.",
  "Contracts / trade":
    "How many contracts each entry buys or sells. It multiplies the profit and loss of every trade, and the commission with it. It does not change entry or exit timing.",
  "Commission / contract ($)":
    "Charged per contract on entry and again on exit, and subtracted from each trade's result. Set it to what your broker actually charges: too low flatters every strategy, and most on short timeframes.",
  "Speed":
    "How fast the replay steps from one bar to the next. It affects playback only -- the bars, the signals and the results are identical at every speed.",
}

/** The same, for the three strategy parameters, keyed by their server name. */
const PARAM_INFO: Record<string, string> = {
  rsi_overbought:
    "The RSI level at or above which price counts as stretched to the upside, letting the strategy look for a bearish divergence. Raising it takes fewer, more extreme signals; lowering it takes more.",
  rsi_oversold:
    "The RSI level at or below which price counts as stretched to the downside, letting the strategy look for a bullish divergence. Lowering it takes fewer, more extreme signals; raising it takes more.",
  swing_lookback:
    "How many bars either side a high or low must beat to count as a swing point. Divergences are measured between those points, so a larger value finds fewer and slower swings, a smaller one finds more and noisier ones.",
}

// SESSION_PRESETS lives in lib/sessionZone, shared with the Backtest page's Session Hours.

/** Display clocks. The data itself is always Eastern; these only relabel it.
 *  The shared list, not a second copy of it: the Backtest page's Session Hours
 *  offers the same four, and two tables would be free to drift into meaning
 *  different things by the same name. */
const TZ_CHOICES = SESSION_ZONES

// The shared list, not a second copy of it -- a timeframe added in
// lib/chartSetup.ts would otherwise appear on Backtest and not here. The
// intraday part of it: daily and weekly bars cannot be replayed from the
// 1-minute bars every pane is built from.
const ALL_TIMEFRAMES = INTRADAY_TIMEFRAMES

/** Can `tf` be resampled out of a frame held at `source`?
 *
 *  Only whole multiples. Not just "coarser": 25m out of a 15m frame is coarser
 *  and still wrong, because each 25m bin would swallow one or two whole 15m
 *  bars and so span 15 or 30 minutes of market time instead of 25. */
function isBuildableFrom(tf: string, source: string): boolean {
  if (!source) return true
  return TF_MINUTES[tf] % TF_MINUTES[source] === 0
}

/** Everything one pane accumulates. Each timeframe runs its own strategy and
 *  broker server-side, so none of this can be shared between panes. */
interface PaneState {
  bars: ReplayBar[]
  completedTrades: ReplayTrade[]
  openTrade: ReplayTrade | null
  equityPoints: { t: string; equity: number }[]
  position: number
  portfolioValue: number
  lastSignal: ReplaySignal | null
  barsProcessed: number
  totalBars: number
  /** As shipped: 2-sigma bands. Re-scaled at render time by the dev settings. */
  vwap: number | null
  vwapUpper: number | null
  vwapLower: number | null
}

function emptyPane(initialCapital: number): PaneState {
  return {
    bars: [], completedTrades: [], openTrade: null, equityPoints: [],
    position: 0, portfolioValue: initialCapital, lastSignal: null,
    barsProcessed: 0, totalBars: 0,
    vwap: null, vwapUpper: null, vwapLower: null,
  }
}

/** Build a pane from backfilled history, as if it had streamed all along.
 *
 *  Only `bars` has to be replayed. Every scalar comes off the single frame the
 *  server sends, because a frame carries position, portfolio value and the
 *  whole completed-trade list cumulatively -- which is also why applyFrame()
 *  below *replaces* completedTrades rather than appending to it. */
/**
 * Tape rows for bars the client did not watch arrive -- a timeframe added
 * part-way through, or a whole rebuilt session. Each bar carries its own VWAP
 * triple; position and signal per bar are not part of a backfill.
 */
function backfillTapeRows(backfill: Record<string, ReplayBackfill>): TapeRow[] {
  const rows: TapeRow[] = []
  for (const [tf, bf] of Object.entries(backfill)) {
    bf.bars.forEach((b, i) => {
      const vwap = b.vwap ?? null
      rows.push({
        seq: 0, tf, t: b.t,
        o: b.o, h: b.h, l: b.l, c: b.c, v: b.v,
        position: 0, signalType: null, signalReason: null, pnl: 0,
        vwap,
        sigma: (vwap != null && b.vwap_upper != null) ? (b.vwap_upper - vwap) / 2 : null,
        barIndex: i + 1,
        backfilled: true,
      })
    })
  }
  return rows
}

/** Newest-first by the bar's CLOSE -- the column the tape shows -- capped. */
function newestFirst(rows: TapeRow[]): TapeRow[] {
  const closeOf = (r: TapeRow) => barCloseLabel(r.t, TF_MINUTES[r.tf])
  return rows
    .sort((a, b) => (closeOf(a) < closeOf(b) ? 1 : closeOf(a) > closeOf(b) ? -1 : 0))
    .slice(0, TAPE_LIMIT)
}

function seedPane(bf: ReplayBackfill, capital: number): PaneState {
  const s = bf.state
  return {
    bars: bf.bars,
    completedTrades: s?.completed_trades ?? [],
    openTrade: s?.open_trade ?? null,
    equityPoints: s?.equity_point ? [s.equity_point] : [],
    position: s?.position ?? 0,
    portfolioValue: s?.portfolio_value ?? capital,
    lastSignal: s?.last_signal ?? s?.signal ?? null,
    barsProcessed: s?.bars_processed ?? 0,
    totalBars: s?.total_bars ?? bf.bars_closed,
    vwap: s?.vwap ?? null,
    vwapUpper: s?.vwap_upper ?? null,
    vwapLower: s?.vwap_lower ?? null,
  }
}

function applyFrame(pane: PaneState, msg: ReplayFrameMessage): PaneState {
  return {
    bars: [...pane.bars, msg.bar],
    completedTrades: msg.completed_trades,
    openTrade: msg.open_trade,
    position: msg.position,
    portfolioValue: msg.portfolio_value,
    // last_signal first: after a seek this frame is the only one the client
    // sees, and its own `signal` is usually null (2026-10-27).
    lastSignal: msg.last_signal ?? msg.signal ?? pane.lastSignal,
    barsProcessed: msg.bars_processed,
    totalBars: msg.total_bars,
    equityPoints: msg.equity_point ? [...pane.equityPoints, msg.equity_point] : pane.equityPoints,
    vwap: msg.vwap,
    vwapUpper: msg.vwap_upper,
    vwapLower: msg.vwap_lower,
  }
}

/** One emitted bar, from any timeframe, for the consolidated tape.
 *
 *  Fields are limited to what the backend already sends per frame (see
 *  ReplayFrameMessage): OHLCV, the strategy signal, position and portfolio
 *  value. There is deliberately no RSI/indicator column -- the replay frame
 *  does not carry indicator series, and inventing one here would mean either
 *  recomputing it in the browser off partial data or changing the backend,
 *  which this change explicitly leaves alone. */
function volumeNumber(n: number | null | undefined, digits = 0): string {
  return n == null ? "\u2014" : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

interface TapeRow {
  seq: number
  tf: string
  t: string
  o: number; h: number; l: number; c: number; v: number | null
  position: number
  signalType: string | null
  signalReason: string | null
  pnl: number
  vwap: number | null
  /** Sigma at this bar, recovered from the frame's 2-sigma payload. Storing
   *  sigma rather than the bands themselves is what lets the deviation setting
   *  re-scale historical rows live, exactly as it does for Live state. */
  sigma: number | null
  /** How many bars this pane had processed at this row, so the volume profile
   *  as of THIS bar can be derived rather than showing the latest one. */
  barIndex: number
  /** True for a row spliced in when its timeframe was added mid-session. Those
   *  bars were replayed before the pane existed on this client, so there is no
   *  per-bar position, P&L or signal for them -- only price and indicators. */
  backfilled?: boolean
}

/**
 * How much history the tape KEEPS. This is a memory guard, not a display limit.
 *
 * It used to be 400, which was also what got rendered -- and that made reaching
 * an earlier bar a matter of pausing playback on exactly the right tick, which
 * is not something a person can do at 0.1s per tick. An overnight multi-day
 * session is several thousand bars per pane, so 400 discarded almost all of it.
 *
 * Rows are now kept in full and only a WINDOW of them is rendered (see
 * TAPE_WINDOW), so raising this costs memory rather than frame time: ~20k rows
 * of a dozen small fields is a few MB, while rendering 20k rows x 16 columns
 * would not survive a single tick.
 */
const TAPE_LIMIT = 20000

/** Rows rendered at once. The tape scrolls within this and pages beyond it. */
const TAPE_WINDOW = 150

function defaultDateRange() {
  const today = new Date()
  const end = new Date(today)
  end.setDate(end.getDate() - 1)
  const start = new Date(end)
  start.setDate(start.getDate() - 4)
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) }
}

const SPEED_OPTIONS = [
  { label: "0.05s", value: 0.05 }, { label: "0.1s", value: 0.1 }, { label: "0.2s", value: 0.2 },
  { label: "0.5s", value: 0.5 }, { label: "1s", value: 1.0 },
]

const HIDDEN_COLS_KEY = "autotrader.grid.hiddenCols"
/** How the Columns settings nest the table's groups (user, 2026-11-27). */
const COLUMN_SETS: [string, string[]][] = [
  ["Bar", ["Time", "OHLC", "Volume"]],
  ["Levels", ["Price zone", "Resistance level", "Breakout zone", "Equilibrium core · POC", "Support floor"]],
  ["Analysis", ["Trade", "Swing", "Order flow", "EMA Cluster", "Signal"]],
]

export function ReplayPage() {
  const { data: strategies } = useQuery({ queryKey: ["strategies"], queryFn: api.strategies })
  const { data: dataSources } = useQuery({ queryKey: ["data-sources"], queryFn: api.dataSources })

  const dr = defaultDateRange()
  const [symbol, setSymbol] = useState("ES")
  const [dataSource, setDataSource] = useState("synthetic")
  const [timeframes, setTimeframes] = useState<string[]>(["5m"])
  const [strategyId, setStrategyId] = useState("rsi_divergence")
  const [params, setParams] = useState<Record<string, number>>({ rsi_overbought: 94, rsi_oversold: 2, swing_lookback: 5 })
  const [initialCapital, setInitialCapital] = useState(100_000)
  const [contractsPerTrade, setContractsPerTrade] = useState(1)
  const [commission, setCommission] = useState(2.5)
  // Session window, same as the Backtest form. session_start also anchors each
  // pane's VWAP daily reset, so an overnight window must not reset at midnight.
  const [session24h, setSession24h] = useState(false)
  const [sessionStart, setSessionStart] = useState("09:30")
  const [sessionEnd, setSessionEnd] = useState("16:00")
  const [startDate, setStartDate] = useState(dr.start)
  const [endDate, setEndDate] = useState(dr.end)
  /**
   * True once the user has picked a date themselves -- either date field or
   * the day stepper. From then on, selecting a timeframe never moves the
   * range: "whatever date I select, keep it" (2026-10-27). Before that the
   * range still follows the coarsest selected timeframe's preset days.
   * Cleared by Reset, which puts the default range back.
   */
  const datesChosen = useRef(false)
  const pickStartDate = (d: string) => { datesChosen.current = true; setStartDate(d) }
  const pickEndDate = (d: string) => { datesChosen.current = true; setEndDate(d) }
  const [speed, setSpeed] = useState(0.1)

  // The universe the backend can actually serve for THIS source, rather than a
  // hardcoded four. /api/symbols already answers this per source -- 12 symbols
  // for external_csv (whatever is in data/sample), 16 for Schwab, 5 for
  // synthetic (the generator only models a starting price for those) -- and the
  // Backtest form has been using it all along. Live Replay was the page that
  // never got wired up, so gold, bitcoin and nine equities were unreachable
  // here while working fine one tab over.
  const { data: symbols } = useQuery({
    queryKey: ["symbols", dataSource],
    queryFn: () => api.symbols(dataSource),
  })

  const [status, setStatus] = useState<Status>("idle")
  const [error, setError] = useState<string | null>(null)
  const [strategyName, setStrategyName] = useState("")
  const [ticksProcessed, setTicksProcessed] = useState(0)
  // Mirrors ticksProcessed for the socket handlers; see ticksRef above.
  const [totalTicks, setTotalTicks] = useState(0)
  // One accumulator per timeframe, keyed by label. Replaces the old flat
  // single-pane state; a one-timeframe session simply has one key.
  const [panes, setPanes] = useState<Record<string, PaneState>>({})
  const [activeTimeframes, setActiveTimeframes] = useState<string[]>([])
  /** Each timeframe's newest swing, for the Live state table's swing columns. */
  const [swings, setSwings] = useState<Record<string, SwingStretch>>({})
  /** Each timeframe's Vol Avg warm-up: volumes of the bars it does not draw (2026-11-20). */
  const [volCtx, setVolCtx] = useState<Record<string, { t: string[]; v: (number | null)[] }>>({})
  const [baseTimeframe, setBaseTimeframe] = useState("")
  /** Resolution the session's bars were fetched at. Timeframes finer than this
   *  cannot be added to the running session -- resampling down would invent
   *  bars -- so selecting one has to refetch. */
  const [dataTimeframe, setDataTimeframe] = useState("")
  /** Set when an overnight session pulled the previous day in. */
  const [fetchedFrom, setFetchedFrom] = useState<string | null>(null)
  /** Transient note explaining why a toggle did something non-obvious. */
  const [tfNotice, setTfNotice] = useState<string | null>(null)
  /** Raised when the user clicks a field that is locked for this session. */
  const [lockPrompt, setLockPrompt] = useState(false)
  /**
   * Index of the row shown at the top of the tape, or null to follow the newest.
   * Following is the default so the tape behaves as a live feed until the user
   * deliberately goes looking for a moment in the past.
   */
  /**
   * The single row a jump landed on, or null for the normal live tape.
   *
   * The ROW is held rather than its index: the tape is newest-first, so every
   * arriving bar shifts every index down by one and a stored index would drift
   * onto a different bar while playback continues.
   */
  /**
   * The rows a jump landed on -- one per selected timeframe -- or null for the
   * normal live tape.
   *
   * A moment in time falls inside a different bar on every timeframe, so one
   * jump has to resolve against each timeframe's own boundaries: 09:47 sits in
   * a 5m bar closing 09:50 and a 1h bar closing 10:00. Returning a row each
   * gives a synchronised snapshot of that moment without deselecting down to
   * one timeframe and jumping repeatedly.
   *
   * The ROWS are held rather than their indices: the tape is newest-first, so
   * every arriving bar shifts each index and a stored index would drift onto a
   * different bar while playback continues.
   */
  const [jumpedRows, setJumpedRows] = useState<TapeRow[] | null>(null)
  /**
   * Which clock the time columns are shown in.
   *
   * The data is Eastern. A reference platform set to Central labels the same
   * bar an hour earlier, so matching a label like "12:45" across the two
   * screens compares bars sixty minutes apart -- which reads as an OHLC bug
   * because the numbers genuinely differ. Offsets are minutes to ADD to the
   * Eastern timestamp for display.
   */
  // One zone for the whole app: picking CT here or on the Backtest page relabels both (2026-11-20).
  const tzOffset = useZoneOffset((z) => z.offset)
  const setTzOffset = useZoneOffset((z) => z.setOffset)

  const [jumpDate, setJumpDate] = useState("")
  const [jumpTime, setJumpTime] = useState("12:20")
  const [jumpNote, setJumpNote] = useState<string | null>(null)
  const [focus, setFocus] = useState("")        // which pane the stats panel follows
  const [marketTime, setMarketTime] = useState<string | null>(null)
  // Consolidated, newest-first log of every bar every pane has emitted.
  const [tape, setTape] = useState<TapeRow[]>([])
  // The same setting the Chart's VolumeAvg gear writes.
  const [volLength, setVolLength] = useState(() => loadVolumeAvgSettings().length)
  useEffect(() => { saveVolumeAvgSettings({ ...loadVolumeAvgSettings(), length: volLength }) }, [volLength])
  const [gridExpanded, setGridExpanded] = useState<string | null>("vwap")
  const deltaSet = useStudySettings((st) => st.s.delta)
  const zzDev10 = useConfigStore((c) => c.zigzagDev10), zzDev3 = useConfigStore((c) => c.zigzagDev3)

  // ---- indicator settings (mirror the Backtest page's gear panels) --------
  // VWAP bands arrive at 2 sigma; sigma is recovered as (upper - vwap) / 2 and
  // re-scaled here, so these two react instantly with no refetch.
  const [showVwap, setShowVwap] = useState(true)
  /**
   * Deviation levels to show bands for, as positive multiples of sigma.
   *
   * Replaces the single num-dev-up / num-dev-dn pair. Comparing this app's +/-2
   * bands against a platform showing +/-1 is what made a band look like a
   * mismatch, so several levels can now be on at once and read side by side.
   * Each level N renders an "Upper +Ns" and a "Lower -Ns" column: sigma is a
   * distance and the bands are symmetric about the VWAP, so a separate up and
   * down multiplier only ever described the same distance twice.
   *
   * DEFAULTS TO 1s AND 2s, not 2s alone. Those are the two levels actually read
   * side by side against a broker platform, and having to tick 1s on every fresh
   * session was a step with no decision in it. The remaining levels (0.5, 1.5,
   * 2.5, 3) stay available and unticked.
   */
  const [devLevels, setDevLevels] = useState<number[]>([1, 2])
  // Volume Profile is computed in the browser from each pane's accumulated
  // bars, exactly as the Backtest chart does, so bins / value-area also apply
  // instantly.
  const [showVp, setShowVp] = useState(true)

  /**
   * Colour the deviation columns by the whole number each value lands on, so
   * timeframes agreeing on a level are visible without reading down the
   * column. Palettes are user-editable and persisted; grouping is not.
   */
  const [devPalettes, setDevPalettes] = useState<DeviationPalettes>(() => loadPalettes())
  const [devColorNote, setDevColorNote] = useState("")
  /**
   * Whether the setup form is expanded while a session is loaded.
   *
   * Closed by default once Load Data has run. Those three sections are about
   * 700px of form that is LOCKED for the session -- every field in them is
   * disabled -- and leaving them expanded pushed the gauge, the tiles, the
   * signal and the whole live table below the fold on a 950px window. What
   * was chosen is still answered above by the Data source / Strategy / Data
   * type / Mode bar and by the status strip; this is for reading the rest of
   * it back, so it opens on request rather than by default.
   *
   * It is a DISCLOSURE, not the lock. Change Setup still releases the session
   * and unlocks the fields, exactly as before.
   */
  const [setupExpanded, setSetupExpanded] = useState(false)
  /**
   * Whether each data panel is folded shut.
   *
   * Three panels of twenty-odd columns each is a lot of page. Folding one is
   * how you give the other two the screen without losing your place in the
   * session -- the data keeps arriving either way, because this hides the
   * markup rather than unsubscribing anything.
   */
  const [liveOpen, setLiveOpen] = useState(true)
  /** Market Grid column groups switched off in the Columns settings (user, 2026-11-27:
   *  "setting inside setting", to free the space). Both tables share one list. */
  const [hiddenCols, setHiddenCols] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(HIDDEN_COLS_KEY) ?? "[]") } catch { return [] }
  })
  useEffect(() => { try { localStorage.setItem(HIDDEN_COLS_KEY, JSON.stringify(hiddenCols)) } catch { /* private window */ } }, [hiddenCols])
  const [colsOpen, setColsOpen] = useState<"live" | "tape" | null>(null)
  const [tapeOpen, setTapeOpen] = useState(true)
  const [tradesOpen, setTradesOpen] = useState(true)
  const livePanelRef = useRef<HTMLDivElement>(null)
  const tapePanelRef = useRef<HTMLDivElement>(null)
  const tradesPanelRef = useRef<HTMLDivElement>(null)
  const liveFs = usePanelFullscreen(livePanelRef)
  const tapeFs = usePanelFullscreen(tapePanelRef)
  const tradesFs = usePanelFullscreen(tradesPanelRef)

  const updateDevPalettes = (next: DeviationPalettes) => {
    setDevPalettes(next)
    setDevColorNote(savePalettes(next) ? "Saved." : "Could not save (browser storage unavailable).")
    window.setTimeout(() => setDevColorNote(""), 2500)
  }
  const resetDevPalettes = () => {
    setDevPalettes(resetPalettes())
    setDevColorNote("Reset to default colours.")
    window.setTimeout(() => setDevColorNote(""), 2500)
  }
  const [vpBins, setVpBins] = useState(48)
  const [vpValueArea, setVpValueArea] = useState(70)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const wsRef = useRef<WebSocket | null>(null)

  // Following the live market. `follow` is what the UI reads; followRef is what
  // the poll timer reads, because the interval closes over its first value and
  // would otherwise keep polling after the toggle was switched off.
  const [follow, setFollow] = useState<FollowState>(IDLE_FOLLOW)
  const followRef = useRef(follow)
  followRef.current = follow

  // The socket's onmessage handler closes over the status from the render that
  // created it, so it cannot read `status` directly.
  const statusRef = useRef<Status>("idle")
  statusRef.current = status

  // Where the tape had reached, and whether it was running, at the moment a
  // socket died. Refs because the onclose handler closes over the render that
  // created the socket and would otherwise recover to a stale position.
  const ticksRef = useRef(0)
  // One recovery per drop. Without this, a server that is down rather than
  // restarting would be retried in a tight loop for as long as the tab is open.
  const recoveringRef = useRef(false)
  // Same reason as statusRef: read by the socket's onmessage handler.
  const endDateRef = useRef(endDate)
  endDateRef.current = endDate
  const dataSourceRef = useRef(dataSource)
  dataSourceRef.current = dataSource

  /**
   * Set immediately before WE close the socket, so onclose can tell a teardown
   * we asked for from the server going away underneath us.
   */
  const closingRef = useRef(false)

  const closeSocket = () => {
    // Only arm the flag if there is something to close. StrictMode mounts,
    // runs the unmount cleanup, and mounts again -- so this runs once at
    // startup with wsRef empty. Arming unconditionally left the flag stuck
    // true, and the first REAL close was then read as one we asked for and
    // silently ignored, which is the whole bug this handler exists to fix.
    if (!wsRef.current) return
    closingRef.current = true
    wsRef.current.close()
  }

  useEffect(() => () => closeSocket(), [])

  const currentStrategy = strategies?.find((s) => s.id === strategyId)

  function resetAccumulators(tfs: string[] = activeTimeframes) {
    setPanes(Object.fromEntries(tfs.map((tf) => [tf, emptyPane(initialCapital)])))
    setTicksProcessed(0)
    setMarketTime(null)
    setTape([])
    setSwings({})
    setVolCtx({})
  }

  /**
   * Re-create the session that just died and put the tape back where it was.
   *
   * Everything needed is already on screen -- symbol, dates, timeframes,
   * strategy, capital -- so a lost session costs a refetch and a fast-forward,
   * not the user's place in the tape.
   */
  async function recoverSession(seekTo: number, thenPlay: boolean) {
    // Wait for the server first. Rebuilding the instant the socket closed hit
    // a server still starting up -- "502 Bad Gateway" -- and gave up for good,
    // leaving an empty grid (2026-10-27).
    setTfNotice("Connection to the server was lost — reconnecting and restoring the session…")
    const up = await waitForServer(() => api.health().then(() => true))
    if (!up) {
      recoveringRef.current = false
      setTfNotice(null)
      setError("The replay session was lost and could not be restored — the " +
               "server looks unavailable. Press Load Data once it is back.")
      setStatus("idle")
      return
    }
    await handleLoad(undefined, { seekTo, thenPlay })
    setTfNotice(null)
  }

  async function handleLoad(
    override?: string[],
    recover?: { seekTo: number; thenPlay: boolean },
  ) {
    // `override` exists because a timeframe toggle may have to reload with a
    // selection React has not committed to state yet.
    const wanted = override ?? timeframes
    setStatus("loading"); setError(null)
    closeSocket()
    try {
      const resp = await api.createReplay({
        symbol,
        timeframe: wanted[0],               // legacy field, kept in step with the list
        timeframes: wanted,
        data_source: dataSource,
        strategy_id: strategyId, params,
        initial_capital: initialCapital, contracts_per_trade: contractsPerTrade,
        commission_per_contract: commission,
        start_date: startDate, end_date: endDate,
        session_start: session24h ? null : sessionStart,
        session_end: session24h ? null : sessionEnd,
        zigzag_dev_10: zzDev10 / 100, zigzag_dev_3: zzDev3 / 100,
      })
      setStrategyName(resp.strategy_name)
      setTotalTicks(resp.total_bars)
      // The server orders panes fine -> coarse and names the clock's base.
      setActiveTimeframes(resp.timeframes)
      setBaseTimeframe(resp.base_timeframe)
      setDataTimeframe(resp.data_timeframe ?? resp.base_timeframe)
      setFetchedFrom(resp.fetch_start_date ?? null)
      setFocus(resp.base_timeframe)
      resetAccumulators(resp.timeframes)

      const ws = new WebSocket(api.replayWsUrl(resp.replay_id))
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ReplayWsMessage
        if (msg.type === "frames") {
          ticksRef.current = msg.ticks_processed ?? ticksRef.current
          // Apply every pane from this tick in ONE state update, so the grid
          // never renders with some panes advanced and others not.
          setPanes((prev) => {
            const next = { ...prev }
            for (const [tf, frame] of Object.entries(msg.frames)) {
              next[tf] = applyFrame(next[tf] ?? emptyPane(initialCapital), frame)
            }
            return next
          })
          // Same tick, same state update: every bar from this tick enters the
          // tape together, so the table can never show one pane ahead of
          // another any more than the chart grid could.
          setTape((prev) => {
            const rows: TapeRow[] = Object.entries(msg.frames).map(([tf, f], i) => ({
              seq: msg.ticks_processed * 10 + i,
              tf,
              t: f.bar.t,
              o: f.bar.o, h: f.bar.h, l: f.bar.l, c: f.bar.c, v: f.bar.v,
              position: f.position,
              signalType: f.signal?.type ?? null,
              signalReason: f.signal?.reason ?? null,
              pnl: f.portfolio_value - initialCapital,
              vwap: f.vwap,
              // The frame ships bands at 2 sigma, so this recovers sigma itself.
              sigma: (f.vwap != null && f.vwap_upper != null)
                ? (f.vwap_upper - f.vwap) / 2
                : null,
              barIndex: f.bars_processed,
            }))
            // The backend iterates panes fine -> coarse, so `rows` is already
            // [1m, 5m, 15m]. Prepending it unreversed puts the finest pane on
            // top, which is the row carrying the newest timestamp -- reversing
            // here put a 20:15 5m bar above a 20:19 1m bar and made a
            // newest-first tape read as though time ran backwards.
            return [...rows, ...prev].slice(0, TAPE_LIMIT)
          })
          setTicksProcessed(msg.ticks_processed)
          setTotalTicks(msg.total_ticks)
          setMarketTime(msg.market_time)
        } else if (msg.type === "timeframes") {
          setActiveTimeframes(msg.timeframes)
          setBaseTimeframe(msg.base_timeframe)
          setDataTimeframe(msg.data_timeframe)
          // Seed each new pane with the history the server replayed for it, so
          // it arrives showing the same moment as every other pane instead of
          // an empty row that fills in over the following minutes.
          setPanes((prev) => {
            const next = { ...prev }
            for (const [tf, bf] of Object.entries(msg.backfill)) {
              next[tf] = seedPane(bf, initialCapital)
            }
            return next
          })
          // ...and into the TAPE, so the new timeframe can be jumped to at once.
          // Without this a timeframe added part-way through only appeared in the
          // tape from its next live bar, so asking for it at an earlier moment
          // answered "no bar yet" -- which is exactly what someone adding it in
          // order to look at an earlier moment is trying to do.
          setTape((prev) => {
            const extra = backfillTapeRows(msg.backfill)
            return extra.length === 0 ? prev : newestFirst([...extra, ...prev])
          })
          if (msg.rejected.length > 0) {
            // Belt and braces: the button already reloads for finer timeframes,
            // so reaching here means the client's view of the data resolution
            // was stale. Say so rather than silently dropping the request.
            setTfNotice(
              `${msg.rejected.join(", ")} is finer than the loaded ${msg.data_timeframe} data — ` +
              "click it again to refetch at that resolution.",
            )
          } else if (msg.added.length > 0) {
            const bars = msg.added.map((tf) => msg.backfill[tf]?.bars_closed ?? 0)
            setTfNotice(
              `Added ${msg.added.join(", ")} — caught up to the current bar ` +
              `(${bars.join(", ")} bars of history).`,
            )
          }
        } else if (msg.type === "extended") {
          setFollow((f) => applyExtendReply(f, msg))
          setTotalTicks(msg.total_ticks)
          // `done` means the replay had consumed everything it had, i.e. it was
          // parked at the live edge waiting for data. Read from the ref rather
          // than `done`, because this handler closes over the status from the
          // render that opened the socket.
          if (shouldResumeAfterExtend(msg, statusRef.current === "done")) {
            // Parked at the edge and bars have arrived, so carry the tape forward
            // without the user pressing anything. A DELIBERATE pause is left
            // alone -- see shouldResumeAfterExtend.
            send("play")
            setStatus("playing")
          }
        } else if (msg.type === "reset") {
          resetAccumulators(); setStatus("ready")
        } else if (msg.type === "done") {
          setStatus("done")
          // Reaching the live edge on a session that ends today IS the moment to
          // start following. Leaving it to the checkbox meant a tape frozen at
          // 100%, which is indistinguishable from broken live data.
          if (shouldAutoFollow(endDateRef.current, nowEasternLabel(), dataSourceRef.current)) {
            setFollow((f) => (f.enabled ? f : { ...f, enabled: true }))
          }
        } else if (msg.type === "restored") {
          // A rebuilt session: every pane's whole history, so the grid, the
          // profiles and the tape show what they showed before the server went
          // away -- not just the bars after the fast-forward (2026-10-27).
          setPanes((prev) => {
            const next = { ...prev }
            for (const [tf, bf] of Object.entries(msg.backfill)) next[tf] = seedPane(bf, initialCapital)
            return next
          })
          setTape(newestFirst(backfillTapeRows(msg.backfill)))
        } else if (msg.type === "seeked") {
          // Position restored. Resume only if the tape was running when the
          // session died -- a paused tape must come back paused.
          ticksRef.current = msg.ticks_processed ?? ticksRef.current
          recoveringRef.current = false
          setError(null)
          if (recover?.thenPlay) {
            ws.send(JSON.stringify({ action: "play" }))
            setStatus("playing")
          } else {
            setStatus("ready")
          }
        } else if (msg.type === "swings") {
          setSwings(msg.swings)
        } else if (msg.type === "volume_context") {
          setVolCtx(msg.context)
        } else if (msg.type === "error") {
          setError(msg.message); setStatus("idle")
        }
      }
      ws.onerror = () => setError("WebSocket connection failed.")

      /**
       * The session lives in the API process's memory, so anything that
       * replaces that process -- a deploy, a crash, an OOM kill -- takes every
       * running replay with it.
       *
       * Without this handler the failure was silent and looked exactly like a
       * bug in the tape: the socket closed, no message ever arrived again, and
       * the UI carried on showing "Playing" over a frozen chart. A CLEAN
       * server-side close fires onclose and NOT onerror, which is why having
       * only the latter caught nothing.
       */
      ws.onclose = () => {
        const deliberate = closingRef.current
        closingRef.current = false
        const wasPlaying = statusRef.current === "playing" 
        // statusRef, not a setStatus updater. React may invoke an updater more
        // than once -- StrictMode does so deliberately -- and calling setError
        // from inside one is a side effect in the render phase.
        const lost = isLostSession({
          deliberate,
          current: wsRef.current === ws,
          status: statusRef.current,
        })
        if (!lost) return
        if (recoveringRef.current) {
          // A recovery attempt just died too -- the server is down, not
          // restarting. Stop and say so rather than retrying forever.
          recoveringRef.current = false
          setError(
            "The replay session was lost and could not be restored — the " +
            "server looks unavailable. Press Load Data once it is back.",
          )
          setStatus("idle")
          return
        }
        recoveringRef.current = true
        setError(null)
        setStatus("loading")
        void recoverSession(ticksRef.current, wasPlaying)
      }

      closingRef.current = false
      wsRef.current = ws
      setStatus("ready")
      if (recover && recover.seekTo > 0) {
        // On OPEN, not now. The socket was constructed a moment ago and is
        // still CONNECTING; sending then threw "Still in CONNECTING state" and
        // killed the rebuild (2026-10-27). The server has not been asked for
        // anything yet, so seeking on open cannot race a frame.
        const seek = JSON.stringify({ action: "seek", ticks: recover.seekTo })
        if (ws.readyState === WebSocket.OPEN) ws.send(seek)
        else ws.addEventListener("open", () => ws.send(seek), { once: true })
      } else if (recover) {
        recoveringRef.current = false
      }
    } catch (e) {
      setError((e as Error).message)
      setStatus("idle")
    }
  }

  function send(action: string, extra?: Record<string, unknown>) {
    // send() on a CLOSED socket throws InvalidStateError, so pressing Play
    // after the server went away replaced a frozen tape with an unhandled
    // exception. Check the state and say something useful instead.
    const ws = wsRef.current
    // Still opening -- Play pressed straight after Load Data. Queue it for the
    // open rather than calling a session that is about to work dead.
    if (ws && ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener("open", () => ws.send(JSON.stringify({ action, ...extra })), { once: true })
      return
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError(
        "That session is no longer running — press Load Data to start a new one.",
      )
      setStatus("idle")
      return
    }
    ws.send(JSON.stringify({ action, ...extra }))
  }

  const play = () => { send("play"); setStatus("playing") }
  const pause = () => { send("pause"); setStatus("paused") }
  const reset = () => { send("reset") }

  /**
   * Ask the server for bars that have printed since the session loaded.
   *
   * Guarded by shouldPoll so a slow provider cannot have several requests in
   * flight at once -- each one costs a refetch and a full resample, and one late
   * reply would otherwise arrive as a burst.
   */
  const pollLive = () => {
    if (!shouldPoll(followRef.current, wsRef.current?.readyState === WebSocket.OPEN)) return
    setFollow((f) => ({ ...f, waiting: true }))
    send("extend")
  }

  /**
   * The minute timer, alive only while following.
   *
   * Polls once immediately on switch-on rather than waiting a full minute for
   * the first answer -- the user has just asked whether anything is new, and a
   * silent minute reads as a control that did nothing.
   */
  useEffect(() => {
    if (!follow.enabled) return
    pollLive()
    const id = window.setInterval(pollLive, FOLLOW_POLL_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow.enabled])

  const toggleFollow = (on: boolean) =>
    setFollow((f) => on
      ? { ...f, enabled: true }
      // Clear the last result too: a stale "3 new bars" line under an unticked
      // box reads as though it were still happening.
      : { ...IDLE_FOLLOW })

  /**
   * Release the session and hand the form back.
   *
   * Reset REWINDS -- it replays the same session from tick 0, and the server
   * keeps its panes, so status stays "ready" and every setup field stays
   * locked. That left no way at all to change symbol, strategy or dates after
   * the first Load Data: the fields were disabled, and the only control that
   * looked like it should free them did not. Short of reloading the browser the
   * form was a dead end. This is the missing door out.
   */
  function changeSetup() {
    closeSocket()
    wsRef.current = null
    setStatus("idle")
    setActiveTimeframes([])
    setBaseTimeframe("")
    setDataTimeframe("")
    setFocus("")
    setPanes({})
    setTape([])
    setTicksProcessed(0)
    setTotalTicks(0)
    setMarketTime(null)
    setTfNotice(null)
    setError(null)
    setLockPrompt(false)
  }
  const changeSpeed = (v: number) => { setSpeed(v); send("set_speed", { speed: v }) }

  /** Re-scale a shipped 2-sigma band to the user's deviation setting.
   *  sigma = (upper - vwap) / 2, so value = vwap + mult * sigma. A negative mult
   *  negative, matching the reference dialog's "num dev dn = -2.0". */
  /** One tape row's band at `mult` sigma -- the row-level twin of atDev. */
  const rowBand = (row: TapeRow, mult: number): number | null =>
    (row.vwap == null || row.sigma == null) ? null : row.vwap + mult * row.sigma

  /** Shared formatter for the tape's numeric cells. */
  const tapeNum = price


  const atDev = (pane: PaneState, mult: number): number | null => {
    if (pane.vwap == null || pane.vwapUpper == null) return null
    return pane.vwap + mult * ((pane.vwapUpper - pane.vwap) / 2)
  }

  /**
   * Volume profile for a tape row: the profile as it stood at THAT bar, not the
   * latest one.
   *
   * Memoised because it is genuinely expensive -- a profile is a pass over every
   * bar up to that point, and the tape holds up to 400 rows. Keyed on the
   * settings as well as the row, so changing bins or the value-area percentage
   * invalidates every entry and the column re-derives live; steady-state
   * playback only ever computes the one new row per tick.
   */
  const profileCache = useRef(new Map<string, ReturnType<typeof computeVolumeProfile> | null>())

  /**
   * The profile of one timeframe as it stood at its `n`th bar, memoised --
   * over that timeframe's OWN specified days ending there, not the whole
   * shared range (see lib/profileWindow).
   */
  const profileAtCount = (tf: string, n: number, sessionOpen?: string) => {
    if (!showVp) return null
    const pane = panes[tf]
    if (!pane || pane.bars.length < 2) return null
    // pane.bars starts at the session's first bar except when a mid-session
    // addition truncated its backfill, so clamp rather than slicing past the end.
    const upto = Math.min(n, pane.bars.length)
    const from = sessionOpen ? sessionWindowStart(pane.bars, upto, sessionOpen) : profileWindowStart(pane.bars, upto, tf)
    const key = `${tf}|${from}|${upto}|${vpBins}|${vpValueArea}`
    const hit = profileCache.current.get(key)
    if (hit !== undefined) return hit
    const slice = pane.bars.slice(from, upto)
    const out = slice.length < 2
      ? null
      : computeVolumeProfile(
          slice.map((b) => ({ h: b.h, l: b.l, v: b.v })),
          vpBins, vpValueArea / 100,
        )
    // Bounded. The POC columns on the tape look up every shown timeframe at
    // every row's moment -- up to 400 rows x a dozen timeframes -- so the cap
    // is sized for that rather than one profile per row; at the old 4,000 it
    // would clear itself on every render and cache nothing.
    if (profileCache.current.size > 20000) profileCache.current.clear()
    profileCache.current.set(key, out)
    return out
  }

  /** The profile as it stood at THIS tape row's bar. */
  const profileAtRow = (row: TapeRow) => profileAtCount(row.tf, row.barIndex)

  /** POC / value-area for one timeframe, from the bars it has received so far. */
  const profileFor = (tf: string) => profileAtCount(tf, panes[tf]?.bars.length ?? 0)

  /** The same, over the current session only (Globex 18:00 when 24 hours): the Composite's period. */
  const sessionProfileFor = (tf: string) => profileAtCount(tf, panes[tf]?.bars.length ?? 0, session24h ? "18:00" : sessionStart)

  const ready = status !== "idle" && status !== "loading"

  /** A raw Eastern timestamp, rendered in the chosen clock. */
  const inTz = (iso: string) => addMinutesNaive(iso, tzOffset)
  /** A bar's CLOSE label, in the chosen clock. */
  const closeInTz = (iso: string, tfMinutes: number) =>
    addMinutesNaive(iso, tfMinutes + tzOffset)
  /** A time the user typed in the chosen clock, back to Eastern for matching. */
  const fromTz = (iso: string) => addMinutesNaive(iso, -tzOffset)
  const TZ_LABEL = TZ_CHOICES.find((z) => z.offset === tzOffset)?.short ?? "ET"

  // Switching source changes the universe, so a symbol that was valid before
  // may not exist now (NQ has no CSV). Fall back to the first one the source
  // does serve instead of leaving a selection that cannot load. Never while a
  // session is live -- the symbol is locked then, and silently changing it
  // under a running replay would be worse than leaving it stale.
  useEffect(() => {
    if (ready || !symbols || symbols.length === 0) return
    if (!symbols.some((s) => s.symbol === symbol)) setSymbol(symbols[0].symbol)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols, symbol, ready])

  /** Windows this symbol actually has data for. Empty = any date is fine. */
  const coverage = symbols?.find((s) => s.symbol === symbol)?.coverage ?? []
  const inCoverage = (from: string, to: string) =>
    coverage.length === 0 || coverage.some((w) => from <= w.end && to >= w.start)

  // Nudge the dates into a window that exists, but ONLY when the current range
  // misses entirely -- a range the user picked that does hold data is never
  // overwritten. Without this, selecting NVDA (data: 2025-01-02..2025-01-10)
  // with the default "last five days" produced an empty load and a message
  // about no bars, for a symbol that has plenty.
  useEffect(() => {
    if (ready || coverage.length === 0) return
    if (inCoverage(startDate, endDate)) return
    const latest = coverage[coverage.length - 1]
    setStartDate(latest.start)
    setEndDate(latest.end)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, dataSource, symbols, ready])

  /**
   * Why a field is fixed once a session is loaded.
   *
   * Timeframes were unlocked because a pane can be rebuilt from the frame
   * already in memory and caught up to the clock exactly (see
   * handleTimeframeToggle). Nothing else on this form has that property, so the
   * rest stay locked -- but they used to be locked SILENTLY: a greyed-out
   * control with no reason given, which is indistinguishable from a bug. Each
   * one now states what it would invalidate and how to change it.
   */
  const LOCK_REASON = {
    data:
      "it decides which bars the session is built from, and those are fetched once, at Load Data",
    symbol:
      "it changes both the bars and the contract spec (tick size and value) that every fill already booked was priced with",
    strategy:
      "each timeframe runs its own stateful strategy instance, so swapping it live would leave the new one with no history while positions opened by the old one are still on the book",
    money:
      "it feeds every fill already booked, so changing it mid-session would leave the portfolio value inconsistent with the trades that produced it",
  } as const

  const lockTitle = (kind: keyof typeof LOCK_REASON) =>
    ready
      ? `Fixed while a session is loaded — ${LOCK_REASON[kind]}. Press ✎ Change Setup to edit it.`
      : undefined

  /** Timeframes actually rendered: the user's selection, intersected with the
   *  panes the session has, ordered fine -> coarse.
   *
   *  Unticking a timeframe drops it from here and nothing else -- its pane goes
   *  on being stepped and streamed server-side. That is what makes re-ticking
   *  it instant and exactly in sync, and it means a UI toggle can never create
   *  or destroy backend state mid-tick. */
  const shownTimeframes = activeTimeframes
    .filter((tf) => timeframes.includes(tf))
    .sort((a, b) => TF_MINUTES[a] - TF_MINUTES[b])


  // The summary has to follow a pane that is actually on screen. Derived rather
  // than synced through an effect: hiding the focused timeframe would otherwise
  // paint one frame of a pane that is no longer in the table before the effect
  // corrected it. Falls back to the clock base, else the finest row still shown.
  const focusedTimeframe =
    shownTimeframes.includes(focus) ? focus
      : shownTimeframes.includes(baseTimeframe) ? baseTimeframe
        : shownTimeframes[0] ?? ""

  /** A timeframe was clicked. Allowed at any moment -- before Load, mid-
   *  playback, or paused -- and what it costs depends entirely on direction:
   *
   *    off      -> hide the row. No backend call, nothing lost.
   *    on again -> unhide. No backend call; the pane never stopped updating.
   *    new, >= data resolution -> ask the server for a pane and backfill it.
   *    new, <  data resolution -> the bars do not exist at that resolution, so
   *                               this refetches. The only case that restarts. */
  function handleTimeframeToggle(tf: string) {
    const on = timeframes.includes(tf)
    if (on && timeframes.length === 1) return       // never leave zero rows

    const next = on
      ? timeframes.filter((x) => x !== tf)
      : [...timeframes, tf].sort((a, b) => TF_MINUTES[a] - TF_MINUTES[b])
    setTimeframes(next)
    setTfNotice(null)

    if (!ready) {
      // Move the range to the chart setup for the COARSEST timeframe now
      // selected -- every pane shares one range, and the coarsest is the one
      // that needs the most history to show anything at all.
      //
      // Only while this is still a form. Once a session is running its bars
      // were fetched for the range it started with, and rewriting the dates
      // underneath would describe a session that is not the one on screen --
      // which is also why the stepper and date fields lock on `ready`.
      // Never once the user has chosen dates: the range they picked stands.
      const start = datesChosen.current ? null : startDateForTimeframes(endDate, next)
      if (start) setStartDate(start)
      return                                        // no session yet: just a form
    }
    if (on) {
      setTfNotice(`${tf} hidden. Its pane keeps running, so re-adding it is instant.`)
    } else if (activeTimeframes.includes(tf)) {
      setTfNotice(`${tf} shown again — it never stopped updating, so it is already current.`)
    } else if (dataTimeframe && !isBuildableFrom(tf, dataTimeframe)) {
      // Either finer than the source, or coarser but not a whole multiple of
      // it -- both would need bars the loaded frame cannot produce honestly.
      setTfNotice(`${tf} cannot be built from the loaded ${dataTimeframe} bars — refetching from the start.`)
      void handleLoad(next)
    } else {
      send("add_timeframes", { timeframes: [tf] })
    }
  }
  const done = status === "done"
  //: Only a live date can go stale -- a historical day is complete the moment
  //  it is fetched, so warning about it would be noise.
  const isToday = endDate === new Date().toISOString().slice(0, 10)

  // The stats panel, equity chart and trade table follow ONE pane at a time --
  // each timeframe has its own broker and equity curve, so summing them would
  // be meaningless. Defaults to the clock's base; click a pane header to switch.
  const shown: PaneState = panes[focusedTimeframe] ?? emptyPane(initialCapital)

  /**
   * Jump the tape to the first row at or before a wall-clock moment.
   *
   * The tape is newest-first, so "at or before" means the first row scanning
   * downward whose bar close is <= the target -- that is the bar that was
   * current at that moment. Only bars that have actually been replayed exist,
   * so asking for a time playback has not reached yet says so rather than
   * silently landing somewhere near it.
   */
  function jumpToTime() {
    setJumpNote(null)
    const day = jumpDate || (shownTape.length ? shownTape[0].t.slice(0, 10) : "")
    if (!day) { setJumpNote("Nothing loaded yet."); return }
    // Checked before anything else: an impossible day otherwise reaches the
    // comparison and comes back as "playback has not got there yet", which
    // sounds like a data problem rather than a typo in the year.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setJumpNote(`"${day}" is not a date. Expected YYYY-MM-DD.`)
      return
    }
    if (shownTape.length) {
      const [first, last] = [shownTape[shownTape.length - 1].t.slice(0, 10),
                             shownTape[0].t.slice(0, 10)]
      if (day < first || day > last) {
        setJumpNote(
          `${day} is outside the loaded data, which runs ${first} to ${last}. ` +
          `Check the year, or reload with a range that covers it.`,
        )
        return
      }
    }
    // The user types in whatever clock the table is showing, so convert back
    // to Eastern before matching against the bars.
    const target = fromTz(`${day} ${jumpTime}`)

    // MATCHED ON THE BAR'S OPEN, not its close.
    //
    // A broker platform's tooltip gives the open -- "8/13/26 1:20 PM" is the bar
    // running 1:20 to 1:40 on 20m. Matching on the close meant reading that
    // tooltip and mentally adding the bar length before typing, a different sum
    // for every timeframe, and getting it wrong lands on the ADJACENT bar, whose
    // OHLC is plausible and completely different. That cost four rounds of "the
    // values do not match" that were not value bugs at all.
    //
    // The Opened column is the one people compare against, so it is the one the
    // Jump field now speaks.
    const label = (r: TapeRow) => barOpenLabel(r.t)

    if (shownTape.length === 0) { setJumpNote("No bars yet — press Play first."); return }

    const newest = label(shownTape[0])
    const oldest = label(shownTape[shownTape.length - 1])
    // Same values in the clock the table is showing, for the messages below.
    // Matching stays in Eastern; only the wording changes.
    const newestShown = inTz(shownTape[0].t)
    const oldestShown = inTz(shownTape[shownTape.length - 1].t)
    const typedShown = `${day} ${jumpTime}`

    // The tape holds only bars that have actually been REPLAYED, which is not the
    // same as the bars the session loaded. Asking for a later time used to land on
    // the newest row and call it "the closest bar", which read as though the data
    // were missing -- the loaded day was complete, playback had simply not reached
    // that point. Distinguish the two cases explicitly.
    if (target > newest) {
      // Three cases, and they need different answers. The message used to say
      // "press Play" for all of them, which is advice that cannot work when the
      // requested minute has not happened yet -- the reported case was asking
      // for 18:00 at 09:20, where no amount of playing produces that bar.
      const nowET = nowEasternLabel()
      if (target > nowET) {
        setJumpNote(
          `${typedShown} ${TZ_LABEL} has not traded yet — it is still ahead of the ` +
          `current time. The tape ends at ${newestShown} ${TZ_LABEL}, which is all ` +
          `the market has produced so far.`,
        )
      } else if (done) {
        // Playback finished at the edge of a snapshot taken when the session was
        // loaded. Bars after that point exist upstream by now; reloading fetches
        // them, whereas Play has nothing left to advance through.
        setJumpNote(
          `Playback finished at ${newestShown} ${TZ_LABEL}, before ${typedShown}. ` +
          `That is where the data ended when this session loaded — reload to pull ` +
          `the bars that have printed since.`,
        )
      } else {
        setJumpNote(
          `Playback has only reached ${newestShown} ${TZ_LABEL}. Press ▶ Play to ` +
          `carry the tape forward past ${typedShown}, then jump again.`,
        )
      }
      return
    }
    if (target < oldest) {
      setJumpNote(
        `The tape starts at ${oldestShown} ${TZ_LABEL}, which is later than ${typedShown}.`,
      )
      return
    }

    // One row per selected timeframe. Newest-first, so the first row of a given
    // timeframe at or before the target is the bar that was current on that
    // timeframe at that moment.
    //
    // "Current" means the last bar to have CLOSED by then. A coarse timeframe's
    // bar containing the target may still have been forming -- at 09:47 the
    // hourly bar covering 09:00-10:00 has not closed, so its match is the one
    // closing 09:00. The Opened and Bar close columns show that span, so which
    // bar was matched is visible rather than assumed.
    const hits: TapeRow[] = []
    const missing: string[] = []
    for (const tf of shownTimeframes) {
      const hit = shownTape.find((r) => r.tf === tf && label(r) <= target)
      if (hit) hits.push(hit)
      else missing.push(tf)
    }
    if (hits.length === 0) {
      setJumpNote(
        `No bar at or before ${typedShown} ${TZ_LABEL} on any selected timeframe.`,
      )
      return
    }

    setJumpedRows(hits)

    // MATCHING is done in Eastern, because that is what the bars carry. SAYING
    // must use the clock the table is showing, or the note contradicts the
    // column beside it: with CT selected the Opened column read 05:15 while this
    // sentence said 06:15, which reads as the jump having landed somewhere else.
    const shown = (r: TapeRow) => inTz(r.t)
    const typed = `${day} ${jumpTime}`

    const exact = hits.filter((h) => label(h) === target).length
    const head = hits.length === 1
      ? (exact ? `Showing the bar that opened ${shown(hits[0])} ${TZ_LABEL}.`
               : `Showing the bar that opened ${shown(hits[0])} ${TZ_LABEL} — the last one to open at or before ${typed}.`)
      : `Showing ${hits.length} timeframes, by bar OPEN, at ${typed} ${TZ_LABEL} — ` +
        hits.map((h) => `${h.tf} opened ${shown(h)}`).join(", ") + "."
    setJumpNote(
      missing.length
        ? `${head} No bar yet on ${missing.join(", ")}.`
        : head,
    )
  }

  // Hidden timeframes keep streaming, so their rows keep arriving; filter at
  // render rather than on receipt, so re-showing a timeframe brings its history
  // back instead of leaving a hole for the bars it was hidden for.
  const shownTape = tape.filter((r) => timeframes.includes(r.tf))

  // A jump shows exactly the matched bar; otherwise the newest window of the
  // live tape. Only a window is ever rendered -- 20,000 rows x 16 columns would
  // not survive a single tick.
  //: First and last day present on the tape, for bounding the jump date.
  //  Newest-first, so the last row is the oldest.
  const tapeDayRange: [string, string] | null = shownTape.length
    ? [shownTape[shownTape.length - 1].t.slice(0, 10), shownTape[0].t.slice(0, 10)]
    : null

  const tapeWindow = jumpedRows ?? shownTape.slice(0, TAPE_WINDOW)

  // Deviation colour groups, shared by BOTH deviation tables.
  //
  // One entry per rendered column, in render order: [+d0, -d0, +d1, -d1, ...].
  // Each column is grouped on its own -- Upper +1s and Upper +2s are different
  // bands, so a whole number shared between them is a coincidence, not two
  // readings agreeing on a level. Upper and lower draw from disjoint palettes,
  // so the two sides can never wear the same colour.
  //
  // WHY ONE GROUPING FOR TWO TABLES
  // Live state and the Consolidated tape show the same columns from different
  // angles: Live state is one row per TIMEFRAME at the current moment, the tape
  // is one row per BAR over time. Grouping them separately would be simpler, and
  // wrong in a way that matters -- 7816 could come out gold in one table and
  // green in the other, so the colour would stop meaning "same level" the moment
  // you looked from one table to the next. Feeding both value sets into one
  // grouping keeps a whole number tied to one colour everywhere on the page.
  //
  // Derived on every render from the tape window, the visible timeframes, the
  // panes and the sigma levels, so changing the date, the jumped moment, the
  // timeframe selection or the sigma set re-derives it with no cache to
  // invalidate.
  const devColumns = devLevels.flatMap((d) => [
    {
      side: "upper" as const,
      values: [
        ...tapeWindow.map((r) => rowBand(r, d)),
        ...shownTimeframes.map((tf) => atDev(panes[tf] ?? emptyPane(initialCapital), d)),
      ],
    },
    {
      side: "lower" as const,
      values: [
        ...tapeWindow.map((r) => rowBand(r, -d)),
        ...shownTimeframes.map((tf) => atDev(panes[tf] ?? emptyPane(initialCapital), -d)),
      ],
    },
  ])
  const devColors = buildDeviationColorGroups(devColumns, {
    upperPalette: devPalettes.upper,
    lowerPalette: devPalettes.lower,
  })

  // ── The two POC columns ────────────────────────────────────────────
  /**
   * One profile per shown timeframe, computed once per tick.
   *
   * The POC columns need EVERY timeframe's POC before the first row renders --
   * the average is over all of them -- so the profiles are built here rather
   * than inline per cell. That is also less work than before: the table used
   * to call profileFor for the POC, VAHigh and VALow cells separately, a full
   * pass over each pane's bars three times per row, every render.
   *
   * Keyed on the timeframe list as a STRING: shownTimeframes is rebuilt by
   * filter+sort every render, so the array itself would memoise nothing.
   */
  const shownTfKey = shownTimeframes.join(",")
  const paneProfiles = useMemo(() => {
    const out = new Map<string, ReturnType<typeof profileFor>>()
    if (!showVp) return out
    for (const tf of shownTimeframes) out.set(tf, profileFor(tf))
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showVp, shownTfKey, panes, vpBins, vpValueArea])

  // Ask the server for each timeframe's newest swing once the bars stop moving
  // -- paused, finished, or between live candles. NOT while a replay is running:
  // the server counts the swings between two ticks, and asking every second
  // slowed playback enough to fail the grid's own tests (2026-11-17). So the
  // swing columns show the last settled swing until the tape rests.
  useEffect(() => {
    const id = setTimeout(() => {
      const ws = wsRef.current
      if (ws?.readyState !== WebSocket.OPEN) return
      ws.send(JSON.stringify({ action: "swings" }))
      ws.send(JSON.stringify({ action: "volume_context" }))
    }, 700)
    return () => clearTimeout(id)
  }, [ticksProcessed, activeTimeframes])

  /** Sir's swing levels (2026-11-17) for each timeframe's newest swing, off the pane's own bars. */
  const swingLevels = useMemo(() => {
    const out = new Map<string, ReturnType<typeof swingBreakeven>>()
    for (const tf of shownTimeframes) {
      const st = swings[tf]
      if (st && panes[tf]) out.set(tf, swingBreakeven(panes[tf].bars, st.from, st.to))
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownTfKey, panes, swings])

  /** Sir's order flow per timeframe (2026-11-26): the newest bar's Volume Delta and
   *  CVD, and the newest CVD divergence between its recent 10 Leg points. */
  const divSet = useStudySettings((st) => st.s.div)
  const orderFlow = useMemo(() => {
    const out = new Map<string, ReturnType<typeof orderFlowNow>>()
    for (const tf of shownTimeframes) {
      if (panes[tf]) out.set(tf, orderFlowNow(panes[tf].bars, swings[tf]?.points ?? [], volCtx[tf], volLength,
        { weakBelow: divSet.minStrength, strongAbove: divSet.strongAbove, regular: divSet.regular, hidden: divSet.hidden }))
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownTfKey, panes, swings, volCtx, volLength, divSet])

  /** EMA Cluster per timeframe (2026-12-03, "for all timeframe"): the newest bar's zone on /ES
   *  1m - 1h, the tight-cluster check by that timeframe's delta elsewhere -- the chart's rules. */
  const emaSet = useStudySettings((st) => st.s.ema)
  const emaNow = useMemo(() => {
    const out = new Map<string, ReturnType<typeof emaClusterNow>>()
    const es = /^M?ES$/i.test(symbol)
    for (const tf of shownTimeframes) {
      const m = timeframeMinutes(tf)
      if (panes[tf]) out.set(tf, emaClusterNow(panes[tf].bars, m, es, { by: emaSet.by, delta: emaDeltaFor(m, emaSet) }))
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownTfKey, panes, emaSet, symbol])

  /** POC Match and POC vs Avg, over exactly the timeframes on screen. */
  // ── POC Match / POC vs Avg on the Consolidated tape ────────────────
  /*
   * The tape is the PAST of the Live state table and carries its two POC
   * columns. POC vs Avg there is measured against the SAME common average
   * the Live table prints in its header -- one number for every row, shown in
   * the tape's header too. Specified 2026-10-26, replacing a per-row average
   * taken at each row's own moment, which printed a different reference on
   * every row.
   */

  /**
   * ONE colour per level for both tables, so 5823 is the same colour in the
   * Live state table and on the tape -- the rule the VWAP band columns follow.
   */
  const livePocs = shownTimeframes.map((tf) => paneProfiles.get(tf)?.poc)
  const pocLevelValues = [
    ...livePocs,
    ...(showVp ? tapeWindow.map((r) => profileAtRow(r)?.poc) : []),
  ]
  // The Live table's levels take the first (most distinct) colours.
  const pocLevelColors = buildLevelColorMap(pocLevelValues, livePocs)

  const pocCols = buildPocColumns(
    shownTimeframes.map((tf) => ({ tf, poc: paneProfiles.get(tf)?.poc })),
    pocLevelColors,
  )
  /**
   * VAH vs Avg and VAL vs Avg (2026-10-27), the POC vs Avg method applied to
   * the value-area bounds: the average of the selected timeframes' VA High
   * (or Low), each one green above it and red below. The tape measures its
   * rows against these same common averages, as it does for POC.
   */
  const vahCols = averageColumn(shownTimeframes.map((tf) => ({ tf, value: paneProfiles.get(tf)?.vah })))
  const valCols = averageColumn(shownTimeframes.map((tf) => ({ tf, value: paneProfiles.get(tf)?.val })))


  /** The heading row over a Market Grid table: every column under a group, sir's four
   *  zones in price order, a border between groups (user, 2026-11-20). */
  const gridGroups = (lead: [string, number, string][], tail: [string, number, string][], past = false) => {
    const g: [string, number, string, string?][] = [
      ...lead,
      ...(showVp && showVwap ? [["Price zone", 1, "grp-pz", past ? "where price was at that candle" : "where price is now"]] as [string, number, string, string][] : []),
      ...(showVp ? [["Resistance level", 2, "grp-res", "above = buy / reversal"]] as [string, number, string, string][] : []),
      ...(showVwap ? [["Breakout zone", 1 + 2 * devLevels.length, "grp-brk", "VWAP high → VAH low"]] as [string, number, string, string][] : []),
      ...(showVp ? [["Equilibrium core · POC", 3, "grp-core", "neutral = no trade zone"],
                    ["Support floor", 2, "grp-sup", "below = short / reversal"]] as [string, number, string, string][] : []),
      ...tail,
    ]
    return g
  }
  const groupRow = (g: [string, number, string, string?][]) => {
    return (
      <tr className="grp-row">
        {g.map(([name, span, cls, note]) => (
          <th key={name} colSpan={span} className={`grp ${cls}`}>
            {name}{note && <span className="grp-note">{note}</span>}
          </th>
        ))}
      </tr>
    )
  }
  const liveGroups = gridGroups([["Time", 3, "grp-time"], ["OHLC", 5, "grp-ohlc"], ["Volume", 4, "grp-vol"], ["Trade", 3, "grp-trade"]],
                                [["Swing", 7, "grp-swing"], ["Order flow", 4, "grp-flow"], ["EMA Cluster", 1, "grp-ema"], ["Signal", 1, "grp-sig"]])
  const tapeGroups = gridGroups([["Time", 3, "grp-time"], ["OHLC", 5, "grp-ohlc"], ["Volume", 4, "grp-vol"]], [["Trade", 2, "grp-trade"]], true)
  /** Hides a switched-off group's cells by position. display:none, not a collapsed
   *  <col>: Chrome still sizes the row from collapsed cells, which left rows 200px tall.
   *  Rows with a colSpan cell (an empty-table message) are left alone. */
  const hideColsStyle = (g: [string, number, string, string?][], cls: string) => {
    const rules: string[] = []
    let col = 0
    g.forEach(([name, span], gi) => {
      if (hiddenCols.includes(name)) {
        rules.push(`table.${cls} tr.grp-row > :nth-child(${gi + 1})`)
        for (let i = 1; i <= span; i++)
          rules.push(`table.${cls} tr:not(.grp-row):not(:has(> [colspan])) > :nth-child(${col + i})`)
      }
      col += span
    })
    return rules.length ? <style>{`${rules.join(",\n")} { display: none; }`}</style> : null
  }
  /** The Columns settings: the table's groups, nested under Bar / Levels / Analysis. */
  const columnsPanel = (g: [string, number, string, string?][], table: string) => {
    const names = g.map(([n]) => n)
    const show = (ns: string[], on: boolean) =>
      setHiddenCols((h) => on ? h.filter((x) => !ns.includes(x)) : [...new Set([...h, ...ns])])
    const items: StudyItem[] = COLUMN_SETS.map(([title, members]) => {
      const here = members.filter((m) => names.includes(m))
      return {
        key: title, label: title, aria: `Show ${title} columns`,
        checked: here.some((m) => !hiddenCols.includes(m)), onChange: (on: boolean) => show(here, on),
        children: here.map((m) => ({
          key: m, label: m, aria: `Show ${m} columns`,
          summary: `${g.find(([n]) => n === m)?.[1]} column${g.find(([n]) => n === m)?.[1] === 1 ? "" : "s"}`,
          checked: !hiddenCols.includes(m), onChange: (on: boolean) => show([m], on),
        })),
      }
    }).filter((i) => i.children.length)
    return (
      <StudiesPanel title="Columns" inline className="cols-panel"
                    groups={[{ title: table, items }]} expanded={null} onExpand={() => {}}
                    onClose={() => setColsOpen(null)} />
    )
  }
  // Market Grid settings (user, 2026-11-27: "check the table's columns ... what is missing
  // in settings"): one entry per column group, its switch shows / hides the columns,
  // its Settings opens what drives them. Shares the chart's VolumeAvg length, swing
  // deviations, Delta and CVD Divergence settings -- one value, every place it shows.
  const showCols = (ns: string[], on: boolean) =>
    setHiddenCols((h) => on ? h.filter((x) => !ns.includes(x)) : [...new Set([...h, ...ns])])
  const colsOn = (ns: string[]) => ns.some((n) => !hiddenCols.includes(n))
  const vwapGridSettings = (
    <div className="space-y-3">
      <div className="space-y-1 col-span-2">
                  <span className="text-xs text-muted-foreground">
                    deviations (&plusmn;&sigma;) &mdash; {devLevels.length} selected
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_DEV_LEVELS.map((d) => {
                      const on = devLevels.includes(d)
                      return (
                        <Button
                          key={d} type="button" size="sm"
                          variant={on ? "default" : "secondary"}
                          aria-pressed={on}
                          aria-label={`deviation ${d}`}
                          onClick={() => setDevLevels((prev) =>
                            prev.includes(d)
                              ? prev.filter((x) => x !== d)
                              : [...prev, d].sort((a, b) => a - b))}
                        >
                          {on ? "✓ " : ""}&plusmn;{d.toFixed(1)}
                        </Button>
                      )
                    })}
                  </div>
                </div>
      <p className="text-[11px] text-muted-foreground">Bands re-scale from the session sigma already computed for these bars, so changes apply immediately.</p>
                <div className="col-span-full">
                  <DeviationColorSettings
                    palettes={devPalettes}
                    onChange={updateDevPalettes}
                    onReset={resetDevPalettes}
                    upperColumns={devColors.perColumn
                      .filter((c) => c.side === "upper").map((c) => c.groups)}
                    lowerColumns={devColors.perColumn
                      .filter((c) => c.side === "lower").map((c) => c.groups)}
                    savedNote={devColorNote}
                  />
                </div>

    </div>
  )
  const vpGridSettings = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-muted-foreground">rows (bins)</span>
                  <Input type="number" min={4} max={200} value={vpBins} aria-label="rows (bins)"
                         onChange={(e) => setVpBins(Math.max(4, Number(e.target.value)))} />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-muted-foreground">value area percent</span>
                  <Input type="number" min={1} max={100} value={vpValueArea} aria-label="value area percent"
                         onChange={(e) => setVpValueArea(Number(e.target.value))} />
                </label>
      </div>
      <div className="sf-group">
        <div className="sf-legend">Profile days per timeframe</div>
        <div className="grid grid-cols-4 gap-x-3 gap-y-0.5 font-mono text-[12px]">
          {ALL_TIMEFRAMES.map((tf) => (
            <span key={tf} className="flex justify-between gap-2"><span className="text-muted-foreground">{tf}</span><span>{daysFor(tf) ? `${daysFor(tf)} D` : "all"}</span></span>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">VA High, POC and VA Low, and their Match columns, use each timeframe's own days, up to the candle.</p>
      </div>
    </div>
  )
  const gridSettingGroups: StudyGroup[] = [{ title: "Column groups", items: [
    { key: "volume", label: "Volume", aria: "Show Volume columns", checked: colsOn(["Volume"]), onChange: (on) => showCols(["Volume"], on),
      summary: `Vol Avg ${volLength} · buyers / sellers by where each candle closes`, settingsLabel: "Volume settings",
      settings: <VolumeAvgPanel length={volLength} onLength={setVolLength} inline onClose={() => {}} /> },
    { key: "vwap", label: "Breakout zone · VWAP", aria: "Show Breakout zone columns", checked: colsOn(["Breakout zone"]),
      onChange: (on) => showCols(["Breakout zone"], on),
      summary: `Deviations ${devLevels.map((d) => `±${d}`).join(" ") || "none"}`, settingsLabel: "VWAP deviation settings",
      settings: vwapGridSettings },
    { key: "vp", label: "Levels · Volume Profile", aria: "Show Volume Profile columns",
      checked: colsOn(["Price zone", "Resistance level", "Equilibrium core · POC", "Support floor"]),
      onChange: (on) => showCols(["Price zone", "Resistance level", "Equilibrium core · POC", "Support floor"], on),
      summary: `${vpBins} rows · value area ${vpValueArea}% · each timeframe's own days`, settingsLabel: "Volume Profile settings",
      settings: vpGridSettings },
    { key: "swing", label: "Swing", aria: "Show Swing columns", checked: colsOn(["Swing"]), onChange: (on) => showCols(["Swing"], on),
      summary: `Deviation 10 Leg ${zzDev10} · 3 Leg ${zzDev3}`, settingsLabel: "Swing settings", settings: <SwingCountSettings /> },
    { key: "flow", label: "Order flow", aria: "Show Order flow columns", checked: colsOn(["Order flow"]),
      onChange: (on) => showCols(["Order flow"], on),
      children: [
        { key: "gdelta", label: "Volume Delta · Delta %", aria: "Volume Delta", checked: true, onChange: () => {}, noSwitch: true,
          summary: `Strong past ±${deltaSet.filter}%`, settingsLabel: "Volume Delta settings", settings: <DeltaSettings /> },
        { key: "gcvd", label: "CVD", aria: "CVD", checked: true, onChange: () => {}, noSwitch: true,
          summary: "Restarts 6 PM, 12 AM, 8 AM ET" },
        { key: "gdiv", label: "CVD Divergence", aria: "CVD Divergence", checked: true, onChange: () => {}, noSwitch: true,
          summary: `10 Leg swings · min ${divSet.minStrength} · strong > ${divSet.strongAbove}`, settingsLabel: "CVD Divergence settings",
          settings: <DivergenceSettings /> },
      ] },
    { key: "ema", label: "EMA Cluster", aria: "Show EMA Cluster column", checked: colsOn(["EMA Cluster"]),
      onChange: (on) => showCols(["EMA Cluster"], on),
      summary: `/ES 1m–1h: zones by ${emaSet.by === "atr" ? "ATR(14)" : "points"} · other timeframes: δ`,
      settingsLabel: "EMA Cluster settings", settings: <EmaClusterSettings /> },
  ] }]
  /** "X vs Avg" header: the name, and the average it measures from in brackets. */
  const vsAvgHeader = (name: string, average: number | null, title: string) => (
    <th className="text-right p-2 font-medium whitespace-nowrap" title={title}>
      {name}
      {average != null && (
        <span className="ml-1 font-mono text-[10px] text-muted-foreground normal-case">
          ({average.toFixed(2)})
        </span>
      )}
    </th>
  )
  /** "X vs Avg" cell: ▲ +d green above the average, ▼ -d red below. */
  const vsAvgCell = (what: string, value: number | null | undefined, average: number | null) => {
    if (value == null || !Number.isFinite(value) || average == null) {
      return <td className="p-2 text-right font-mono text-muted-foreground">{"—"}</td>
    }
    const v = sideVsAverage(value, average)
    const color = v.side === "above" ? GOOD : v.side === "below" ? CRITICAL : NEUTRAL
    return (
      <td className="p-2 text-right font-mono whitespace-nowrap" style={{ color }}
          title={`${what} ${value.toFixed(2)} is ${v.side === "equal" ? "at" : v.side} the average ${average.toFixed(2)}`}>
        {`${v.side === "above" ? "▲" : v.side === "below" ? "▼" : "="} ${avgWord(v.side)} ${v.diff > 0 ? "+" : ""}${v.diff.toFixed(2)}`}
      </td>
    )
  }
  // ── setup readiness ────────────────────────────────────────────────
  // Each step is "done" when it holds a value the session can actually be
  // built from -- which is what turns its badge from a number into a tick.
  // Icon per strategy parameter. Keyed on the registry name so a strategy
  // that ships a new param still renders -- it just falls back to the ruler.
  const PARAM_ICON: Record<string, typeof Activity> = {
    rsi_overbought: Activity,
    rsi_oversold: TrendingDown,
    swing_lookback: BarChart3,
  }
  /** Put every setup field back to the value it had on a fresh page.
   *
   *  Distinct from the transport's Reset, which rewinds the loaded session and
   *  leaves the form alone. This one touches only the form and never the
   *  session -- so it is refused while one is loaded rather than silently
   *  desyncing the fields from the bars on screen. */
  function resetAllFields() {
    const d = defaultDateRange()
    setSymbol("ES")
    setDataSource("synthetic")
    setTimeframes(["5m"])
    setStrategyId("rsi_divergence")
    setParams({ rsi_overbought: 94, rsi_oversold: 2, swing_lookback: 5 })
    setInitialCapital(100_000)
    setContractsPerTrade(1)
    setCommission(2.5)
    setSession24h(false)
    setSessionStart("09:30")
    setSessionEnd("16:00")
    setStartDate(d.start)
    setEndDate(d.end)
    datesChosen.current = false
    setSpeed(0.1)
  }

  const [pickerOpen, setPickerOpen] = useState(false)
  const currentSymbol = (symbols ?? []).find((x) => x.symbol === symbol)
  const reducedMotion = useReducedMotion()
  const step1Done = !!symbol && !!dataSource && !!strategyId
  const step2Done = timeframes.length > 0 && !!startDate && !!endDate
  const step3Done = initialCapital > 0 && contractsPerTrade > 0

  // Session length, in the same units the field is typed in. Wraps past
  // midnight (Globex runs 18:00 -> 17:00 the next day), which a plain
  // subtraction gets wrong by 23 hours.
  const sessionMinutes = (() => {
    if (session24h) return 24 * 60
    const [h1, m1] = sessionStart.split(":").map(Number)
    const [h2, m2] = sessionEnd.split(":").map(Number)
    if ([h1, m1, h2, m2].some((n) => Number.isNaN(n))) return 0
    const d = (h2 * 60 + m2) - (h1 * 60 + m1)
    return d > 0 ? d : d + 24 * 60
  })()
  const sessionLabel = session24h
    ? "24h"
    : `${Math.floor(sessionMinutes / 60)}h ${String(sessionMinutes % 60).padStart(2, "0")}m`

  const dayCount = (() => {
    const a = Date.parse(startDate), b = Date.parse(endDate)
    if (Number.isNaN(a) || Number.isNaN(b)) return 0
    return Math.max(0, Math.round((b - a) / 86_400_000) + 1)
  })()

  // Weekdays in the range. Not the same as calendar days -- a Fri-Mon
  // selection is four days but only two sessions, and the difference is what
  // decides whether a backtest has the sample it looks like it has.
  const tradingDays = (() => {
    const a = Date.parse(startDate), b = Date.parse(endDate)
    if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0
    let n = 0
    for (let t = a; t <= b; t += 86_400_000) {
      const d = new Date(t).getUTCDay()
      if (d !== 0 && d !== 6) n++
    }
    return n
  })()

  const sourceLabel =
    dataSources?.find((d) => d.id === dataSource)?.label ?? dataSource
  const sourceIsLive = /schwab|rithmic/i.test(dataSource)

  const { completedTrades, position, portfolioValue, lastSignal } = shown

  const pnls = completedTrades.map((t) => t.pnl)
  const wins = pnls.filter((p) => p > 0)
  const losses = pnls.filter((p) => p <= 0)
  const totalPnl = pnls.reduce((a, b) => a + b, 0)
  const winRate = completedTrades.length ? (wins.length / completedTrades.length) * 100 : 0
  const avgWin = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0
  const avgLoss = losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : 0

  // Series behind the tile sparklines. Each is derived from the same completed
  // trades as the number beside it, so a spark can never disagree with its own
  // figure. Cumulative/running values rather than raw ones -- a spark of
  // individual trade P&Ls is noise; the running curve is the thing reported.
  const cumPnl = pnls.reduce<number[]>((acc, p) => {
    acc.push((acc[acc.length - 1] ?? 0) + p)
    return acc
  }, [])
  const equitySeries = cumPnl.map((v) => initialCapital + v)
  const runningMean = (xs: number[]) => xs.reduce<number[]>((acc, v, i) => {
    acc.push((acc[i - 1] ?? 0) * (i / (i + 1)) + v / (i + 1))
    return acc
  }, [])
  const winSeries = runningMean(wins)
  const lossSeries = runningMean(losses)
  const roiPct = initialCapital > 0
    ? ((portfolioValue - initialCapital) / initialCapital) * 100
    : 0

  return (
    <div className="flex flex-col gap-1.5 p-4 pt-2 w-full max-w-none">
      {/* Clicking a locked field used to do NOTHING -- a disabled control
          swallows the click, so the field simply refused to open with no
          feedback at all. That is what "completely locked with no way out"
          actually looked like: the tooltip explaining it needs a deliberate
          hover, which nobody does to a control they think is broken.

          Locked controls now have pointer-events:none (see .setup-locked in
          index.css), so the click lands on their wrapper and reaches this
          handler, which answers the question the click was asking. */}
      {/* The handle for the block below, shown only while a session holds the
          form. It reads as one strip on a page whose next element is the live
          tape, rather than as three collapsed cards. */}
      {ready && (
        <button
          type="button"
          onClick={() => setSetupExpanded((v) => !v)}
          aria-expanded={setupExpanded}
          className="flex w-full items-center gap-2 rounded-lg border border-[color:var(--hairline-soft)]
                     bg-[var(--grid-head)] px-3 py-1.5 text-left text-[12px]
                     hover:border-[color:var(--hairline-firm)]"
        >
          <ChevronsUpDown size={13} strokeWidth={2.2} className="shrink-0 text-muted-foreground" />
          <span className="font-semibold uppercase tracking-[0.08em] text-muted-foreground">Setup</span>
          <span className="text-muted-foreground/75">
            {setupExpanded ? "hide" : "show"} instrument, period and parameters
          </span>
          <span className="ml-auto rounded px-1.5 py-px text-[10px] font-bold tracking-[0.07em]
                           bg-[color:var(--raise-2)] text-muted-foreground
                           ring-1 ring-[color:var(--hairline-mid)]">
            LOCKED FOR THIS SESSION
          </span>
        </button>
      )}
      <div
        hidden={ready && !setupExpanded}
        className={`w-full space-y-2 ${ready ? "setup-locked" : ""}`}
        onClickCapture={(e) => {
          if (!ready) return
          const el = e.target as HTMLElement
          if (el.querySelector?.("[disabled], [data-disabled]")) setLockPrompt(true)
        }}
      >
        <StepSection n={1} title="Instrument & strategy" done={step1Done} delay={0.04}
                     hint={ready ? "locked for this session" : undefined}>
        {/* THREE ROWS, NOT ONE GRID
            Symbol / Data Source / Strategy, then the dates, then the day count.

            It was a single six-column grid, which produced two complaints that
            were really the same problem: choosing Schwab pushed Strategy onto
            the next line, and the dates row sat beside a large empty gap.

            The Schwab status was a grid CELL spanning two columns, so it
            competed with the fields for width and reflowed the row the moment
            it appeared. It belongs to the Data Source select, so it now sits
            directly under it and takes no column of its own -- selecting Schwab
            no longer moves anything.

            The day count then gets its own row rather than trailing the dates,
            which is what left three columns of dead space on that line. */}
        {/* Not .cfg-col: that caps at 62rem, which on a wide screen ended the
            row at about 60% of the card and read as unfinished rather than as
            a deliberate measure. This has its own cap, wide enough to look
            intentional and still narrow enough that a select holding the words
            "Synthetic Data" is not six hundred pixels of empty box.

            Uneven columns because the fields are uneven: Symbol carries a
            ticker, a name and an exchange, the other two carry one phrase. */}
        <div className="instr-row grid grid-cols-1 sm:grid-cols-[1.25fr_1fr_1fr] gap-3 items-start">
          <div className="space-y-1.5" title={lockTitle("symbol")}>
            <Label className="cfg-h">Symbol</Label>
            {/* Same dialog the Backtest form uses. Twenty-one instruments over
                five asset classes is a list you search, not one you scroll --
                and scrolling was the whole of what the dropdown offered. */}
            <button
              type="button"
              disabled={ready}
              onClick={() => setPickerOpen(true)}
              className="instr-trigger"
              aria-haspopup="dialog"
              title={lockTitle("symbol") ?? "Choose the instrument to run against"}
            >
              {currentSymbol
                ? <SymbolOption s={currentSymbol} />
                : <span className="text-muted-foreground">{symbol || "Choose an instrument…"}</span>}
              <ChevronsUpDown size={15} strokeWidth={2} className="ml-2 shrink-0 text-muted-foreground/75" />
            </button>
            <InstrumentPicker
              open={pickerOpen}
              onOpenChange={setPickerOpen}
              symbols={symbols ?? []}
              value={symbol}
              onSelect={setSymbol}
              sourceLabel={sourceLabel}
            />
          </div>
          <div className="space-y-1" title={lockTitle("data")}>
            <Label className="cfg-h">Data Source</Label>
            <Select value={dataSource} onValueChange={setDataSource} disabled={ready}>
              <SelectTrigger className="w-full h-auto py-2" aria-label="Data source"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(dataSources ?? [{ id: "synthetic", label: "Synthetic Data", available: true }]).map((d) => (
                  <SelectItem key={d.id} value={d.id} disabled={!d.available}>
                    <span className="flex items-center gap-2.5">
                      <SourceMark id={d.id} />
                      <span>{d.label}</span>
                      {!d.available && (
                        <span className="text-muted-foreground text-xs">(unavailable)</span>
                      )}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Under the select it describes, not beside it.
                Authorising with Schwab used to live only on the Backtest page, so
                selecting Schwab here offered no way to connect -- the option was
                enabled but unusable from replay, which is the page in daily
                use. */}
            {dataSource === "schwab" && <SchwabAuthWidget />}
          </div>
          <div className="space-y-1" title={lockTitle("strategy")}>
            <Label className="cfg-h">Strategy</Label>
            <Select
              value={strategyId} disabled={ready}
              onValueChange={(v) => {
                setStrategyId(v)
                const s = strategies?.find((x) => x.id === v)
                if (s) setParams(Object.fromEntries(s.params.map((p) => [p.name, p.default])))
              }}
            >
              <SelectTrigger className="w-full h-auto py-2" aria-label="Strategy"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(strategies ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="flex items-center gap-2.5">
                      <StrategyMark id={s.id} />
                      <span>{s.label}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        </StepSection>

        <StepSection n={2} title="Period & timeframe" done={step2Done} delay={0.08}
                     Icon={CalendarRange}>
        {/* One row, three groups: the range, the count derived from it, and the
            summary those two produce. They used to be three separate rows with
            the dates held to a narrow column, which left most of the card empty
            and made the day count read as unrelated to the dates above it.

            The range is one bordered group rather than two loose fields. FROM
            and TO are a single decision -- you are picking a span, not two
            independent dates -- and an arrow between them says so more directly
            than adjacency does. The weekday under each is there because a
            trading range is chosen in weekdays: "Thursday to Monday" is the
            fact that decides whether a range covers three sessions or five. */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_auto_19rem] gap-3 items-stretch">

          <div className="range-group">
            <span className="range-cap">Date range</span>
            <div className="range-body">
              <div className="range-leg">
                <span className="range-leg-label">From</span>
                <DateField label="Start date" value={startDate}
                           onChange={pickStartDate} disabled={ready} />
                <span className="range-leg-day">{weekdayOf(startDate)}</span>
              </div>

              {/* Keyed on the pair, so React remounts it when either date moves
                  and the entrance replays -- the connector acknowledging the
                  change rather than sitting inert through it. */}
              <span key={`${startDate}->${endDate}`} className="range-arrow" aria-hidden>
                <ArrowRight size={15} strokeWidth={2.4} />
              </span>

              <div className="range-leg">
                <span className="range-leg-label">To</span>
                <DateField label="End date" value={endDate}
                           onChange={pickEndDate} disabled={ready} />
                <span className="range-leg-day">{weekdayOf(endDate)}</span>
              </div>
            </div>
          </div>

          {/* Beside the range now, not under it. It writes the End date rather
              than holding its own count, so the number shown and the range
              actually requested cannot drift apart. */}
          <div className="range-group range-days">
            <span className="range-cap">Number of days</span>
            <DayCountStepper
              startDate={startDate}
              endDate={endDate}
              onStep={(delta) => {
                datesChosen.current = true
                // Functional update: prev is the latest committed end, so
                // several clicks in one tick each advance a day.
                setEndDate((prev) => steppedEndDate(startDate, prev, delta))
              }}
              disabled={ready}
              disabledReason={lockTitle("data")}
              hideLabel
            />
          </div>

          <SummaryPanel rows={makeSummaryRows({
            days: dayCount,
            sessions: tradingDays,
            timeframe: timeframes.length
              ? [...timeframes].sort((a, b) => TF_MINUTES[a] - TF_MINUTES[b])[0]
              : "—",
            duration: sessionLabel,
          })} />
        </div>

        {/* Coverage, stated before Load rather than after a failed one. The
            equity samples run 2025-01-02..2025-01-10 and gold 2025-06-22..26,
            none of which overlap the default "last five days" -- so without
            this the honest answer "that symbol has no data in your range" only
            arrived as an error after clicking. */}
        {ready && fetchedFrom && (
          /* An overnight session begins the previous calendar day, so the fetch
             reaches back one day to make its first session whole. Without this
             note the extra evening of bars at the front of the replay looks
             like the wrong date range was loaded. */
          <p className="text-xs text-muted-foreground mt-2">
            Session starts at <span className="font-mono">{toZone(sessionStart, tzOffset)} {TZ_LABEL}</span>, which is the
            previous evening — loaded from <span className="text-foreground/70">{fetchedFrom}</span> so
            the first session is complete and its VWAP anchors at the session open.
          </p>
        )}

        {!ready && coverage.length > 0 && (
          <p className="text-xs text-muted-foreground mt-2">
            <span className="text-foreground/70">{symbol}</span> data available:{" "}
            {coverage.map((w) => `${w.start} → ${w.end}`).join("  ·  ")}
            {!inCoverage(startDate, endDate) && (
              <span className="text-destructive"> — the selected range has no data</span>
            )}
          </p>
        )}

        <div className="mt-2.5 space-y-1.5">
          <div className="flex items-center gap-1.5">
          <Label className="cfg-h">
            Timeframes
            <span className="cfg-h-note">
              {timeframes.length} selected
              {timeframes.length > 1 && (
                <>{" · base "}{[...timeframes].sort((a, b) => TF_MINUTES[a] - TF_MINUTES[b])[0]}{" drives the shared clock"}</>
              )}
            </span>
          </Label>
          <InfoDot label="Timeframes" align="left">
            Every ticked timeframe gets its own pane, its own broker and its own
            P&amp;L, so the figures are per-pane and are not summed. The finest one
            drives the shared clock — one tick per bar of it — and the others
            update as their own bars close. Bars are fetched at the finest
            timeframe selected, so any whole multiple of it is added instantly
            and backfilled; anything else has to refetch.
          </InfoDot>
          </div>
          {/* A grid, not a wrap: thirteen pills of differing text width reflowed
              into ragged rows that moved every time a label changed. Fixed
              columns keep each timeframe in the same place every render, which
              is what makes them findable by muscle memory. */}
          <div className="tf-row grid gap-1.5">
            {ALL_TIMEFRAMES.map((tf) => {
              const on = timeframes.includes(tf)
              // Selectable at any point in the session; only the reason differs.
              const live = ready && activeTimeframes.includes(tf)
              const needsRefetch = ready && !!dataTimeframe && !isBuildableFrom(tf, dataTimeframe)
              return (
                <button
                  key={tf} type="button"
                  aria-pressed={on}
                  className={`tf-pill${on ? " tf-pill-on" : ""}`}
                  title={
                    !ready ? undefined
                      : needsRefetch ? `${tf} cannot be built from the loaded ${dataTimeframe} bars — selecting it refetches from the start`
                      : on ? `Hide ${tf}. Its pane keeps running, so re-adding is instant.`
                      : live ? `Show ${tf} again — already up to date`
                      : `Add ${tf} — backfilled to the current bar`
                  }
                  onClick={() => handleTimeframeToggle(tf)}
                >
                  <TfGlyph />
                  {tf}
                  {on && <Check size={12} strokeWidth={3.2} className="ml-0.5" />}
                  {needsRefetch && <span className="ml-0.5 opacity-60">↻</span>}
                </button>
              )
            })}
          </div>
          {ready && (
            <p className="text-xs text-muted-foreground">
              Change these any time — during playback or paused.
              {dataTimeframe && (
                <> Data is loaded at <span className="font-mono">{dataTimeframe}</span>, so any whole
                multiple of it is added instantly and backfilled; anything else (↻) has to refetch.</>
              )}
            </p>
          )}
          {tfNotice && (
            <p className="text-xs text-primary" role="status">{tfNotice}</p>
          )}
        </div>

        <div className="mt-1 space-y-1.5">
          <div className="flex items-center gap-1.5">
          <Label className="text-xs">
            Session Hours ({TZ_LABEL})
          </Label>
          <InfoDot label={`Session hours (${TZ_LABEL})`} align="left">
            The window each pane is cut to, and the anchor each pane&apos;s VWAP
            resets at. The data itself is always Eastern; the clock buttons only
            relabel it. Getting this wrong is what makes a VWAP disagree with
            another platform while both are arithmetically correct.
          </InfoDot>
          </div>
          {/* PRESETS.
              These two fields decide where VWAP starts accumulating, so an
              arbitrary value here puts every VWAP and band off against any other
              platform -- and it reads as a calculation bug, because the numbers
              really are different. A 04:00 start cost a week of hunting: it was
              reproducing 7812.33 exactly and correctly for the session it had
              been given, while the reference platform anchored at the Globex
              open and showed 7809.89.

              Typing the right pair from memory is the step that failed, so the
              two that matter are one click, and the one that matches a broker
              platform's DAY says so. */}
          {/* Two cards rather than two buttons: the label carries a name AND a
              window, and a single-line button forced those into one string that
              was read as one thing. Split, the window is scannable -- which
              matters, because picking the wrong window is exactly the mistake
              this control exists to prevent. */}
          {/* items-stretch, not items-start: the custom-session panel is twice
              the height of a preset card, and letting the presets keep their
              natural height left a band of empty card under them. They now fill
              the row, which is also what makes the three read as one group of
              alternatives rather than two small things beside a big one. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 items-stretch">
            {SESSION_PRESETS.map((p) => {
              const on = !session24h && sessionStart === p.from && sessionEnd === p.to
              const name = p.label.split(" ")[0]
              // The window in the chosen zone, as the Backtest page shows it.
              const clock12 = (hhmm: string) => {
                const [h, m] = hhmm.split(":").map(Number)
                return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`
              }
              const rest = [`${clock12(toZone(p.from, tzOffset))} – ${clock12(toZone(p.to, tzOffset))}${p.from > p.to ? " (next day)" : ""}`]
              return (
                // A WRAPPER, because the "i" is a button and the card is a
                // button, and a button inside a button is invalid HTML that
                // browsers resolve by dropping one of them. The card keeps its
                // whole area clickable; the "i" sits over it.
                <div key={p.label} className="relative h-full">
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`session preset ${p.label}`}
                  disabled={ready}
                  className={`preset-card relative${on ? " preset-card-on" : ""}`}
                  onClick={() => { setSession24h(false); setSessionStart(p.from); setSessionEnd(p.to) }}
                >
                  {/* ONE element shared by both cards. Framer measures it in its
                      old and new positions and tweens between them, so the
                      selection appears to slide across rather than blink off
                      here and on over there -- which is what makes the two read
                      as one control with two settings. */}
                  {on && !reducedMotion && (
                    <motion.span
                      layoutId="preset-pick"
                      aria-hidden
                      className="absolute inset-0 rounded-[11px] ring-1 ring-emerald-400/55
                                 bg-emerald-500/[0.09] pointer-events-none"
                      transition={SPRING}
                    />
                  )}
                  <span aria-hidden className="preset-icon">
                    {name === "Globex"
                      ? <Globe size={20} strokeWidth={1.9} />
                      : <Landmark size={20} strokeWidth={1.9} />}
                  </span>
                  <span className="preset-text relative">
                    <span className="preset-name">{name}</span>
                    <span className="preset-range">{rest.join(" ")}</span>
                    {/* The reason to pick this window used to be three lines of
                        body text here. It is behind the "i" now: worth reading
                        once while deciding, and after that a paragraph standing
                        between you and the control. */}
                  </span>
                  <span aria-hidden className={`preset-radio${on ? " preset-radio-on" : ""}`}>
                    {on && <Check size={12} strokeWidth={3.4} />}
                  </span>
                </button>
                <span className="absolute top-[13px] right-[46px]">
                  <InfoDot label={`${name} session`}>{p.why}</InfoDot>
                </span>
                </div>
              )
            })}
          {/* The switch and the fields it governs, in one box. Off means the
              session is the whole 24 hours and these two are not consulted at
              all -- which is why they dim rather than vanish: the window you
              had is still there when you switch back on. */}
          <div className="custom-session cfg-col" data-on={session24h ? "false" : "true"}>
            <div className="custom-session-head">
              <Clock size={14} strokeWidth={2.2} className="text-teal-800 dark:text-teal-300" />
              <span className="custom-session-title">Custom session</span>
              <InfoDot label="Custom session" className="ml-1.5">
                The window every pane is cut to. Bars outside From–To are dropped
                before anything is computed, and each pane&apos;s VWAP restarts at
                the From time. Session length below is To minus From, counting
                past midnight when To is the earlier of the two — which is how a
                Globex-style window spanning two dates is measured.
              </InfoDot>
              <button
                type="button"
                role="switch"
                aria-checked={!session24h}
                aria-label="Use a custom session window"
                disabled={ready}
                title={lockTitle("data") ?? (session24h
                  ? "Off — every bar is kept, all 24 hours"
                  : "On — only bars inside the window below are kept")}
                onClick={() => setSession24h((v) => !v)}
                className="ml-auto session-switch"
              >
                <span className="session-switch-knob" />
              </button>
            </div>

            <div className="custom-session-row">
              <span className="custom-session-label">From</span>
              <TimeField value={toZone(sessionStart, tzOffset)} onChange={(v) => setSessionStart(fromZone(v, tzOffset))}
                         label="Session start" segmented className="cs-time"
                         title={lockTitle("data")}
                         disabled={ready || session24h} />
            </div>
            <div className="custom-session-row">
              <span className="custom-session-label">To</span>
              <TimeField value={toZone(sessionEnd, tzOffset)} onChange={(v) => setSessionEnd(fromZone(v, tzOffset))}
                         label="Session end" segmented className="cs-time"
                         title={lockTitle("data")}
                         disabled={ready || session24h} />
            </div>

            {/* The real length, computed from the two fields above -- not a
                fixed cap. RTH is 6h 30m and Globex is 23h, so any hardcoded
                limit here would be wrong for one of them. */}
            {/* Only the OFF state earns a line here. The window's length is
                already TOTAL DURATION in the summary card two rows up, and
                printing it twice cost this panel the height that made all
                three session cards stretch to match it. */}
            {session24h && (
              <div className="custom-session-foot">
                <Info size={12} strokeWidth={2.2} />
                <span>Off — every bar kept, all 24 hours</span>
              </div>
            )}
          </div>
          </div>
        </div>

        </StepSection>

        <StepSection n={3} title="Parameters & capital" done={step3Done} delay={0.12}
                     Icon={BarChart3}>
        {currentStrategy && currentStrategy.params.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-2.5">
            {currentStrategy.params.map((p) => (
              <ParamCard
                key={p.name}
                name={p.name}
                label={p.label}
                value={params[p.name] ?? p.default}
                min={p.min} max={p.max} step={p.step}
                disabled={ready}
                title={lockTitle("strategy")}
                Icon={PARAM_ICON[p.name] ?? Ruler}
                onChange={(v) => setParams((prev) => ({ ...prev, [p.name]: v }))}
                info={PARAM_INFO[p.name]
                  ? <InfoDot label={p.label}>{PARAM_INFO[p.name]}</InfoDot>
                  : undefined}
              />
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-x-5 gap-y-2">
          <IconField label="Initial capital ($)" Icon={DollarSign} info={<InfoDot label="Initial capital ($)">{FIELD_INFO["Initial capital ($)"]}</InfoDot>}>
            <Input type="number" step={10000} aria-label="Initial capital in dollars" value={initialCapital} title={lockTitle("money")} disabled={ready}
                   onChange={(e) => setInitialCapital(Number(e.target.value))} />
          </IconField>
          <IconField label="Contracts / trade" Icon={Boxes} info={<InfoDot label="Contracts / trade">{FIELD_INFO["Contracts / trade"]}</InfoDot>}>
            <Input type="number" min={1} max={10} aria-label="Contracts per trade" value={contractsPerTrade} title={lockTitle("money")} disabled={ready}
                   onChange={(e) => setContractsPerTrade(Number(e.target.value))} />
          </IconField>
          <IconField label="Commission / contract ($)" Icon={Link2} info={<InfoDot label="Commission / contract ($)">{FIELD_INFO["Commission / contract ($)"]}</InfoDot>}>
            <Input type="number" step={0.5} aria-label="Commission per contract in dollars" value={commission} title={lockTitle("money")} disabled={ready}
                   onChange={(e) => setCommission(Number(e.target.value))} />
          </IconField>
          <IconField label="Speed" Icon={GaugeIcon} info={<InfoDot label="Speed">{FIELD_INFO["Speed"]}</InfoDot>}>
            <Select value={String(speed)} onValueChange={(v) => changeSpeed(Number(v))}>
              <SelectTrigger className="w-full" aria-label="Speed"><SelectValue /></SelectTrigger>
              <SelectContent>{SPEED_OPTIONS.map((o) => <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>)}</SelectContent>
            </Select>
          </IconField>
        </div>

        </StepSection>
      </div>

      {/* order-first once a session is loaded, so the controls you are now
          using -- Play, Pause, Follow live -- are the first thing on the page
          rather than sitting under a form that is locked. Nothing moves while
          the form is still editable: there the transport belongs after the
          fields it acts on. */}
      <Card className={`p-2.5 border border-[color:var(--hairline-soft)] w-full space-y-2${ready ? " order-first" : ""}`}>
        <div className="flex flex-wrap gap-2 items-center">
          {/* Left of the transport, because it undoes the FORM rather than the
              run. Disabled while a session is loaded: the fields are locked
              then, and a reset that silently disagreed with the bars on screen
              is worse than no reset at all. */}
          <Button
            variant="secondary" onClick={resetAllFields} disabled={ready}
            title={ready
              ? "Fields are fixed while a session is loaded — press ✎ Change Setup first"
              : "Put every setup field back to its default"}
            className="mr-1"
          >
            <RotateCcw size={15} strokeWidth={2} /> Reset all
          </Button>
          <Button onClick={() => handleLoad()} disabled={status === "loading"} variant={ready ? "secondary" : "default"}>
            {/* The label swaps between three states on one button. Crossfading
                them keeps it reading as the SAME control changing, where an
                instant swap reads as the button being replaced -- and a
                replaced button is one you check before pressing again. */}
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={status === "loading" ? "loading" : ready ? "reload" : "load"}
                className="flex items-center gap-2"
                initial={reducedMotion ? false : { opacity: 0, y: 4, filter: "blur(3px)" }}
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                exit={reducedMotion ? undefined : { opacity: 0, y: -3, filter: "blur(3px)" }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                {status === "loading"
                  ? <><Loader size={16} tone="current" label="Loading data" />Loading…</>
                  : ready ? "↻ Reload data" : "⬇ Load Data"}
              </motion.span>
            </AnimatePresence>
          </Button>
          <Button onClick={play} disabled={!ready || status === "playing" || done}>▶ Play</Button>
          <Button onClick={pause} disabled={!ready || status !== "playing"} variant="secondary">⏸ Pause</Button>
          <Button onClick={reset} disabled={!ready} variant="secondary"
                  title="Replay this same session from the first tick. Setup stays as loaded.">
            ↺ Reset
          </Button>
          {ready && (
            <label
              className="flex items-center gap-2 rounded border border-border px-2 py-1.5 text-sm cursor-pointer select-none"
              title={
                "Check every minute for bars that have printed since this session "
                + "loaded, and play them automatically. A session only ever holds a "
                + "snapshot of history, so without this the tape stops at the last "
                + "bar that existed when you pressed Load Data."
              }
            >
              <input
                type="checkbox"
                className="accent-primary"
                checked={follow.enabled}
                onChange={(e) => toggleFollow(e.target.checked)}
              />
              ⟳ Follow live
            </label>
          )}
          {ready && (
            /* Styled apart from Pause/Reset on purpose. It sat fifth in this row
               with the identical secondary background, so it read as one more
               transport control rather than the way out of a locked form. */
            <Button
              onClick={changeSetup}
              variant="secondary"
              // var(--accent) rather than text-primary: the primary violet on this
              // button's grey measures 4.11 against the required 4.5. This is
              // the lighter half of the same gradient the default button uses,
              // so it still reads as the accent -- at 5.7.
              className={`border border-primary/50 text-[var(--accent)] hover:bg-primary/10 ${lockPrompt ? "ring-2 ring-primary animate-pulse" : ""}`}
              title="Release the session and unlock the setup fields so symbol, strategy, dates and capital can be changed."
            >
              ✎ Change Setup
            </Button>
          )}
          {/* Last look before Load Data locks these for the session.
              WHILE IDLE it rides the right end of the transport row, because
              the row has space there and a line of its own would be height the
              setup form cannot spare. ONCE LOADED it becomes a full-width bar
              directly under the transport, which is where a terminal states
              what is running -- and by then the row beside it is carrying
              Follow live, Change Setup and the strategy's status instead. */}
          <div className={ready ? "w-full order-last" : "ml-auto"}><SummaryChips
            source={sourceLabel}
            sourceLive={sourceIsLive}
            strategy={strategyName || (strategies?.find((x) => x.id === strategyId)?.label ?? strategyId)}
            dataType={`Candles${showVwap ? " + VWAP" : ""}${showVp ? " + Volume Profile" : ""}`}
            mode="Market Grid"
          /></div>
          {ready && (
            /* The tick count and the timestamp moved into TickProgress below;
               they were being stated twice, once here and once by the bar. What
               is left is what the bar cannot say: which strategy is running,
               and its transport state. */
            <span className="text-sm text-muted-foreground ml-2 flex items-center gap-2">
              <span className="text-foreground/80">{strategyName}</span>
              <span className="text-xs px-2 py-0.5 rounded-full border border-[color:var(--hairline-mid)] bg-[color:var(--raise-1)]">
                {done ? "✓ Complete"
                  : status === "playing" ? "▶ Playing"
                    : status === "paused" ? "⏸ Paused" : "Ready"}
              </span>
            </span>
          )}
        </div>

        {ready && follow.enabled && (
          /* Directly under the checkbox it belongs to. It first went in the
             timeframes block, which put the answer half a screen away from the
             control that asked the question.

             Always rendered while following, never only on failure: a feature
             whose entire value is "the number on screen is current" has to keep
             saying so, because an outage that displays nothing looks exactly
             like a quiet market. */
          <div className="mt-2 space-y-0.5">
            <p
              className={`text-xs ${follow.lastReason ? "text-amber-500" : "text-muted-foreground"}`}
              role="status"
              aria-live="polite"
            >
              {followLabel(follow)}
            </p>
            {/* The gap, stated. It was invisible and got read as a fault: a tape
                on 13:00 beside a broker platform on 13:02 looks broken, while
                "1 min behind, current bar still forming" obviously is not.
                Measured against the market clock, not the viewer's. */}
            {(() => {
              const nowET = nowEasternLabel()
              // Only meaningful for a session that can still receive bars. A
              // historical one is not lagging, it is just historical.
              const live = canReceiveNewBars(endDate, nowET, dataSource)
              const note = lagNote(
                minutesBehind(follow.dataTime, nowET),
                TF_MINUTES[baseTimeframe] ?? 1,
                live,
              )
              return note ? (
                <p className="text-[11px] text-muted-foreground">{note}</p>
              ) : null
            })()}
          </div>
        )}
        {/* Always shown once a session is loaded: hidden at 0 ticks, the dial
            simply vanished when the session window had no candles yet (RTH
            before its open, 2026-11-20) and read as removed. */}
        {ready && (
          <div className="mt-3">
            <TickProgress
              processed={ticksProcessed}
              total={totalTicks}
              playing={status === "playing"}
              detail={totalTicks === 0
                ? `no candles in this session window yet (${session24h ? "24 hours" : `${toZone(sessionStart, tzOffset)}–${toZone(sessionEnd, tzOffset)} ${TZ_LABEL}`})`
                : marketTime ? barCloseLabel(marketTime, TF_MINUTES[baseTimeframe] ?? 1) : undefined}
            />
          </div>
        )}
        {lockPrompt && ready && (
          /* Answers the click where the click happened, instead of leaving the
             user to discover a button. */
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-primary/45 bg-primary/[0.07] px-3 py-2.5">
            <span className="text-sm flex-1 min-w-[18rem]">
              <span className="font-medium">That field is fixed for this session.</span>{" "}
              <span className="text-muted-foreground">
                Symbol, data source, dates, session hours, strategy and the capital settings decide
                which bars are loaded and how every fill is priced, so they cannot change underneath
                a session that is already running.
              </span>
            </span>
            <Button size="sm" onClick={changeSetup}>✎ Change Setup now</Button>
            <Button size="sm" variant="secondary" onClick={() => setLockPrompt(false)}>Keep playing</Button>
          </div>
        )}
        {error && <p className="text-xs text-destructive mt-2">{error}</p>}
      </Card>

      {/* Nothing to show yet, and fetching a wide date range at a fine
          resolution is not instant -- so the ring holds the space the tables
          are about to occupy rather than leaving the page apparently empty. */}
      {status === "loading" && (
        <Card className="border border-[color:var(--hairline-soft)]">
          <LoadingBlock
            label="Loading market data…"
            hint={`${symbol} · ${timeframes.join(" · ")} · ${startDate} to ${endDate}`}
          />
        </Card>
      )}

      {ready && (
        <>
          {/* Which pane the summary cards and trade table follow. Each timeframe
              runs its own strategy and broker server-side, so these figures are
              per-pane and cannot meaningfully be summed. The chart panes used to
              double as this selector; with the tables there was no way to change
              focus, so it is an explicit control. Purely a view switch -- it
              re-reads state already in the browser, so playback is untouched. */}
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Summary for</Label>
            <Select value={focusedTimeframe} onValueChange={setFocus}>
              <SelectTrigger className="w-40" aria-label="Summary timeframe">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {shownTimeframes.map((tf) => (
                  <SelectItem key={tf} value={tf}>
                    {tf}{tf === baseTimeframe ? " · clock base" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">
              each timeframe keeps its own broker and P&amp;L
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <StatTile
              Icon={Wallet}
              label="Portfolio (ROI)"
              value={`$${portfolioValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
              delta={`${roiPct >= 0 ? "+" : ""}${roiPct.toFixed(2)}%`}
              deltaTone={roiPct >= 0 ? "good" : "bad"}
              tone={portfolioValue >= initialCapital ? "good" : "bad"}
              spark={equitySeries}
            />
            <StatTile
              Icon={Coins}
              label="Total P&L"
              value={`${totalPnl >= 0 ? "+" : ""}$${totalPnl.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
              delta={initialCapital > 0
                ? `${totalPnl >= 0 ? "+" : ""}${((totalPnl / initialCapital) * 100).toFixed(2)}%`
                : undefined}
              deltaTone={totalPnl >= 0 ? "good" : "bad"}
              tone={totalPnl >= 0 ? "good" : "bad"}
              spark={cumPnl}
            />
            <StatTile Icon={ClipboardList} label="Trades" value={String(completedTrades.length)} bars={pnls} />
            <StatTile
              Icon={Target}
              label="Win Rate"
              value={`${winRate.toFixed(completedTrades.length ? 1 : 0)}%`}
              tone={winRate >= 50 ? "good" : "bad"}
              donut={winRate}
            />
            <StatTile
              Icon={ArrowUpRight}
              label="Avg Win"
              value={`$${avgWin.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
              tone="good"
              spark={winSeries}
            />
            <StatTile
              Icon={ArrowDownRight}
              label="Avg Loss"
              value={`$${avgLoss.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
              tone="bad"
              spark={lossSeries}
            />
            <StatTile
              Icon={Layers}
              label="Position"
              value={position === 0 ? "FLAT" : position > 0 ? `LONG +${position}` : `SHORT ${position}`}
              tone={position === 0 ? "neutral" : position > 0 ? "good" : "bad"}
            />
          </div>

          {lastSignal && (() => {
            // The colour is the SIGNAL's, not a house style: a sell is red, a
            // buy is green, and a close is amber, because that is what each one
            // means everywhere else on the page. The glyph is there so the
            // distinction survives for a reader who cannot see the tint.
            const tone = lastSignal.type === "SELL" ? CRITICAL
              : lastSignal.type === "BUY" ? GOOD : "#e3b341"
            return (
              <div role="status"
                   className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px]"
                   style={{
                     borderColor: `color-mix(in srgb, ${tone} 38%, transparent)`,
                     background: `color-mix(in srgb, ${tone} 11%, transparent)`,
                   }}>
                <span aria-hidden className="grid place-items-center h-[22px] w-[22px] shrink-0 rounded-full"
                      style={{ background: `color-mix(in srgb, ${tone} 20%, transparent)`, color: tone }}>
                  <TriangleAlert size={13} strokeWidth={2.4} />
                </span>
                <b style={{ color: tone }} className="tracking-wide">{lastSignal.type}</b>
                <span className="text-muted-foreground min-w-0">{lastSignal.reason}</span>
              </div>
            )
          })()}

          {/* Indicator settings. The same knobs as the Backtest page's gear
              dialogs, minus colour/width -- a table has no line to style, so
              offering those would be dead controls. Every value here re-derives
              the columns client-side, so changes apply to the already-streamed
              bars with no reload. */}
          <Card className="p-3 border border-[color:var(--hairline-soft)]">
            <div className="flex items-center justify-between">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={showVwap} aria-label="Show VWAP"
                         onChange={(e) => setShowVwap(e.target.checked)} />
                  <span>VWAP</span>
                </label>
                <InfoDot label="VWAP and its bands" align="left">
                  Volume-weighted average price, anchored to the session above
                  and restarting when that session does. Each &plusmn;&sigma; level is
                  that VWAP plus and minus a multiple of the same standard
                  deviation, so the pair is symmetric about it. Which levels are
                  shown is set in VWAP &amp; Volume Profile settings, and changing
                  them re-derives the columns from bars already streamed — no
                  reload.
                </InfoDot>
                <span className="text-xs text-muted-foreground font-mono">
                  {devLevels.length === 0
                    ? "bands off"
                    : devLevels.map((d) => `±${d.toFixed(1)}σ`).join("  ")}
                </span>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={showVp} aria-label="Show Volume Profile"
                         onChange={(e) => setShowVp(e.target.checked)} />
                  <span>Volume Profile</span>
                </label>
                <InfoDot label="Volume Profile" align="left">
                  Volume by price across the bars each pane has accumulated,
                  computed in the browser rather than fetched. <b>Rows</b> is how
                  many price buckets that range is divided into. <b>VA</b> is the
                  share of total volume the value area covers, which is what sets
                  the VAHigh and VALow columns. <b>POC</b> is the single busiest
                  bucket. <b>POC Match</b> colours timeframes whose POC has the
                  same whole number alike, and different numbers differently. <b>POC vs Avg</b> compares each POC with
                  the average POC of the selected timeframes &mdash; green
                  above it, red below it; the average is in the header.
                </InfoDot>
                <span className="text-xs text-muted-foreground font-mono">
                  {vpBins} rows · VA {vpValueArea}%
                </span>
              </div>
              {/* Named for its contents. The Backtest chart puts a gear beside
                  each indicator; this page has one panel holding both, so a
                  button labelled just "Settings" gave someone hunting for a
                  Volume Profile gear nothing to recognise. */}
              <Button type="button" size="sm" variant="secondary"
                      aria-label="Volume Profile settings"
                      title="Deviation bands for VWAP, and rows / value area for Volume Profile"
                      onClick={() => setSettingsOpen((v) => !v)}>
                ⚙ VWAP &amp; Volume Profile settings
              </Button>
            </div>

            {settingsOpen && (
              <SettingsWindow title="Market Grid settings" groups={gridSettingGroups} selected={gridExpanded}
                              onSelect={setGridExpanded} onClose={() => setSettingsOpen(false)} descriptions={STUDY_DESCRIPTIONS} />
            )}
          </Card>

          {/* DISPLAY -- Live Replay is a table, always. Charts were removed
              from this feature entirely: several candlestick panes split
              attention, and a single pane offered nothing the table does not.
              There is no chart fallback for one timeframe any more.

              Indicator columns come from two places, both reusing what the
              Backtest page already uses rather than a second implementation:
              VWAP/bands arrive in the frame at 2 sigma and are re-scaled here
              by the deviation settings, and Volume Profile is computed in the
              browser from each pane's accumulated bars. Both therefore react
              to the settings panel instantly. */}
          <Card ref={livePanelRef}
                className="p-0 border border-[color:var(--hairline-soft)] overflow-hidden
                           fullscreen:rounded-none">
              <SectionHeader
                title="Live state — all timeframes"
                live={status === "playing"}
                collapsed={!liveOpen}
                onToggle={() => setLiveOpen((v) => !v)}
                tools={
                  <>
                    {/* The same panel the button below the tiles opens. It is
                        here as well because the columns it governs -- the VWAP
                        band pairs, POC, VAH, VAL -- are in THIS table, and in
                        full screen that button is not on the page at all. */}
                    <PanelToolButton label="VWAP and Volume Profile settings"
                                     pressed={settingsOpen}
                                     onClick={() => setSettingsOpen((v) => !v)}>
                      <Settings2 size={12} strokeWidth={2.2} />
                    </PanelToolButton>
                    <PanelToolButton label="Live state columns" pressed={colsOpen === "live"}
                                     onClick={() => setColsOpen((o) => o === "live" ? null : "live")}>
                      <Columns3 size={12} strokeWidth={2.2} />
                    </PanelToolButton>
                    <FullscreenButton isFull={liveFs.isFull} onToggle={liveFs.toggle}
                                      what="live state" />
                  </>
                }
                meta={marketTime ? (
                  <span className="font-mono">
                  {/* market_time is the base bar-s OPEN; the clock the panes
                      were emitted against is one base bar later, which is also
                      what the Bar close column now shows. Same convention in
                      both places so they cannot read a minute apart. */}
                    market {closeInTz(marketTime, TF_MINUTES[baseTimeframe] ?? 1)} {TZ_LABEL}
                  </span>
                ) : undefined}
                right={
                  /* Set this to the clock of the platform you compare against.
                     Matching a label like "12:45" across two screens on
                     different clocks compares bars an hour apart, and the
                     numbers really do differ -- which is indistinguishable
                     from an OHLC bug.

                     It governs the time columns of all three tables below, so
                     it sits on the first of them rather than inside the tape
                     it used to be buried in. */
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground font-medium whitespace-nowrap">
                      Times in
                    </span>
                    <div className="flex gap-1">
                      {TZ_CHOICES.map((z) => (
                        <button
                          key={z.short} type="button"
                          aria-pressed={tzOffset === z.offset}
                          aria-label={`times in ${z.short}`}
                          title={z.label}
                          className={`tz-pill${tzOffset === z.offset ? " tz-pill-on" : ""}`}
                          onClick={() => setTzOffset(z.offset)}
                        >
                          {z.short}
                        </button>
                      ))}
                    </div>
                  </div>
                }
              />
              <div className="px-4 py-2 text-sm border-b border-[color:var(--hairline-soft)] empty:hidden">
                {/* THE DATA IS A SNAPSHOT, AND NOTHING USED TO SAY SO.
                    Bars are fetched once, at Load Data. On a live date the feed
                    keeps producing bars afterwards, and playback can only replay
                    what was downloaded -- so a finished replay sits at whatever
                    the newest bar was AT FETCH TIME, looking complete. Compared
                    against a broker screen that has moved on, that reads as
                    wrong values rather than old ones, and the only clue was a
                    timestamp nobody had reason to distrust.

                    A finished replay on today's date now says how far the
                    snapshot reaches and that Load Data is what extends it. */}
                {done && isToday && (
                  <span className="ml-2 text-xs rounded px-1.5 py-0.5"
                        style={{ background: "rgba(251,191,36,0.14)", color: "#fbbf24" }}>
                    snapshot ends {marketTime
                      ? closeInTz(marketTime, TF_MINUTES[baseTimeframe] ?? 1) + " " + TZ_LABEL
                      : "here"} &mdash; press Load Data to pull bars that have formed since
                  </span>
                )}
              </div>
              {/* WHICH TIMEFRAMES THIS TABLE SHOWS, chosen here.
                  Moved off the Consolidated tape's jump bar. The set was only
                  ever changeable from the selector at the top of the page or
                  from down inside the tape -- neither of which is where you
                  are looking when you are reading THIS table, which is the one
                  with a row per timeframe. The tape still answers for the same
                  set; it just no longer offers a second control over it.

                  Ticking one that is not loaded adds it and backfills it, the
                  same handler the page selector uses -- these are one
                  selection, not a filter layered on top of it. */}
              {colsOpen === "live" && liveOpen && columnsPanel(liveGroups, "Live state")}
              <div className="tape-bar" hidden={!liveOpen}>
                <div className="space-y-1">
                  <span className="tape-bar-lbl">
                    Timeframes &mdash; {shownTimeframes.length} shown
                  </span>
                  <TimeframePills
                    all={ALL_TIMEFRAMES}
                    selected={timeframes}
                    onToggle={handleTimeframeToggle}
                    ariaPrefix="live timeframe"
                    refetchReason={(tf) =>
                      ready && !!dataTimeframe && !isBuildableFrom(tf, dataTimeframe)
                        ? `${tf} cannot be built from the loaded ${dataTimeframe} bars — selecting it refetches`
                        : null}
                    describe={(tf, on) =>
                      on ? `${tf} has a row in this table` : `Add a ${tf} row to this table`}
                  />
                </div>
              </div>

              {/* BOUNDED, so the sticky header has something to stick to and
                  a long list of panes cannot push the tape off the screen.
                  In full screen the cap lifts -- the whole point of going full
                  screen is to see more rows at once.

                  overflow is set here rather than with a utility class. That
                  began as a fix for a container that reported `visible` with
                  `overflow-auto` in its class list; putting the class back
                  does NOT reproduce that against a production build, so the
                  original diagnosis was wrong. It stays inline because
                  maxHeight is already here and the two belong together. */}
              <div hidden={!liveOpen}
                   style={{ overflow: "auto", maxHeight: liveFs.isFull ? undefined : 420 }}>
                {hideColsStyle(liveGroups, "grid-live")}
                <table className="w-full text-sm grid-table table-sticky grid-live">
                  <thead className="grid-thead">
                    {groupRow(liveGroups)}
                    <tr>
                      <th className="text-left p-2 font-medium">TF</th>
                      <th className="text-left p-2 font-medium">Bar close ({TZ_LABEL})</th>
                      <th className="text-left p-2 font-medium">Opened ({TZ_LABEL})</th>
                      <th className="text-right p-2 font-medium">Open</th>
                      <th className="text-right p-2 font-medium">High</th>
                      <th className="text-right p-2 font-medium">Low</th>
                      <th className="text-right p-2 font-medium">Close</th>
                      <th className="text-right p-2 font-medium">Change</th>
                      <th className="text-right p-2 font-medium">Volume</th>
                      <th className="text-right p-2 font-medium">Vol Avg ({volLength})</th>
                      <th className="text-right p-2 font-medium">Buyers</th>
                      <th className="text-right p-2 font-medium">Sellers</th>
                      <th className="text-right p-2 font-medium">Bars</th>
                      <th className="text-left p-2 font-medium">Position</th>
                      <th className="text-right p-2 font-medium">P&amp;L</th>
                      {/* The deviation is spelled into the header because
                          "Upper" alone invites reading a band as the VWAP -- the
                          two sit adjacent and differ by whatever sigma happens
                          to be, so a 10-point gap looks like a disagreement
                          between platforms rather than two different rows. */}
                      {showVp && showVwap && <th className="text-left p-2 font-medium whitespace-nowrap" title="Where this timeframe's price is now among its own levels: at or above VA High buy / reversal, between VWAP and VA High breakout, around the POC no trade, at or below VA Low short / reversal">Price Zone</th>}
                      {showVp && <th className="text-right p-2 font-medium">VAHigh</th>}
                      {showVp && vsAvgHeader("VA High Average", vahCols.average,
                        "Each timeframe's VA High against the average VA High of the selected timeframes")}
                      {showVwap && <th className="text-right p-2 font-medium">VWAP</th>}
                      {showVwap && devLevels.flatMap((d) => [
                        <th key={`u${d}`} className="text-right p-2 font-medium">Upper +{d.toFixed(1)}&sigma;</th>,
                        <th key={`l${d}`} className="text-right p-2 font-medium">Lower -{d.toFixed(1)}&sigma;</th>,
                      ])}
                      {showVp && <th className="text-right p-2 font-medium">POC</th>}
                      {/* POC MATCH: the timeframes whose POC shares the same
                          digits before the decimal point, in one colour per
                          level. */}
                      {showVp && (
                        <th className="text-right p-2 font-medium whitespace-nowrap"
                            title="Timeframes whose POC has the same whole number share a colour">
                          POC Match
                        </th>
                      )}
                      {/* POC VS AVG: each POC against the average POC of the
                          selected timeframes. Green above, red below. The
                          average is printed in the header so the reference
                          the colours are measured from is never hidden. */}
                      {showVp && (
                        <th className="text-right p-2 font-medium whitespace-nowrap"
                            title="Each timeframe's POC against the average POC of the selected timeframes">
                          POC Average
                          {pocCols.average != null && (
                            <span className="ml-1 font-mono text-[10px] text-muted-foreground normal-case">
                              ({pocCols.average.toFixed(2)})
                            </span>
                          )}
                        </th>
                      )}
                      {showVp && <th className="text-right p-2 font-medium">VALow</th>}
                      {showVp && vsAvgHeader("VA Low Average", valCols.average,
                        "Each timeframe's VA Low against the average VA Low of the selected timeframes")}
                      <th className="text-left p-2 font-medium whitespace-nowrap" title="The timeframe's newest swing and its 10 Leg points">Swing</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap">Swing High</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap">Swing Low</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap">Swing Volume</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="Typical price (H+L+C)/3 × volume, added over the swing's candles, ÷ the swing's total volume">Volume Breakeven</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="(Swing High + Swing Low) ÷ 2">50% Equilibrium</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="Buyer volume of every candle in the swing, added up, and its share of the swing's volume">Buyer Control</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="The newest candle's buyers minus sellers (estimated from where it closed: Schwab gives no bid/ask volume). Blue / orange past ±60 %">Volume Delta</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="Volume Delta as a share of the candle's volume">Delta %</th>
                      <th className="text-right p-2 font-medium whitespace-nowrap"
                          title="Cumulative Volume Delta: the running total, restarting at 6 PM, midnight and 8 AM ET">CVD</th>
                      <th className="text-left p-2 font-medium whitespace-nowrap"
                          title="The newest divergence between two consecutive 10 Leg swing highs or lows and CVD, with its strength (|ΔCVD| ÷ VolumeAvg 20; under 1.5 not shown, over 3 strong)">CVD Divergence</th>
                      <th className="text-left p-2 font-medium whitespace-nowrap"
                          title="The newest candle's EMA 9 / 20 / 50: on /ES 1m to 1h its zone from |EMA 9 − EMA 20| (Compression, Neutral, Healthy trend, Overextended); elsewhere whether the three are a tight cluster">Zone</th>
                      <th className="text-left p-2 font-medium">Last signal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownTimeframes.map((tf) => {
                      const pane = panes[tf] ?? emptyPane(initialCapital)
                      const last = pane.bars[pane.bars.length - 1]
                      const delta = last ? last.c - last.o : 0
                      const pnl = pane.portfolioValue - initialCapital
                      // One pair of values per selected deviation level.
                      const bands = devLevels.flatMap((d) => [atDev(pane, d), atDev(pane, -d)])
                      // From the per-tick map: the POC columns already built it.
                      const vp = paneProfiles.get(tf) ?? null
                      const num = price
                      return (
                        <tr key={tf} className="border-t border-[color:var(--hairline-soft)]">
                          <td className="p-2 font-semibold">
                            {tf}
                            {tf === baseTimeframe && (
                              <span className="ml-1 text-[10px] text-muted-foreground">clock base</span>
                            )}
                          </td>
                          <td className="p-2 font-mono text-xs">
                            {/* Said in words: a long timeframe early in a session has no
                                finished candle yet, and a row of dashes read as lost data. */}
                            {last ? closeInTz(last.t, TF_MINUTES[tf])
                              : <span className="text-muted-foreground whitespace-nowrap">first {tf} candle not closed yet</span>}
                          </td>
                          <td className="p-2 font-mono text-xs text-muted-foreground">{last ? inTz(last.t) : "—"}</td>
                          <td className="p-2 text-right font-mono">{price(last?.o)}</td>
                          <td className="p-2 text-right font-mono">{price(last?.h)}</td>
                          <td className="p-2 text-right font-mono">{price(last?.l)}</td>
                          <td className="p-2 text-right font-mono font-semibold">{price(last?.c)}</td>
                          <td className="p-2 text-right font-mono"
                              style={{ color: delta === 0 ? NEUTRAL : delta > 0 ? GOOD : CRITICAL }}>
                            {last ? signed(delta) : "\u2014"}
                          </td>
                          <td className="p-2 text-right font-mono text-muted-foreground">
                            {last?.v != null ? last.v.toLocaleString() : "\u2014"}
                          </td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber(volumeAverageAtWithContext(pane.bars, pane.bars.length, volCtx[tf], volLength), 2)}</td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber((last ? buyerSellerSplit(last) : null)?.buyers)}</td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber((last ? buyerSellerSplit(last) : null)?.sellers)}</td>
                          <td className="p-2 text-right font-mono text-muted-foreground">
                            {pane.bars.length.toLocaleString()}
                          </td>
                          <td className="p-2 font-mono"
                              style={{ color: pane.position === 0 ? NEUTRAL : pane.position > 0 ? GOOD : CRITICAL }}>
                            {pane.position === 0 ? "FLAT" : pane.position > 0 ? `LONG +${pane.position}` : `SHORT ${pane.position}`}
                          </td>
                          <td className="p-2 text-right font-mono font-semibold"
                              style={{ color: pnl === 0 ? NEUTRAL : pnl > 0 ? GOOD : CRITICAL }}>
                            {pnl >= 0 ? "+" : ""}${Math.round(pnl).toLocaleString()}
                          </td>
                          {showVp && showVwap && (() => {
                            const z = priceZone(last?.c, { vah: vp?.vah, val: vp?.val, vwap: pane.vwap })
                            return <td className={`p-2 font-semibold whitespace-nowrap ${z?.cls ?? "text-muted-foreground"}`}>{z?.word ?? "—"}</td>
                          })()}
                          {showVp && <td className="p-2 text-right font-mono" style={{ color: "#ff3b30" }}>{num(vp?.vah)}</td>}
                          {showVp && vsAvgCell("VA High", vp?.vah, vahCols.average)}
                          {showVwap && <td className="p-2 text-right font-mono" style={{ color: "#ce93d8" }}>{num(pane.vwap)}</td>}
                          {/* Grouped by whole number, exactly as the Consolidated
                              tape is, and off the SAME grouping -- so a level that
                              is gold down there is gold up here.

                              Every upper column used one gold and every lower one
                              pink before this, which said only "this is an upper
                              band" -- something the header already says. Now the
                              colour says which timeframes are sitting on the same
                              level, read down a column. `bands` is built
                              [+d0, -d0, +d1, -d1, ...], the order devColumns
                              uses, so k IS the column index. */}
                          {showVwap && bands.map((b, k) => {
                            const c = colorFor(devColors, k, b)
                            return (
                              <td key={k} className="p-2 text-right font-mono"
                                  style={c ? { color: c } : undefined}>{num(b)}</td>
                            )
                          })}
                          {showVp && <td className="p-2 text-right font-mono" style={{ color: "#ffffff" }}>{num(vp?.poc)}</td>}
                          {showVp && (() => {
                            const lv = pocCols.level.get(tf)
                            return (
                              <td className="p-2 text-right font-mono whitespace-nowrap"
                                  style={lv ? { color: lv.color } : undefined}
                                  title={lv ? `POC level ${lv.level} — timeframes in this colour share it` : undefined}>
                                {/* The level alone, in its group's colour. A
                                    symbol per level was tried 2026-10-27 and
                                    removed on request: colour only. */}
                                {lv ? lv.level : "—"}
                              </td>
                            )
                          })()}
                          {showVp && (() => {
                            const sd = pocCols.side.get(tf)
                            const d = pocCols.diff.get(tf)
                            const color = sd === "above" ? GOOD : sd === "below" ? CRITICAL : NEUTRAL
                            return (
                              <td className="p-2 text-right font-mono whitespace-nowrap"
                                  style={sd ? { color } : undefined}
                                  title={sd && pocCols.average != null
                                    ? `POC ${vp?.poc?.toFixed(2)} is ${sd === "equal" ? "at" : sd} the average ${pocCols.average.toFixed(2)}`
                                    : undefined}>
                                {sd && d != null
                                  ? `${sd === "above" ? "▲" : sd === "below" ? "▼" : "="} ${avgWord(sd)} ${d > 0 ? "+" : ""}${d.toFixed(2)}`
                                  : "—"}
                              </td>
                            )
                          })()}
                          {showVp && <td className="p-2 text-right font-mono" style={{ color: "#2f80ff" }}>{num(vp?.val)}</td>}
                          {showVp && vsAvgCell("VA Low", vp?.val, valCols.average)}
                          {(() => {
                            const st = swings[tf]
                            const lv = swingLevels.get(tf) ?? null
                            const bc = lv ? buyerControl(lv) : null
                            return (
                              <>
                                <td className="p-2 font-mono whitespace-nowrap" data-testid={`swing-${tf}`}
                                    style={st ? { color: st.up ? GOOD : CRITICAL } : undefined}
                                    title={st ? `10 Leg points ${st.label}` : undefined}>
                                  {st ? `${st.name} ${st.up ? "▲" : "▼"} (${st.label})` : "—"}
                                </td>
                                <td className="p-2 text-right font-mono">{num(lv?.high)}</td>
                                <td className="p-2 text-right font-mono">{num(lv?.low)}</td>
                                <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber(lv?.volume)}</td>
                                <td className="p-2 text-right font-mono">{num(lv?.breakeven)}</td>
                                <td className="p-2 text-right font-mono">{num(lv?.equilibrium)}</td>
                                <td className="p-2 text-right font-mono whitespace-nowrap"
                                    style={bc && bc.side !== "even" ? { color: bc.side === "buyers" ? GOOD : CRITICAL } : undefined}>
                                  {bc?.text ?? "—"}
                                </td>
                              </>
                            )
                          })()}
                          {(() => {
                            const of = orderFlow.get(tf) ?? null
                            const p = of?.pct ?? 0
                            // The chart's Delta bar colours: grey under ±60 %, blue / orange past it.
                            const dc = of?.delta == null ? undefined
                              : of.delta >= 0 ? (p > deltaSet.filter ? deltaSet.bigUp : deltaSet.weakUp) : (p < -deltaSet.filter ? deltaSet.bigDown : deltaSet.weakDown)
                            const dv = of?.divergence ?? null
                            const sign = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n).toLocaleString()}`
                            return (
                              <>
                                <td className="p-2 text-right font-mono" data-testid={`delta-${tf}`}
                                    style={dc ? { color: dc, fontWeight: Math.abs(p) > deltaSet.filter ? 700 : undefined } : undefined}>
                                  {of?.delta != null ? sign(of.delta) : "—"}
                                </td>
                                <td className="p-2 text-right font-mono" style={dc ? { color: dc } : undefined}>
                                  {of?.pct != null ? `${p > 0 ? "+" : ""}${p.toFixed(1)}%` : "—"}
                                </td>
                                <td className="p-2 text-right font-mono" data-testid={`cvd-${tf}`}
                                    style={of?.cvd != null && of.cvd !== 0 ? { color: of.cvd > 0 ? GOOD : CRITICAL } : undefined}>
                                  {of?.cvd != null ? sign(of.cvd) : "—"}
                                </td>
                                <td className="p-2 whitespace-nowrap font-semibold" data-testid={`cvddiv-${tf}`}
                                    style={dv ? { color: dv.kind.endsWith("Bullish") ? GOOD : CRITICAL } : undefined}
                                    title={dv ? `Price ${dv.dPrice > 0 ? "+" : ""}${dv.dPrice.toFixed(2)} vs CVD ${sign(dv.dCvd)}, ${inTz(dv.from.t)} → ${inTz(dv.to.t)}` : undefined}>
                                  {dv ? `${dv.kind} ${dv.strength.toFixed(1)}${dv.strong ? " strong" : ""} · ${inTz(dv.to.t)}` : <span className="text-muted-foreground font-normal">—</span>}
                                </td>
                              </>
                            )
                          })()}
                          {(() => {
                            const e = emaNow.get(tf) ?? null
                            const word = !e ? null : e.zone ? ZONE_WORDS[e.zone] : e.tight ? ["Tight cluster", ZONE_WORDS.compression[1]] : ["Not clustered", undefined]
                            return (
                              <td className="p-2 whitespace-nowrap font-semibold" data-testid={`ema-${tf}`} style={word?.[1] ? { color: word[1] } : undefined}
                                  title={e ? `EMA 9 − EMA 20 ${e.pts.toFixed(2)} pts${e.atrX != null ? ` · ${e.atrX.toFixed(2)}× ATR(14)` : ""} · spread ${(e.spread * 100).toFixed(3)}%${e.zone ? ` · by ${e.by}` : ""}` : undefined}>
                                {word ? <>{word[0]}{e?.zone && e.atrX != null && <span className="text-muted-foreground font-normal"> · {e.atrX.toFixed(2)}×</span>}</>
                                      : <span className="text-muted-foreground font-normal">—</span>}
                              </td>
                            )
                          })()}
                          {/* Two lines at most; the full reason is on hover. Unclamped, the
                              sentence wrapped ~190px tall and stretched the whole row. */}
                          <td className="p-2 text-xs signal-cell" title={pane.lastSignal ? `${pane.lastSignal.type} ${pane.lastSignal.reason}` : undefined}>
                            {pane.lastSignal ? (
                              <span className="signal-clamp" style={{ color: pane.lastSignal.type === "BUY" ? GOOD : pane.lastSignal.type === "SELL" ? CRITICAL : "#e3b341" }}>
                                <b>{pane.lastSignal.type}</b>{" "}
                                <span className="text-muted-foreground">{pane.lastSignal.reason}</span>
                              </span>
                            ) : <span className="text-muted-foreground">&mdash;</span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            {/* Sir's Macro / Meso / Micro / Global composite of the same profiles (2026-12-08). */}
            {showVp && <CompositePanel profileFor={sessionProfileFor} bars15={panes["15m"]?.bars} />}

            <Card ref={tapePanelRef}
                  className="p-0 border border-[color:var(--hairline-soft)] overflow-hidden
                             fullscreen:rounded-none">
              {/* The count moved into the header's right slot. It had a row of
                  its own holding one short phrase, which cost a full band of
                  vertical space on every screen to say something that belongs
                  beside the title anyway. */}
              <SectionHeader
                title="Consolidated tape — newest first"
                live={status === "playing"}
                right={
                  <span className="text-xs text-muted-foreground font-normal tabular-nums">
                    {jumpedRows
                      ? (jumpedRows.length === 1
                          ? "one bar"
                          : `${jumpedRows.length} timeframes at one moment`)
                      : shownTape.length === 0
                        ? "no bars yet"
                        : `newest ${Math.min(TAPE_WINDOW, shownTape.length)} of ${shownTape.length.toLocaleString()} bars`}
                  </span>
                }
                collapsed={!tapeOpen}
                onToggle={() => setTapeOpen((v) => !v)}
                tools={
                  <>
                    <PanelToolButton label="Consolidated tape columns" pressed={colsOpen === "tape"}
                                     onClick={() => setColsOpen((o) => o === "tape" ? null : "tape")}>
                      <Columns3 size={12} strokeWidth={2.2} />
                    </PanelToolButton>
                    <FullscreenButton isFull={tapeFs.isFull} onToggle={tapeFs.toggle}
                                      what="consolidated tape" />
                  </>
                }
              />

              {/* Reaching an earlier bar used to mean pausing playback on exactly
                  the right tick, which at 0.1s per tick nobody can do. Jump goes
                  straight to it and shows the matching bar on EVERY selected
                  timeframe -- one moment, resolved against each timeframe's own
                  boundaries -- and Clear returns to the live tape. There is
                  deliberately no paging here: three navigation buttons for a
                  table mostly read at its newest end were more to understand
                  than they were worth. */}
              {colsOpen === "tape" && tapeOpen && columnsPanel(tapeGroups, "Consolidated tape")}
              <div className="tape-bar" hidden={!tapeOpen}>
                <div className="space-y-1">
                  <span className="tape-bar-lbl">Jump to date</span>
                  {/* min/max: a bare date input accepts any year the spec allows,
                      so a stray keystroke turned 2026 into 82026 and the jump
                      dutifully looked for a bar eighty thousand years out. The
                      browser now refuses anything outside the days on the tape,
                      and jumpToTime says so as well for the paths min/max cannot
                      cover (typing, pasting, autofill). */}
                  {/* A title is a tooltip, not a name: it is never read by some
                      screen readers and never shown on a touch device, so the
                      field needs a real label as well. */}
                  <Input type="date" className="w-40" value={jumpDate}
                         aria-label="Jump to date"
                         min={tapeDayRange?.[0]} max={tapeDayRange?.[1]}
                         onChange={(e) => setJumpDate(e.target.value)}
                         title={tapeDayRange
                           ? `Loaded: ${tapeDayRange[0]} to ${tapeDayRange[1]}. Leave blank for the newest day.`
                           : "Leave blank to use the newest day in the tape"} />
                </div>
                <div className="space-y-1">
                  {/* Says which end of the bar it means. "Time" alone was read as
                      the close by the code and as the open by everyone using it. */}
                  <span className="tape-bar-lbl">Bar opened at</span>
                  <TimeField value={jumpTime} onChange={setJumpTime} label="Jump time" />
                </div>

                {/* Jump returns a row per selected timeframe. WHICH ones is
                    chosen on the Live state panel above, not here: it is one
                    selection governing both tables, and offering it twice read
                    as two filters that mysteriously moved together. */}
                <Button size="sm" onClick={jumpToTime} disabled={shownTape.length === 0}
                        className="tape-jump"
                        title={shownTape.length === 0
                          ? "No bars yet. Press ▶ Play and let the replay run past the time you want, then Jump."
                          : `Show the bar at that moment on each of the ${shownTimeframes.length} selected timeframe(s)`}>
                  Jump
                </Button>

                {/* Disabled with nothing in the tape, and saying so. A greyed
                    button that explains nothing is what sent the last three
                    "where is it?" rounds: Jump can only reach bars that have
                    actually been replayed, so an empty tape has nothing to
                    match. */}
                {shownTape.length === 0 && (
                  <span className="text-xs text-muted-foreground">
                    Press <span className="text-foreground/70">&#9654; Play</span> first &mdash;
                    Jump searches bars that have already been replayed.
                  </span>
                )}
                {jumpedRows && (
                  <Button size="sm" variant="secondary"
                          onClick={() => { setJumpedRows(null); setJumpNote(null) }}>
                    Clear
                  </Button>
                )}
                {jumpNote && (
                  <span className="text-xs text-primary" role="status">{jumpNote}</span>
                )}
              </div>
              {/* table-sticky pins the header while the tape scrolls -- with 400
                  rows and 13 columns, losing the column names a screen down was
                  the main thing making this table hard to read. */}
              <div hidden={!tapeOpen}
                   style={{ overflow: "auto", maxHeight: tapeFs.isFull ? undefined : 460 }}>
                {hideColsStyle(tapeGroups, "grid-tape")}
                <table className="w-full text-sm table-sticky grid-table tape-table grid-tape">
                  <thead className="grid-thead sticky top-0">
                    {groupRow(tapeGroups)}
                    <tr>
                      <th className="text-left p-2 font-medium">Bar close ({TZ_LABEL})</th>
                      <th className="text-left p-2 font-medium">Opened ({TZ_LABEL})</th>
                      <th className="text-left p-2 font-medium">TF</th>
                      <th className="text-right p-2 font-medium tape-g">Open</th>
                      <th className="text-right p-2 font-medium">High</th>
                      <th className="text-right p-2 font-medium">Low</th>
                      <th className="text-right p-2 font-medium">Close</th>
                      <th className="text-right p-2 font-medium">Change</th>
                      <th className="text-right p-2 font-medium tape-g">Volume</th>
                      <th className="text-right p-2 font-medium">Vol Avg ({volLength})</th>
                      <th className="text-right p-2 font-medium">Buyers</th>
                      <th className="text-right p-2 font-medium">Sellers</th>
                        {showVp && showVwap && <th className="text-left p-2 font-medium whitespace-nowrap" title="Where this timeframe's price is now among its own levels: at or above VA High buy / reversal, between VWAP and VA High breakout, around the POC no trade, at or below VA Low short / reversal">Price Zone</th>}
                        {showVp && <th className="text-right p-2 font-medium">VAHigh</th>}
                        {showVp && vsAvgHeader("VA High Average", vahCols.average,
                          "Each row's VA High against the common average VA High -- the same average the Live state table prints")}
                      {showVwap && <th className="text-right p-2 font-medium tape-g">VWAP</th>}
                        {/* Same columns and labels as Live state above. These were
                            previously visible only for the newest tick, so reading a
                            band or the profile at an earlier bar meant pausing at
                            exactly that tick. */}
                        {showVwap && devLevels.flatMap((d) => [
                          <th key={`u${d}`} className="text-right p-2 font-medium">Upper +{d.toFixed(1)}&sigma;</th>,
                          <th key={`l${d}`} className="text-right p-2 font-medium">Lower -{d.toFixed(1)}&sigma;</th>,
                        ])}
                        {showVp && <th className="text-right p-2 font-medium tape-g">POC</th>}
                        {/* The Live state table's two POC columns, for the
                            past: each row measured against every timeframe's
                            POC as it stood when that bar closed. */}
                        {showVp && (
                          <th className="text-right p-2 font-medium whitespace-nowrap"
                              title="Timeframes whose POC has the same whole number share a colour -- the same colours as the Live state table">
                            POC Match
                          </th>
                        )}
                        {showVp && (
                          <th className="text-right p-2 font-medium whitespace-nowrap"
                              title="Each row's POC against the common average POC -- the same average the Live state table prints">
                            POC Average
                            {pocCols.average != null && (
                              <span className="ml-1 font-mono text-[10px] text-muted-foreground normal-case">
                                ({pocCols.average.toFixed(2)})
                              </span>
                            )}
                          </th>
                        )}
                        {showVp && <th className="text-right p-2 font-medium">VALow</th>}
                        {showVp && vsAvgHeader("VA Low Average", valCols.average,
                          "Each row's VA Low against the common average VA Low -- the same average the Live state table prints")}
                      <th className="text-left p-2 font-medium tape-g">Position</th>
                      <th className="text-left p-2 font-medium tape-g">Signal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tapeWindow.map((r, i) => {
                      const d = r.c - r.o
                        const vp = profileAtRow(r)
                      return (
                        // The tape is newest-first, so row 0 is the bar that
                        // just closed -- marked, because it is the one the
                        // panel exists to show and it is otherwise
                        // indistinguishable from the hundred behind it.
                        <tr key={`${r.t}-${r.tf}`}
                            className={`border-t border-[color:var(--hairline-soft)]${i === 0 && !jumpedRows ? " row-newest" : ""}`}>
                          <td className="p-2 font-mono text-xs">{closeInTz(r.t, TF_MINUTES[r.tf])}</td>
                          <td className="p-2 font-mono text-xs text-muted-foreground">{inTz(r.t)}</td>
                          <td className="p-2">
                            <span className="tape-tf">{r.tf}</span>
                          </td>
                          <td className="p-2 text-right font-mono tape-g">{price(r.o)}</td>
                          <td className="p-2 text-right font-mono">{price(r.h)}</td>
                          <td className="p-2 text-right font-mono">{price(r.l)}</td>
                          <td className="p-2 text-right font-mono font-semibold">{price(r.c)}</td>
                          <td className="p-2 text-right font-mono"
                              style={{ color: d === 0 ? NEUTRAL : d > 0 ? GOOD : CRITICAL }}>
                            {signed(d)}
                          </td>
                          <td className="p-2 text-right font-mono text-muted-foreground tape-g">
                            {r.v != null ? r.v.toLocaleString() : "\u2014"}
                          </td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber(volumeAverageAtWithContext(panes[r.tf]?.bars ?? [], r.barIndex, volCtx[r.tf], volLength), 2)}</td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber(buyerSellerSplit(r)?.buyers)}</td>
                          <td className="p-2 text-right font-mono text-muted-foreground">{volumeNumber(buyerSellerSplit(r)?.sellers)}</td>
                            {showVp && showVwap && (() => {
                              const z = priceZone(r.c, { vah: vp?.vah, val: vp?.val, vwap: r.vwap })
                              return <td className={`p-2 font-semibold whitespace-nowrap ${z?.cls ?? "text-muted-foreground"}`}>{z?.word ?? "—"}</td>
                            })()}
                            {showVp && (
                              <td className="p-2 text-right font-mono" style={{ color: "#ff3b30" }}>
                                {tapeNum(vp?.vah)}
                              </td>
                            )}
                            {showVp && vsAvgCell("VA High", vp?.vah, vahCols.average)}
                          {showVwap && (
                            <td className="p-2 text-right font-mono tape-g" style={{ color: "#c79ae0" }}>
                              {price(r.vwap)}
                            </td>
                          )}
                            {showVwap && devLevels.flatMap((d, li) => {
                              const up = rowBand(r, d)
                              const lo = rowBand(r, -d)
                              // Column indices match how devColumns was
                              // built: upper of level li, then its lower.
                              const upCol = li * 2
                              const loCol = li * 2 + 1
                              // null when the value is missing or NaN -- those
                              // cells keep the plain default colour.
                              const upColor = colorFor(devColors, upCol, up)
                              const loColor = colorFor(devColors, loCol, lo)
                              return [
                                <td key={`u${d}`} className="p-2 text-right font-mono"
                                    title={upColor ? `Upper group ${Math.trunc(up as number)}` : undefined}
                                    style={{ color: upColor ?? "#d9ae4e" }}>
                                  {tapeNum(up)}
                                </td>,
                                <td key={`l${d}`} className="p-2 text-right font-mono"
                                    title={loColor ? `Lower group ${Math.trunc(lo as number)}` : undefined}
                                    style={{ color: loColor ?? "#e07396" }}>
                                  {tapeNum(lo)}
                                </td>,
                              ]
                            })}
                            {showVp && (
                              <td className="p-2 text-right font-mono tape-g" style={{ color: "#ffffff" }}>
                                {tapeNum(vp?.poc)}
                              </td>
                            )}
                            {showVp && (() => {
                              const poc = vp?.poc
                              const level = poc != null && Number.isFinite(poc) ? Math.trunc(poc) : null
                              const color = level != null ? pocLevelColors.get(level) : undefined
                              return (
                                <td className="p-2 text-right font-mono whitespace-nowrap"
                                    style={color ? { color } : undefined}>
                                  {level ?? "\u2014"}
                                </td>
                              )
                            })()}
                            {showVp && (() => {
                              const poc = vp?.poc
                              const avg = poc != null && Number.isFinite(poc) ? pocCols.average : null
                              if (poc == null || avg == null) {
                                return <td className="p-2 text-right font-mono text-muted-foreground">{"\u2014"}</td>
                              }
                              const v = sideVsAverage(poc, avg)
                              const color = v.side === "above" ? GOOD : v.side === "below" ? CRITICAL : NEUTRAL
                              return (
                                <td className="p-2 text-right font-mono whitespace-nowrap" style={{ color }}
                                    title={`POC ${poc.toFixed(2)} against the common average ${avg.toFixed(2)}`}>
                                  {`${v.side === "above" ? "\u25B2" : v.side === "below" ? "\u25BC" : "="} ${avgWord(v.side)} ${v.diff > 0 ? "+" : ""}${v.diff.toFixed(2)}`}
                                </td>
                              )
                            })()}
                            {showVp && (
                              <td className="p-2 text-right font-mono" style={{ color: "#2f80ff" }}>
                                {tapeNum(vp?.val)}
                              </td>
                            )}
                            {showVp && vsAvgCell("VA Low", vp?.val, valCols.average)}
                          <td className="p-2 font-mono text-xs tape-g"
                              style={{ color: r.position === 0 ? NEUTRAL : r.position > 0 ? GOOD : CRITICAL }}>
                            {r.position === 0 ? "FLAT" : r.position > 0 ? `+${r.position}` : String(r.position)}
                          </td>
                          <td className="p-2 text-xs tape-g">
                            {r.signalType ? (
                              <span style={{ color: r.signalType === "BUY" ? GOOD : r.signalType === "SELL" ? CRITICAL : "#e3b341" }}>
                                <b>{r.signalType}</b>
                              </span>
                            ) : <span className="text-muted-foreground">&mdash;</span>}
                          </td>
                        </tr>
                      )
                    })}
                    {shownTape.length === 0 && (
                      <tr><td colSpan={showVwap ? 11 : 10} className="p-6 text-center text-muted-foreground">
                        Press Play to start streaming bars.
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          {completedTrades.length > 0 && (
            <Card ref={tradesPanelRef}
                  className="p-0 border border-[color:var(--hairline-soft)] w-full overflow-hidden
                             fullscreen:rounded-none">
              <SectionHeader
                title={`Recent trades — ${focusedTimeframe} pane`}
                live={status === "playing"}
                meta={`${completedTrades.length} closed · newest first`}
                collapsed={!tradesOpen}
                onToggle={() => setTradesOpen((v) => !v)}
                tools={
                  <FullscreenButton isFull={tradesFs.isFull} onToggle={tradesFs.toggle}
                                    what="recent trades" />
                }
              />
              <div hidden={!tradesOpen}
                   style={{ overflow: "auto", maxHeight: tradesFs.isFull ? undefined : 320 }}>
                <table className="w-full text-sm grid-table table-sticky">
                  <thead className="grid-thead">
                    <tr>
                      <th className="text-left p-2 font-medium">Entry</th>
                      <th className="text-left p-2 font-medium">Exit</th>
                      <th className="text-left p-2 font-medium">Dir</th>
                      <th className="text-right p-2 font-medium">Entry $</th>
                      <th className="text-right p-2 font-medium">Exit $</th>
                      <th className="text-right p-2 font-medium">P&L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {completedTrades.slice(-10).reverse().map((t, i) => (
                      <tr key={i} className="border-t border-[color:var(--hairline-soft)]">
                        <td className="p-2">{t.entry_time.replace("T", " ").slice(0, 16)}</td>
                        <td className="p-2">{t.exit_time ? t.exit_time.replace("T", " ").slice(0, 16) : "OPEN"}</td>
                        <td className={`p-2 ${t.direction === "LONG" ? "text-green-800 dark:text-green-400" : "text-red-800 dark:text-red-400"}`}>{t.direction}</td>
                        <td className="p-2 text-right">{price(t.entry_price)}</td>
                        <td className="p-2 text-right">{price(t.exit_price)}</td>
                        <td className={`p-2 text-right font-semibold ${t.pnl >= 0 ? "text-green-800 dark:text-green-400" : "text-red-800 dark:text-red-400"}`}>
                          {t.pnl >= 0 ? "+" : ""}${t.pnl.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}

      {!ready && !error && (
        <SetupFooterHint active={status === "loading"}>
          {status === "loading"
            ? <>Fetching {symbol} bars from {sourceLabel}…</>
            : <>Press <b className="text-teal-800 dark:text-teal-300">⬇ Load Data</b> to begin, or adjust the settings above.</>}
        </SetupFooterHint>
      )}
    </div>
  )
}
