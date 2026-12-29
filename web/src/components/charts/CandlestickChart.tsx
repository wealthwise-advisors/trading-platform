// Full-fidelity port of ui/components/charts.py's candlestick_with_trades().
// Indicator math (EMA/RSI/StochRSI) is computed server-side (api/serializers.py)
// and delivered as arrays — this component only handles the plotting/shape/
// annotation logic, mirroring the Python trace-by-trace.

import { useEffect, useMemo, useRef, useState } from "react"
import Plot, { downloadChartPng } from "@/lib/plot"
import { money } from "@/lib/money"
import { changeInState, equalLevels, fairValueGaps, inverseGaps, liquidity, orderBlocks, pointsOfInterest, powerOfThree, premiumDiscount, sessionBoxes,
         structureBreaks } from "@/lib/smc"
import { chartTheme } from "@/lib/chartTheme"
import { ChartHeader } from "@/components/charts/ChartHeader"
import { ChartLegendMenu, type LegendEntry } from "@/components/charts/ChartLegendMenu"
import { ChartToolRail, TOOLS, type ToolSpec } from "@/components/charts/ChartToolRail"
import { ChartToolbar } from "@/components/charts/ChartToolbar"
import { ChartRangeBar } from "@/components/charts/ChartRangeBar"
import { loadAlerts } from "@/lib/priceAlerts"

/** What Plotly's `dragmode` may be set to here. Plotly's own type is a wide
 *  union including modes this chart never uses (lasso, orbit, turntable). */
type DragMode =
  | "pan" | "zoom" | "select"
  | "drawline" | "drawrect" | "drawcircle" | "drawopenpath"
import { useThemeStore } from "@/store/themeStore"
import type { Data, Layout, Shape, Annotations, PlotRelayoutEvent } from "plotly.js"
import type { CvdCluster, KeyLevel, OHLCVRecord, IndicatorSeries, ZigZagResponse, TradeRecord, ZigZagPoint, LiveSignal } from "@/lib/types"
import type { CvdClusters } from "@/features/backtest/useCvdClusters"
import type { TimeframeDivergences } from "@/features/backtest/useTimeframeDivergences"
import { chartMarks, type EconEvent } from "@/lib/econCalendar"
import { computeRangebreaks } from "@/lib/rangebreaks"
import { ALL_CHART_TIMEFRAMES, rangeLabel } from "@/lib/chartSetup"
import { useConfigStore } from "@/store/configStore"
import { innerTicks } from "@/lib/chartStyle"
import { applyTemplate, captureTemplate, loadStudies, useChartTemplateEpoch, type Studies } from "@/lib/accountSettings"
import { api, type ChartTemplate } from "@/lib/api"
import { useSelectInterval } from "@/features/backtest/useSelectInterval"
import { ChevronDown, ChevronLeft, ChevronRight, Maximize, Minimize, Save, X } from "lucide-react"
import { toNaiveString } from "@/lib/isoTime"
import { shiftTimes, useZoneOffset, zoneShort } from "@/lib/sessionZone"
import { onDisplayCandle } from "@/lib/resample"
import { joinWithin } from "@/lib/swingLines"
import { newWheelGate, passesWheel } from "@/lib/wheelGate"
import { swingStatus } from "@/lib/swingStatus"
import { cvdDivergences, cvdMarks, cvdSessions, cvdSessionStarts, cvdSummary, deltaBarText, deltaSummary, alsoOnTimeframes, compactSigned, cvdBoxLines, deltaBoxLines, divergenceAt, divergenceLines, divergenceWords, levelPoints, higherTimeframeMinutes, higherTrend, pickDeltaLabels, trendWords } from "@/lib/cvdDivergence"

/** Swing circles and tags shrink with a short price row: at full size on a
 *  ~150px row they took the room the candles needed, and the price scale blew
 *  out to 7500-7700 for a 10-point move (2026-11-13). Full size from 420px. */
const markScale = (rowPx: number) => Math.max(0.75, Math.min(1, rowPx / 420))
import { buildSessionProfileShapes, sessionValueLabels } from "@/lib/volumeProfileShapes"
import { computeVolumeProfile, computeVolumeProfiles } from "@/lib/volumeProfile"
import { DEFAULT_WINDOW_MS, barStepMs, chartRunKey, defaultAggregationSpanMs, defaultWindowMs, followLiveEdge, numberOffsets, sliceToWindow, windowIndices, xWindowMs } from "@/lib/chartWindow"
import type { TimePerProfile, RowHeightMode } from "@/lib/volumeProfile"
import {
  PLOT_LABEL, applyPlotPatch, bubbleAnnotation, defaultPlotStyles, levelTrace,
  plotToggles, setShowValueArea, showValueArea, titleEntries,
  type PlotKey, type PlotStyle, type PlotStyles,
} from "@/lib/vpPlotStyles"
import {
  VP_STORE_KEY, buildChartSettings, loadSavedVpSettings, vpFactorySettings,
} from "@/lib/chartExportSettings"
import { useChartSettingsStore } from "@/store/chartSettingsStore"
import {
  OSC_STUDIES, activeOscillatorRows, fittedRange, oscillatorRowHeights, zoneOverlays,
  type OscKey, type OscRowKey, type OscToggles,
} from "@/lib/oscillatorStudies"
import { VolumeProfilePlotTabs } from "@/components/charts/VolumeProfilePlotTabs"
import { OscillatorStudyPanel } from "@/components/charts/OscillatorStudyPanel"
import { clampVolumeAvgLength, DEFAULT_VOLUME_AVG_LENGTH } from "@/lib/volumeAverage"
import { compositeOptions, DEFAULT_STUDY_SETTINGS, useStudySettings, type StudySettings } from "@/store/studySettingsStore"
import { STUDY_DESCRIPTIONS } from "@/lib/studyDescriptions"
import { mfi as calcMfi, rsi as calcRsi, stochRsi as calcStochRsi } from "@/lib/oscCalc"
import { CvdSettings, DeltaSettings, DivergenceSettings, EmaClusterSettings, FootprintSettings, SmcSettings } from "@/components/charts/OrderFlowSettings"
import { atr as atrSeries, BREAKOUT_COLORS, clusterDetails, clusterLines, clusterRuns, compressionFlags, emaClusterLines, emaDeltaFor } from "@/lib/emaCluster"
import { cvdBoxes, tradeBoxes, trendGroups, type TrendSeries } from "@/lib/chartDesigns"
import { checklistRows } from "@/lib/checklist"
import { emaLine } from "@/lib/emaLine"
import { DEFAULT_VISIBILITY, useVisibility, visibleOn } from "@/lib/studyVisibility"
import { EmaSettings } from "./EmaSettings"
import { StudyTabs } from "./StudyTabs"
import { ColorField, FieldGroup, LineFields, NumberField, ToggleField, StudyAbout } from "./StudyFields"
import { cvdTable, signalTable } from "@/lib/clusterPanel"
import { clusterCvd, runningEma } from "@/lib/cvdCluster"
import { timeframeMinutes } from "@/features/backtest/useTimeframeDivergences"
import { CompositeSettings } from "@/components/charts/CompositeSettings"
import { EventsSettings, SwingCountSettings } from "@/components/charts/SwingEventSettings"
import { SettingsWindow, StudiesButton, StudiesMenu, studiesOn, type CvdStyle, type StudyGroup, type StudyItem } from "@/components/charts/StudiesPanel"
import { useLayoutStore } from "@/store/layoutStore"
import { ALL_VWAP_LEVELS, DEFAULT_VWAP_LEVELS, loadVwapLevels, saveVwapLevels, toggleVwapLevel, vwapLevelColors } from "@/lib/vwapLevels"
import { ChartCrosshair } from "@/components/charts/ChartCrosshair"
import { RowResizeHandles } from "@/components/charts/RowResizeHandles"
import { fibShapes, lastDrawingSize } from "@/lib/fibonacci"
import { dominantTitle, swingBreakeven, swingLevelMarks, type SwingSpan } from "@/lib/swingStrength"
import { swingName, freeTitleLevel, titleWidthPx, type PlacedTitle } from "@/lib/swingHeaders"
import { swingStarts, type SwingPointInfo } from "@/lib/swingPoints"
import { arrowNote, channelShapes, measureShape } from "@/lib/drawingTools"
import {
  MAROON_BG, autoRenkoBrick, extendedHoursSpans, heikinAshi, loadChartStyle, renkoBricks, saveChartStyle,
} from "@/lib/chartStyle"
import { ChartSettingsWindow } from "@/components/charts/ChartSettingsWindow"
import { IndicatorsLibrary } from "@/components/charts/IndicatorsLibrary"
import { StudyDialog } from "@/components/charts/StudyDialog"
import { vwapSeries } from "@/lib/vwapSeries"
import { bollinger, maOf, pick as pickSource, rsiDivergences } from "@/lib/rsiExtras"
import { rangeBars, rgba, compactVolume, dayIndex, developing, rowParts, type VpLook } from "@/lib/vpExtras"
import { autoRowSize, cellFont, compactCount, footprint, readableRowSize, type FpMinute } from "@/lib/footprint"
import { BENDS, SLIDES, WAITS, nameLanes, spaceOut, spreadDrawnTags } from "@/lib/spreadTags"
import { formatterFor } from "@/lib/isoTime"
import { compositeBySession, type SessionBar } from "@/lib/compositeSessions"
import { COMPOSITE_COLORS, COMPOSITE_ROWS, COMPOSITE_VALUE_AREA, REGIMES } from "@/lib/composite"
import { useQuery } from "@tanstack/react-query"
import { cursorTimeLabel, formatReadoutNumber, seriesByAxis, type ReadoutLine, type ReadoutRow } from "@/lib/chartReadout"
import {
  VOLUME_AVG_COLOR, loadVolumeAvgSettings, saveVolumeAvgSettings, volumeAverageWithContext,
  volumeAxisMax, volumeBarColors, type VolumeContext,
} from "@/lib/volumeAverage"

const GREEN = "#2dd4bf"
const RED = "#f0576b"
// Chart chrome comes from the theme, not from a literal here. BG and GRID used
// to be module constants, which meant a light theme still painted a near-black
// rectangle in the middle of a white page -- a Plotly layout is a JavaScript
// object and no stylesheet can reach it. Series colours are NOT themed: see
// the note in lib/chartTheme.ts for why a trader's hues must not move.
const SWING_COLORS = ["#ffd23f", "#c77dff", "#4cc9f0", "#7ee787"]

interface CandlestickChartProps {
  symbol: string
  /** Live data, shown beside the instrument: streaming, or polled when the stream is down. */
  live?: "streaming" | "polling"
  /** The strategy's signals on bars that closed after the run. */
  liveSignals?: LiveSignal[]
  /** Official economic releases (Feature 8), Eastern like the bars. */
  econEvents?: EconEvent[]
  /** The next high-impact release within 24 h, named beside the instrument. */
  strategyName: string
  bars: OHLCVRecord[]
  indicators: IndicatorSeries
  /** Volumes outside `bars` that VolumeAvg still averages. */
  volumeContext?: VolumeContext
  /** Another symbol's closes over this run, for the Compare overlay. */
  fetchCompare?: (symbol: string) => Promise<{ symbol: string; t: string[]; c: number[] }>
  /** This run on a larger timeframe ("" = as run), for CVD Divergence on every timeframe. */
  /** CVD Divergence on every timeframe from this run up (null while loading); see useTimeframeDivergences. */
  timeframeDivergences?: TimeframeDivergences | null
  /** Told whenever CVD Divergence is switched on or off, so the page loads the timeframes only when needed. */
  onDivergenceShown?: (on: boolean) => void
  /** Sir's CVD divergence clusters (null while loading); see useCvdClusters. */
  cvdClusters?: CvdClusters
  onClusterShown?: (on: boolean) => void
  /** Previous day, week open and night levels; undefined while loading or off. */
  keyLevels?: KeyLevel[]
  onLevelsShown?: (on: boolean) => void
  /** EMA, RSI, VWAP and swing on five timeframes; undefined while loading or off. */
  timeframeTrend?: Record<string, TrendSeries>
  onTrendShown?: (on: boolean) => void
  /** Sir's Composite: the run on each composite timeframe (Eastern times), null while loading or off. */
  compositeBars?: Record<string, SessionBar[]> | null
  /** Session open ("HH:MM" Eastern) the Composite groups its sessions by. */
  compositeOpen?: string
  /** Told whenever the Composite is switched on or off, so the page loads the timeframes only when needed. */
  onCompositeShown?: (on: boolean) => void
  /** The run's 1-minute bars for the Volume Footprint, loaded only while it is on; "missing" when the run has none. */
  footprintMinutes?: FpMinute[] | "missing" | null
  onFootprintShown?: (on: boolean) => void
  zigzag: ZigZagResponse
  trades: TradeRecord[]
  showZigzag?: boolean
  /** Minutes the times were shifted from Eastern for display (Central -60); 0 = Eastern. */
  zoneOffset?: number
  /** Initial state of the StochRSI panel's checkbox. */
  showStochRsi?: boolean
  // Session VWAP with ±2σ bands, overlaid on the price panel. Same
  // opt-out shape as showStochRsi. Draws nothing when the dataset has no
  // volume, regardless of this flag.
  showVwap?: boolean
  /** Initial state of the Volume Profile toggle. The profile itself is
   *  computed in-component from `bars` so its settings can redraw without a
   *  refetch — see lib/volumeProfile.ts. */
  showVolumeProfile?: boolean
  /** The instrument's full name and venue, for the header line. Optional and
   *  omitted rather than guessed when the catalogue has not got them. */
  description?: string | null
  exchange?: string | null
  /** Bar interval, as the header prints it. */
  interval: string
}


/** The last non-null reading of a series, or null when it has none.
 *  null means "nothing to show", which prints as an em dash -- never as 0,
 *  which would claim a measurement that was never taken. */
function lastReading(xs?: (number | null)[]): number | null {
  if (!xs) return null
  for (let i = xs.length - 1; i >= 0; i--) if (xs[i] != null) return xs[i] as number
  return null
}

const fmtPrice = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined,
    { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Width reserved for the price-axis tick labels, in pixels.
 *  Five digits and a separator at 11px; 52 clears "7,713.31" with room. */
const AXIS_W = 52
/** Width reserved for the on-chart legend when it is showing, in pixels.
 *
 *  Sized to the longest entry the chart can produce plus its marker column.
 *  Raised from 104 when MFI started on by default: another row means another
 *  legend entry, the box got wider, and at 104 it sat 6px over the price
 *  ladder -- which e2e/dashboard.spec.ts measures and refuses.
 *
 *  It is a fixed number rather than a measurement because the margin has to
 *  be known before Plotly lays the legend out. If a study with a longer name
 *  than "Volume Profile" is ever added, this is the thing to raise. */
const LEGEND_W = 124
// Default view opens on the last ~2 hours rather than the whole session, or on
// the last 40 bars once a bar is two hours wide -- see lib/chartWindow.ts. It is
// worked out once per render (`defaultWindow`) because swing-header collision
// detection, candle aggregation and both axis ranges must use the same window.

// Mirrors Plotly's make_subplots(row_heights=[...], vertical_spacing=v)
// domain math — returns [[y0,y1], ...] top-to-bottom for each row.
function rowDomains(heights: number[], spacing: number): [number, number][] {
  const total = heights.reduce((a, b) => a + b, 0)
  const available = 1 - (heights.length - 1) * spacing
  const domains: [number, number][] = []
  let yTop = 1
  for (const h of heights) {
    const rowHeight = (h / total) * available
    const y0 = yTop - rowHeight
    domains.push([y0, yTop])
    yTop = y0 - spacing
  }
  return domains
}


/** Price-row traces the hover box prints in its VWAP and VolumeProfile blocks. */
const BOX_BLOCK_LABELS = new Set(["VWAP", "UpperBand", "LowerBand", "POC", "VAHigh", "VALow"])

const COMPARE_COLOR = "#f59e0b"
/** Symbols the Style menu's Compare can offer. */
const COMPARE_SYMBOLS = ["ES", "NQ", "YM", "RTY", "MES", "MNQ", "CL", "GC"]

/** Indicator colours, read off sir's thinkorswim (2026-11-10). */
const LEVEL_LINE = "#d8c9a0"
const LEVEL_STOCH = "#22d3ee"

/** EMA 20 / 50 line colours -- the trace and the Legend read these, never a copy. */
const EMA_KEYS = ["ema9", "ema20", "ema50"] as const
type LineLook = { color: string; width: number; dash: "solid" | "dash" | "dot" }
type VwapStyle = { vwap: LineLook; upper: LineLook; lower: LineLook }
const VWAP_STYLE: VwapStyle = {
  vwap: { color: "#e879f9", width: 1.8, dash: "solid" },
  upper: { color: "#fde047", width: 1.5, dash: "solid" },
  lower: { color: "#f472b6", width: 1.5, dash: "solid" },
}
type EmaKey = (typeof EMA_KEYS)[number]

/** A header menu's title row, with the × that closes it. */
function MenuHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-[color:var(--hairline-soft)] px-3 pb-1 mb-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</span>
      <button type="button" aria-label={`Close ${title} menu`} title="Close"
              onClick={onClose}
              className="grid h-5 w-5 place-items-center rounded text-muted-foreground
                         hover:bg-[color:var(--raise-4)] hover:text-foreground">
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}

/**
 * The chart in the zone picked under Session Hours (ET / CT / MT / PT): every
 * time it draws -- axis, hover Date, swing points, trades -- moves by the zone's
 * offset (2026-11-20: sir's thinkorswim reads Central, the chart read Eastern).
 * Daily and longer candles are stamped at midnight and keep their date.
 */
/** CVD word labels: each its own hue, apart from the cyan / pink bars and from each other. */
const MARK_COLORS = { peak: "#f59e0b", low: "#a78bfa", buyers: "#22c55e", sellers: "#ef4444" } as const
/** The one-line summary box in a row's top-right corner. */
// Beside the row's title: at the right end the values under the cursor were drawn over it (user, 2026-12-20).
const ROW_SUMMARY = { x: 0.004, xref: "paper", xanchor: "left", xshift: 205, y: 0.98, yanchor: "top", showarrow: false,
                      font: { size: 10, color: "#cbd5e1" }, bgcolor: "rgba(11,12,16,0.85)", bordercolor: "#334155",
                      borderwidth: 1, borderpad: 4 }
const EMA_CLUSTER_KEY = "autotrader.studies.emacluster"
const COMPOSITE_KEY = "autotrader.studies.composite"
const COMPOSITE_TIERS = [["macro", "Macro"], ["meso", "Meso"], ["micro", "Micro"]] as const
const CLUSTER_CVD_COLOR = "#fab414", CLUSTER_UP = "#fab414", CLUSTER_DOWN = "#e22832"
/** Key levels by the first word of their name, each its own hue. */
const LEVEL_COLORS: Record<string, string> = { Previous: "#f59e0b", Week: "#c084fc", Overnight: "#67e8f9" }
/** "+6.25 pts", "−10.75 pts" */
const signedPts = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)} pts`
const DELTA_KEY = "autotrader.studies.delta", CVD_KEY = "autotrader.studies.cvd", DIV_KEY = "autotrader.studies.cvddiv", CLUSTER_KEY = "autotrader.studies.cvdcluster"
const CVD_STYLE_KEY = "autotrader.studies.cvdstyle", SWING_COUNT_KEY = "autotrader.studies.swingcount", SWING_LABELS_KEY = "autotrader.studies.swinglabels", SWING_TAGS_KEY = "autotrader.studies.swingtags", EMA_LINES_KEY = "autotrader.studies.emalines"
const DATA_PANEL_KEY = "autotrader.chart.datapanel", FOLDED_ROWS_KEY = "autotrader.chart.foldedrows",
  // v2 (2026-11-30): drops sizes saved before the price row had its floor (a squashed price row).
  ROW_WEIGHTS_KEY = "autotrader.chart.rowweights.v2"
// CVD bars: cyan above zero, pink below; the divergence ("confluence") bars in gold.
/** A study's own switch, remembered in this browser; off until it is turned on. */
function useFlag(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => readFlag(key))
  useEffect(() => writeFlag(key, on), [key, on])
  return [on, setOn]
}
function readFlag(key: string): boolean {
  try { return localStorage.getItem(key) === "1" } catch { return false }
}
function writeFlag(key: string, on: boolean): void {
  try { localStorage.setItem(key, on ? "1" : "0") } catch { /* storage unavailable: the switch still works */ }
}
// Delta bars: green / red, and a clearly different hue past sir's ±60% filter
// (sir tells colours apart by hue, not shade). CVD line and divergence colours.

export function ZonedCandlestickChart(props: CandlestickChartProps) {
  const zone = useZoneOffset((z) => z.offset)
  const off = /^(1d|1w|1mo)$/i.test(props.interval) ? 0 : zone
  const bars = useMemo(() => shiftTimes(props.bars, off), [props.bars, off])
  const indicators = useMemo(() => shiftTimes(props.indicators, off), [props.indicators, off])
  const volumeContext = useMemo(() => shiftTimes(props.volumeContext, off), [props.volumeContext, off])
  const zigzag = useMemo(() => shiftTimes(props.zigzag, off), [props.zigzag, off])
  const trades = useMemo(() => shiftTimes(props.trades, off), [props.trades, off])
  const liveSignals = useMemo(() => shiftTimes(props.liveSignals, off), [props.liveSignals, off])
  const econEvents = useMemo(() => shiftTimes(props.econEvents, off), [props.econEvents, off])
  const cvdClusters = useMemo(() => shiftTimes(props.cvdClusters, off), [props.cvdClusters, off])
  const keyLevels = useMemo(() => shiftTimes(props.keyLevels, off), [props.keyLevels, off])
  const timeframeTrend = useMemo(() => shiftTimes(props.timeframeTrend, off), [props.timeframeTrend, off])
  const { fetchCompare } = props
  const footprintMinutes = useMemo(() => (Array.isArray(props.footprintMinutes) ? shiftTimes(props.footprintMinutes, off) : props.footprintMinutes),
                                    [props.footprintMinutes, off])
  const compare = useMemo(() => fetchCompare && ((sym: string) => fetchCompare(sym).then((r) => shiftTimes(r, off))),
                          [fetchCompare, off])
  // A template applied from the Save menu bumps this: the chart remounts and re-reads
  // every setting from storage, exactly as it does when it first opens.
  const epoch = useChartTemplateEpoch((s) => s.epoch)
  return <CandlestickChart key={epoch} {...props} bars={bars} indicators={indicators} volumeContext={volumeContext}
                           zigzag={zigzag} trades={trades} liveSignals={liveSignals} econEvents={econEvents} cvdClusters={cvdClusters} keyLevels={keyLevels} timeframeTrend={timeframeTrend} fetchCompare={compare} zoneOffset={off} footprintMinutes={footprintMinutes} />
}

export function CandlestickChart({
  // strategyName is still part of the props -- every caller passes it and the
  // export path reads the same shape -- but nothing in here draws it: the
  // strategy and run date are named by the status bar.
  //
  // symbol, description, exchange and interval ARE drawn now: this component
  // renders ChartHeader itself, so that the instrument line and the chart's
  // own controls can share one row rather than being two siblings in a page
  // that cannot put them on the same line.
  symbol, live, liveSignals = [], econEvents = [], bars, indicators, volumeContext, fetchCompare, timeframeDivergences, onDivergenceShown, cvdClusters, onClusterShown, keyLevels, onLevelsShown, timeframeTrend, onTrendShown, compositeBars, compositeOpen = "18:00", onCompositeShown, footprintMinutes, onFootprintShown, zigzag, trades, showZigzag: showZigzagProp = true, zoneOffset = 0,
  // VOLUME PROFILE STARTS OFF.
  //
  // It is the reason the candles used to sit in a band across the middle of
  // an otherwise empty plot: the profile's histogram and its value-area lines
  // share the PRICE axis, so the axis has to span both and the candles get
  // whatever is left. Turning it on is one click in the indicator row and the
  // chart rescales; leaving it on by default made every first look at a
  // result worse. The reference has it off for the same reason.
  showStochRsi = true, showVwap = true, showVolumeProfile = false,
  description, exchange, interval,
}: CandlestickChartProps) {
  // Subscribing (rather than only calling chartTheme()) is what makes the
  // header toggle repaint an open chart: without it the plot keeps the
  // palette it was first built with until something else re-renders it.
  useThemeStore((st) => st.theme)
  const { paper: BG, grid: GRID, ink: INK, inkDim: INK_DIM, hover: HOVER } = chartTheme()
  /** The 1 Leg level: pink, a hue clearly apart from the blue 10 Leg and yellow 3 Leg lines. */
  const FINE_PINK = "#f472b6"
  // react-plotly.js's useResizeHandler only listens for window "resize"
  // events -- it never fires when the CONTAINER grows/shrinks from a pure
  // CSS/flex change (KPI row shrinking, footer removal, etc., all of which
  // happened repeatedly this session). That's why "unused space below the
  // indicator panels" kept recurring even as the surrounding layout genuinely
  // got taller: the Card grew, but the already-mounted Plot never learned
  // its container had more room.
  //
  // A ResizeObserver on the wrapping div catches every resize source (flex,
  // grid, KPI/footer changes), not just the browser window -- but calling
  // Plotly.Plots.resize() directly requires importing the full "plotly.js"
  // package a second time (separately from whatever react-plotly.js already
  // resolves internally), which broke the whole page (blank screen) when
  // tried. Dispatching a synthetic window "resize" event instead piggybacks
  // on react-plotly.js's own existing, already-working resize handling --
  // same practical effect, no second Plotly import, no risk.
  // ── VWAP settings (session-only, deliberately not persisted) ───────────
  // The server delivers VWAP at a fixed ±2σ. Rather than refetch when the
  // user changes a deviation, sigma is recovered from that payload --
  // sigma = (upper − vwap) / 2 -- and the bands are rebuilt for any
  // multiplier. Verified exact against a server-side recomputation at 3σ:
  // maximum difference 0.0000000000. So the redraw is instant, needs no round
  // trip, and does not fork the VWAP maths into TypeScript.
  // Which studies are on: the applied (or default) template's choice when there is one.
  const [studies0] = useState(loadStudies)
  // Switched on, and drawn on this timeframe: a study's Visibility tab can keep it off some (2026-12-18).
  const visBy = useVisibility((v) => v.by)
  const here = (k: string) => visibleOn(visBy[k] ?? DEFAULT_VISIBILITY, interval)
  const [vwapSwitch, setVwapOn] = useState(studies0.vwap ?? showVwap)
  const vwapSet = useStudySettings((st) => st.s.vwap)
  // TradingView's "Hide VWAP on 1D or above" (2026-12-20).
  const vwapOn = vwapSwitch && here("vwap") && !(vwapSet.hideDaily && /^(1d|1w|1mo)$/i.test(interval))
  const [eventsOn, setEventsOn] = useState(studies0.events ?? true)
  // Sir's swing levels drawn across every swing (2026-11-17); on by default so they show without hunting.
  const [swingLevelsOn, setSwingLevelsOn] = useState(studies0.swingLevels ?? true)
  /**
   * Whether Plotly's own legend is drawn beside the plot.
   *
   * OFF by default, which is what buys the chart its extra width: measured
   * at 1536px the legend column and its clearance were 139px of a 907px
   * figure -- 15% of the plot spent restating what the Legend menu on the
   * header row now says on demand. It is a toggle in that menu rather than a
   * deletion: on a wide screen a legend you can read without leaving the
   * candles is worth the space, and that is a judgement about the window,
   * not about the app.
   */
  const [legendOnChart, setLegendOnChart] = useState(false)
  // The data panel beside the plot (2026-11-29): every value, fixed, instead of a window that
  // jumped from side to side over the candles. Open unless folded; the choice is remembered.
  const [dataPanelOpen, setDataPanelOpen] = useState(() => {
    try { return localStorage.getItem(DATA_PANEL_KEY) !== "0" } catch { return true }
  })
  useEffect(() => { try { localStorage.setItem(DATA_PANEL_KEY, dataPanelOpen ? "1" : "0") } catch { /* still works */ } }, [dataPanelOpen])
  const [dataPanelEl, setDataPanelEl] = useState<HTMLDivElement | null>(null)
  // Study rows folded to a slim bar by clicking their label (2026-11-29), remembered.
  const [foldedRows, setFoldedRows] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(FOLDED_ROWS_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [] } catch { return [] }
  })
  useEffect(() => { try { localStorage.setItem(FOLDED_ROWS_KEY, JSON.stringify(foldedRows)) } catch { /* still works */ } }, [foldedRows])
  // Row sizes set by dragging the gaps between rows (2026-11-30), by row name, remembered.
  const [rowWeights, setRowWeights] = useState<Record<string, number>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(ROW_WEIGHTS_KEY) ?? "{}")
      return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, w]) => typeof w === "number" && w > 0)) as Record<string, number> : {}
    } catch { return {} }
  })
  useEffect(() => { try { localStorage.setItem(ROW_WEIGHTS_KEY, JSON.stringify(rowWeights)) } catch { /* still works */ } }, [rowWeights])
  const toggleFold = (name: string) => setFoldedRows((f) => f.includes(name) ? f.filter((x) => x !== name) : [...f, name])

  /* ── Drawing rail state ───────────────────────────────────────────────
     `drawTool` is which rail button is lit; `dragMode` is what Plotly does
     with the mouse. They are separate because two rail buttons -- the
     horizontal line and the note -- are ACTIONS that add a shape and then
     hand the mouse back, rather than modes the chart stays in.

     `userShapes` holds only what the user drew. It is kept apart from the
     `shapes` the chart builds for VWAP bands, the value area and the swing
     structure, so Clear All removes the user's drawings and cannot wipe a
     study the chart is responsible for. */
  const [drawTool, setDrawTool] = useState<string>("pan")
  const [dragMode, setDragMode] = useState<DragMode>("pan")
  const [userShapes, setUserShapes] = useState<Partial<Shape>[]>([])
  const [userNotes, setUserNotes] = useState<Partial<Annotations>[]>([])
  /** How many shapes/annotations the CHART built this render. The relayout
   *  handler slices at these to tell the user's drawings from the studies. */
  const builtInShapeCount = useRef(0)
  const builtInNoteCount = useRef(0)
  /** Which collection the last drawing went into, so Undo removes the thing
   *  the user actually added last rather than always a shape. */
  const lastDrawn = useRef<"shape" | "note">("shape")
  /** Undone drawings, newest last. Cleared as soon as a NEW drawing is made:
   *  redoing onto a changed chart would put a shape back into a history that
   *  no longer leads to it, which is how redo stacks produce surprises. */
  const [redoStack, setRedoStack] = useState<Partial<Shape>[]>([])

  /** Price alerts, drawn as levels. Re-read rather than held as the source of
   *  truth, so the header bell's list and the chart cannot disagree. */
  const [alerts, setAlerts] = useState(loadAlerts)
  useEffect(() => {
    const refresh = () => setAlerts(loadAlerts())
    window.addEventListener("alerts-changed", refresh)
    return () => window.removeEventListener("alerts-changed", refresh)
  }, [])

  /** Bottom bar state. `activeRange` only lights a button; the window itself
   *  lives in visibleRange, so a mouse pan un-lights the preset it no longer
   *  matches rather than leaving a button claiming a range that is not shown. */
  const [activeRange, setActiveRange] = useState<string | null>(null)
  const [logScale, setLogScale] = useState(false)
  const [vwapLevels, setVwapLevels] = useState<number[]>(loadVwapLevels)
  useEffect(() => { saveVwapLevels(vwapLevels) }, [vwapLevels])
  // "DAY" is the only timeframe the engine implements -- VWAP resets on the
  // calendar date. It is surfaced as a labelled control anyway so the reset
  // behaviour is visible rather than an unstated assumption.
  const [vwapTimeframe] = useState("DAY")
  const [vwapStyle, setVwapStyle] = useState<VwapStyle>(VWAP_STYLE)

  // ── Volume Profile settings (session-only) ─────────────────────────────
  // Computed locally rather than refetched: bins re-bucket from raw bars, which
  // the delivered histogram cannot reconstruct. See lib/volumeProfile.ts.
  const [vpOn, setVpOn] = useState(studies0.volumeProfile ?? showVolumeProfile)
  // Switched on and allowed on this timeframe by its Visibility tab (2026-12-20).
  const vpHere = vpOn && here("vp")
  // The Volume Profile dialog's day-range table is a picker as well as a
  // reference: clicking a row selects that interval, exactly as the toolbar
  // buttons do. The lit row follows the store, as the toolbar's does.
  const selectedTf = useConfigStore((st) => st.timeframe)
  const { select: selectInterval, pending: intervalPending } = useSelectInterval()
  const [vpBins, setVpBins] = useState(48)
  const [vpValueArea, setVpValueArea] = useState(70)
  const [vpOpacity, setVpOpacity] = useState(50)
  // Per-plot styles for POC, ProfileHigh, ProfileLow, VAHigh and VALow. The
  // defaults are the look these levels always had -- see lib/vpPlotStyles.ts.
  const [vpPlots, setVpPlots] = useState<PlotStyles>(defaultPlotStyles)
  const vpShow = plotToggles(vpPlots)
  // Oscillator panels as opt-in studies, the way VWAP and Volume Profile work.
  // RSI(2), StochRSI and RSI(13) start on. MFI starts off: four oscillator rows
  // at once are too short to read, which is why each has its own checkbox.
  // ALL FOUR OSCILLATOR ROWS ON BY DEFAULT. MFI used to start off, so the
  // chart opened with three panels where the reference has four and the
  // fourth looked like it did not exist. It is a real study with real data
  // (lib/oscillatorStudies.ts marks it available); there was no reason for it
  // to be the one that hides.
  const [osc, setOsc] = useState<OscToggles>({
    rsi2: studies0.rsi2 ?? true, stochrsi: studies0.stochrsi ?? showStochRsi,
    rsi13: studies0.rsi13 ?? true, mfi: studies0.mfi ?? true,
  })
  // VolumeAvg (20), on by default as sir asked (2026-11-09). The bottom row.
  const [volOn, setVolOn] = useState(() => loadVolumeAvgSettings().on)
  const [volLength, setVolLength] = useState(() => loadVolumeAvgSettings().length)
  useEffect(() => { saveVolumeAvgSettings({ on: volOn, length: volLength }) }, [volOn, volLength])
  // Volume Delta and CVD rows (sir, 2026-11-26): off until switched on, remembered per browser.
  // Volume Footprint (2026-12-20): off until switched on, remembered per browser; its minutes load only while on.
  const [fpSwitch, setFpOn] = useFlag("autotrader.chart.footprint")
  const fpOn = fpSwitch && here("footprint") && !!onFootprintShown
  useEffect(() => { onFootprintShown?.(fpOn) }, [fpOn, onFootprintShown])
  const [deltaSwitch, setDeltaOn] = useState(() => readFlag(DELTA_KEY))
  const [cvdSwitch, setCvdOn] = useState(() => readFlag(CVD_KEY))
  const [divSwitch, setDivOn] = useState(() => readFlag(DIV_KEY))
  const [emaClusterSwitch, setEmaClusterOn] = useState(() => readFlag(EMA_CLUSTER_KEY))
  const [deltaOn, cvdOn, divOn, emaClusterOn] = [deltaSwitch && here("delta"), cvdSwitch && here("cvd"), divSwitch && here("div"), emaClusterSwitch && here("emacluster")]
  useEffect(() => writeFlag(EMA_CLUSTER_KEY, emaClusterSwitch), [emaClusterSwitch])
  useEffect(() => { onDivergenceShown?.(divOn) }, [divOn, onDivergenceShown])
  // Sir's CVD divergence cluster (2026-12-17); off until switched on.
  const [clusterOn, setClusterOn] = useState(() => readFlag(CLUSTER_KEY))
  const [clusterPick, setClusterPick] = useState("")
  // The 2026-12-18 upgrade, from the pictures the user chose, each with its own switch.
  const [levelsOn, setLevelsOn] = useFlag("autotrader.studies.keylevels")
  const [smcSwitch, setSmcOn] = useFlag("autotrader.studies.smc")
  const smcOn = smcSwitch && here("smc")
  const [trendOn, setTrendOn] = useFlag("autotrader.studies.trendtable")
  const [ribbonOn, setRibbonOn] = useFlag("autotrader.studies.emaribbon")
  const [boxesOn, setBoxesOn] = useFlag("autotrader.studies.tradeboxes")
  // The checklist table comes with the CVD Cluster unless it is switched off.
  const [checklistOff, setChecklistOff] = useFlag("autotrader.studies.checklistoff")
  useEffect(() => { onLevelsShown?.(levelsOn) }, [levelsOn, onLevelsShown])
  useEffect(() => { onTrendShown?.(trendOn) }, [trendOn, onTrendShown])
  useEffect(() => { writeFlag(CLUSTER_KEY, clusterOn); onClusterShown?.(clusterOn) }, [clusterOn, onClusterShown])
  // Sir's Composite on the chart (2026-12-08); off until switched on, like every order-flow study.
  const [compositeOn, setCompositeOn] = useState(() => readFlag(COMPOSITE_KEY))
  useEffect(() => writeFlag(COMPOSITE_KEY, compositeOn), [compositeOn])
  useEffect(() => { onCompositeShown?.(compositeOn) }, [compositeOn, onCompositeShown])
  // Which study's settings are open inside the Studies panel (one at a time).
  const [studyExpanded, setStudyExpanded] = useState<string | null>(null)
  // Studies ▾ lists the settings by name; each opens on its own (user, 2026-11-30).
  const [studiesOpen, setStudiesOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  // The study whose own settings window is open (from the Indicators library's gear).
  const [studyDialog, setStudyDialog] = useState<string | null>(null)
  const [studyGroup, setStudyGroup] = useState<string | null>(null)
  // The swing count (numbers, HH/LL tags, zigzag lines) behind its own box, on by
  // default: unticked, the chart is the candles alone (user, 2026-11-27: "keep it clean").
  const [swingCountOn, setSwingCountOn] = useState(() => {
    try { return localStorage.getItem(SWING_COUNT_KEY) !== "0" } catch { return true }
  })
  useEffect(() => { try { localStorage.setItem(SWING_COUNT_KEY, swingCountOn ? "1" : "0") } catch { /* still works */ } }, [swingCountOn])
  const showZigzag = showZigzagProp && swingCountOn
  // The swing titles and "Swing B starts" boxes, switchable apart from the numbers (user, 2026-12-11).
  const [swingLabelsOn, setSwingLabelsOn] = useState(() => {
    try { return localStorage.getItem(SWING_LABELS_KEY) !== "0" } catch { return true }
  })
  useEffect(() => { try { localStorage.setItem(SWING_LABELS_KEY, swingLabelsOn ? "1" : "0") } catch { /* still works */ } }, [swingLabelsOn])
  // HH / HL / LH / LL tags on their own switch (user, 2026-12-12): numbers and lines without tags.
  const [swingTagsOn, setSwingTagsOn] = useState(() => {
    try { return localStorage.getItem(SWING_TAGS_KEY) !== "0" } catch { return true }
  })
  useEffect(() => { try { localStorage.setItem(SWING_TAGS_KEY, swingTagsOn ? "1" : "0") } catch { /* still works */ } }, [swingTagsOn])
  // EMA 9 / 20 / 50 lines, each its own switch (2026-12-11); on unless switched off.
  const [emaOn, setEmaOn] = useState(() => {
    let saved: Partial<Record<"ema9" | "ema20" | "ema50", boolean>> = {}
    try { saved = JSON.parse(localStorage.getItem(EMA_LINES_KEY) ?? "{}") } catch { /* defaults */ }
    return { ema9: studies0.ema9 ?? saved.ema9 ?? true, ema20: studies0.ema20 ?? saved.ema20 ?? true,
             ema50: studies0.ema50 ?? saved.ema50 ?? true }
  })
  useEffect(() => { try { localStorage.setItem(EMA_LINES_KEY, JSON.stringify(emaOn)) } catch { /* still works */ } }, [emaOn])
  // CVD as bars by default (sir, 2026-11-27); the line stays one click away.
  const [cvdStyle, setCvdStyle] = useState<CvdStyle>(() => {
    try { return localStorage.getItem(CVD_STYLE_KEY) === "line" ? "line" : "bars" } catch { return "bars" }
  })
  useEffect(() => { try { localStorage.setItem(CVD_STYLE_KEY, cvdStyle) } catch { /* switch still works */ } }, [cvdStyle])
  useEffect(() => writeFlag(DIV_KEY, divSwitch), [divSwitch])
  useEffect(() => writeFlag(DELTA_KEY, deltaSwitch), [deltaSwitch])
  useEffect(() => writeFlag(CVD_KEY, cvdSwitch), [cvdSwitch])
  const [vpRowMode, setVpRowMode] = useState<RowHeightMode>("AUTOMATIC")
  const [vpRowHeight, setVpRowHeight] = useState(1)
  const [vpTimePer, setVpTimePer] = useState<TimePerProfile>("CHART")
  const [vpMultiplier, setVpMultiplier] = useState(1)
  const [vpMaxProfiles, setVpMaxProfiles] = useState(1000)
  const [vpOnExpansion, setVpOnExpansion] = useState(true)
  // Options column of the reference dialog.
  const [vpShowStudy, setVpShowStudy] = useState(true)
  // Both on by default, as in the reference dialog.
  const [vpShowPlotNames, setVpShowPlotNames] = useState(true)
  const [vpShowInputNames, setVpShowInputNames] = useState(true)
  // false: the reference puts the price scale on the RIGHT, which is also
  // where every trading terminal puts it. Still a tick in the Volume Profile
  // dialog ("Left axis"), so anyone who wants it back has it.
  const [vpLeftAxis, setVpLeftAxis] = useState(false)
  const [vpSavedNote, setVpSavedNote] = useState("")
  const focus = useLayoutStore((s) => s.focus)
  const toggleFocus = useLayoutStore((s) => s.toggleFocus)
  const [chartStyle, setChartStyle] = useState(loadChartStyle)
  useEffect(() => { saveChartStyle(chartStyle) }, [chartStyle])
  const [stylePanel, setStylePanel] = useState(false)
  const [saveMenu, setSaveMenu] = useState(false)
  /** Wraps the Indicators and Save buttons with their menus, so a click
   *  anywhere outside it closes whichever is open. */
  const menusRef = useRef<HTMLSpanElement>(null)

  /* The two header menus had no way out but the button that opened them --
     no close button, no outside click, no Escape -- so an open Save
     menu sat over the chart until the user found that button again. All
     three now close it. */
  useEffect(() => {
    if (!saveMenu) return
    const close = () => setSaveMenu(false)
    const onDown = (e: MouseEvent) => {
      if (menusRef.current && !menusRef.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close() }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [saveMenu])
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Fullscreen is driven by the BROWSER, not by this state -- Escape and the
  // F11 key both exit it without going through the button, so the flag has to
  // follow the document rather than be toggled optimistically.
  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement === containerRef.current)
    document.addEventListener("fullscreenchange", sync)
    return () => document.removeEventListener("fullscreenchange", sync)
  }, [])

  const toggleFullscreen = () => {
    const el = containerRef.current
    if (!el) return
    // A rejected request (an iframe without allowfullscreen, a browser that
    // refuses it) must not leave the button claiming a state it is not in.
    if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {})
    else void el.requestFullscreen?.().catch(() => {})
  }
  // F toggles fullscreen (2026-11-30); not while typing in a box.
  const toggleRef = useRef(toggleFullscreen)
  toggleRef.current = toggleFullscreen
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return
      if (!containerRef.current?.isConnected) return
      toggleRef.current()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])

  /** The toolbar's camera: Plotly's PNG export. It used to click Plotly's own
   *  download button, which went with the modebar, so it did nothing (2026-11-14). */
  const downloadPng = () => {
    const plot = containerRef.current?.querySelector<HTMLElement>(".js-plotly-plot")
    if (plot) void downloadChartPng(plot, `${symbol}_${interval}_${new Date().toISOString().slice(0, 10)}`)
  }

  // ── Save as default / Reset to factory default ─────────────────────────
  // Factory values live here so "reset" has something authoritative to return
  // to; "save as default" writes the current set to localStorage and it is
  // restored on the next mount.
  // The values themselves live in lib/chartExportSettings.ts, which the export
  // request and the report's contract test read too.
  const VP_FACTORY = vpFactorySettings()

  const applyVpSettings = (v: typeof VP_FACTORY) => {
    setVpBins(v.bins); setVpValueArea(v.valueArea); setVpOpacity(v.opacity)
    setVpRowMode(v.rowMode); setVpRowHeight(v.rowHeight); setVpTimePer(v.timePer)
    setVpMultiplier(v.multiplier); setVpMaxProfiles(v.maxProfiles)
    setVpOnExpansion(v.onExpansion); setVpPlots(v.plots)
    setVpShowStudy(v.showStudy); setVpShowPlotNames(v.showPlotNames)
    setVpShowInputNames(v.showInputNames); setVpLeftAxis(v.leftAxis)
  }

  useEffect(() => {
    // Corrupt or unavailable storage just means factory defaults.
    const saved = loadSavedVpSettings()
    if (saved) applyVpSettings(saved)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const vpPayload = () => ({
    bins: vpBins, valueArea: vpValueArea, opacity: vpOpacity,
    rowMode: vpRowMode, rowHeight: vpRowHeight, timePer: vpTimePer,
    multiplier: vpMultiplier, maxProfiles: vpMaxProfiles,
    onExpansion: vpOnExpansion, plots: vpPlots, showStudy: vpShowStudy,
    showPlotNames: vpShowPlotNames, showInputNames: vpShowInputNames,
    leftAxis: vpLeftAxis,
  })

  // -- Chart templates (upgrade plan, Feature 10): named setups saved on the server --
  const [templates, setTemplates] = useState<ChartTemplate[] | null>(null)
  const [templateName, setTemplateName] = useState("")
  const [templateNote, setTemplateNote] = useState("")
  const loadTemplates = () => api.listTemplates().then(setTemplates).catch(() => setTemplates([]))
  const studiesNow = (): Studies => ({
    vwap: vwapSwitch, swingLevels: swingLevelsOn, volumeProfile: vpOn, events: eventsOn,
    rsi2: osc.rsi2, stochrsi: osc.stochrsi, rsi13: osc.rsi13, mfi: osc.mfi, ...emaOn,
  })
  const templateAction = async (what: string, run: () => Promise<unknown>) => {
    try { await run(); setTemplateNote(what); await loadTemplates() }
    catch (e) { setTemplateNote((e as Error).message) }
    setTimeout(() => setTemplateNote(""), 3500)
  }
  const saveTemplate = () => {
    const name = templateName.trim()
    if (!name) { setTemplateNote("Type a name for the template first."); return }
    void templateAction(`Saved "${name}".`, () => api.saveTemplate(name, captureTemplate(studiesNow(), vpPayload())))
    setTemplateName("")
  }

  const saveVpDefaults = () => {
    const payload = vpPayload()
    try {
      localStorage.setItem(VP_STORE_KEY, JSON.stringify(payload))
      setVpSavedNote("Saved — these settings will load next time.")
    } catch {
      setVpSavedNote("Could not save (browser storage unavailable).")
    }
    setTimeout(() => setVpSavedNote(""), 3000)
  }

  const resetVpFactory = () => {
    try { localStorage.removeItem(VP_STORE_KEY) } catch { /* nothing to clear */ }
    applyVpSettings(VP_FACTORY)
    setVpSavedNote("Reset to factory defaults.")
    setTimeout(() => setVpSavedNote(""), 3000)
  }

  // ── What the chart is drawing with, for Export Report ──────────────────
  // Published on every change, so the report downloaded next is drawn with the
  // same oscillator rows and Volume Profile settings -- see
  // lib/chartExportSettings.ts. Left in place on unmount: switching to another
  // results tab and exporting from there still describes the chart as last seen.
  const publishChartSettings = useChartSettingsStore((s) => s.setSettings)
  useEffect(() => {
    publishChartSettings(buildChartSettings(osc, vpOn, {
      bins: vpBins, valueArea: vpValueArea, opacity: vpOpacity, rowMode: vpRowMode,
      rowHeight: vpRowHeight, timePer: vpTimePer, multiplier: vpMultiplier,
      maxProfiles: vpMaxProfiles, onExpansion: vpOnExpansion, plots: vpPlots,
      showStudy: vpShowStudy, showPlotNames: vpShowPlotNames,
      showInputNames: vpShowInputNames, leftAxis: vpLeftAxis,
    }, { on: volOn, length: volLength }))
  }, [publishChartSettings, osc, vpOn, volOn, volLength, vpBins, vpValueArea, vpOpacity, vpRowMode, vpRowHeight,
      vpTimePer, vpMultiplier, vpMaxProfiles, vpOnExpansion, vpPlots, vpShowStudy,
      vpShowPlotNames, vpShowInputNames, vpLeftAxis])

  const containerRef = useRef<HTMLDivElement>(null)
  const plotHostRef = useRef<HTMLDivElement>(null)
  // The plot's width in pixels, for laying swing titles out by their real
  // width. Read from the element as the chart renders, not kept in state: a
  // resize-driven re-render landing mid-drag dropped the shape being drawn.
  const plotWidthPx = plotHostRef.current?.clientWidth || 1000

  // Swing numbers and their HH / HL tags are spaced in price units from the price row's height at
  // the last draw; a resize alone left them sized for the old height, and a shorter row put every
  // tag on its number (14 Feb 2022 1m, 2026-12-13). Once Plotly has resized, draw again.
  const [, setSizeTick] = useState(0)
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    let redraw: ReturnType<typeof setTimeout> | undefined
    const ro = new ResizeObserver(() => {
      window.dispatchEvent(new Event("resize"))
      clearTimeout(redraw)
      redraw = setTimeout(() => setSizeTick((n) => n + 1), 300)
    })
    ro.observe(el)
    if (plotWrapRef.current) ro.observe(plotWrapRef.current)
    return () => { ro.disconnect(); clearTimeout(redraw) }
  }, [])

  // Tracks the user's current x-axis zoom (range-selector button, scroll
  // zoom, or pan), null meaning "no interaction yet, use the default 2-hour
  // window". Needed because the price y-axis range below must be computed
  // from whatever's actually visible on screen -- without this, the y-range
  // stayed permanently locked to the initial 2-hour window's price band, so
  // zooming/panning out (e.g. clicking "All") revealed candles priced
  // outside that band only as blank space: their x/y data was correct, they
  // were just plotted above/below the fixed, now-stale y-axis bounds.
  const [visibleRange, setVisibleRange] = useState<{ start: number; end: number } | null>(null)
  // A new run resets the view; a live update must not. Live polling hands over
  // a new `bars` array every 15 seconds, and keying on that array snapped the
  // chart back to its default window under anyone who had panned or zoomed.
  const runKey = chartRunKey(bars, interval)
  useEffect(() => setVisibleRange(null), [runKey])
  // A zoomed view at the newest candle follows new candles (lib/chartWindow followLiveEdge).
  const lastBarMs = bars.length ? new Date(bars[bars.length - 1].t).getTime() : 0
  const prevLastBarMs = useRef(lastBarMs)
  useEffect(() => {
    const prev = prevLastBarMs.current
    prevLastBarMs.current = lastBarMs
    setVisibleRange((v) => followLiveEdge(v, prev, lastBarMs))
  }, [lastBarMs])
  // Each wheel notch is its own relayout; rebuilding the chart for every one froze it
  // for seconds on 1m data. Plotly has already moved the axis, so the rebuild waits
  // for the burst to end (2026-11-20).
  const rangeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(rangeTimer.current), [])
  /** A price range the user dragged the chart to vertically; null = fit the window. */
  const [manualY, setManualY] = useState<[number, number] | null>(null)
  // The x range last drawn: tells a sideways pan from an up-or-down drag.
  const xRangeRef = useRef<string[] | undefined>(undefined)
  /** The fitted price range of the last draw, for telling a drag from a zoom. */
  const priceYRangeRef = useRef<[number, number] | undefined>(undefined)
  useEffect(() => { setManualY(null) }, [runKey])
  // Dollars per point for the cluster's plain-words story; the app's own contract table.
  const contractsQ = useQuery({ queryKey: ["contracts"], queryFn: api.contracts, staleTime: Infinity, enabled: clusterOn })
  const spec = contractsQ.data?.[symbol] as { point_value?: number; tick_size?: number; tick_value?: number } | undefined
  const perPoint = spec?.point_value ?? (spec?.tick_size && spec.tick_value ? spec.tick_value / spec.tick_size : 0)
  const compareQ = useQuery({
    queryKey: ["compare", chartStyle.compare, runKey],
    queryFn: () => fetchCompare!(chartStyle.compare!),
    enabled: !!fetchCompare && !!chartStyle.compare,
    refetchInterval: 60_000,
    retry: false,
  })

  /**
   * A rail button was pressed.
   *
   * Most tools just set the dragmode and stay lit until another is picked --
   * that is how a drawing tool behaves. Three do something else:
   *
   *   hline   adds a horizontal level immediately. There is no Plotly
   *           dragmode for "horizontal line", and asking the user to drag a
   *           perfectly level line by hand is the wrong tool for the job, so
   *           this drops one at the last close and leaves it draggable.
   *   text    pins a note. Plotly has no draw-text mode either; the label is
   *           an annotation, editable in place once placed.
   *   clear   removes the user's drawings, and returns the mouse to Pan so
   *           the chart is not left in a draw mode with nothing to erase.
   */
  /**
   * Undo the most recent drawing, whichever kind it was.
   *
   * Notes and shapes are separate Plotly collections with no shared ordering,
   * so "most recent" is decided by which list was last added to -- tracked in
   * lastDrawn rather than guessed from array lengths. Only shapes go on the
   * redo stack: an undone annotation carries text the user may have edited in
   * place, and restoring a stale copy of it would silently discard that edit.
   */
  const undoDrawing = () => {
    if (lastDrawn.current === "note" && userNotes.length) {
      setUserNotes((n) => n.slice(0, -1))
      if (userNotes.length === 1) lastDrawn.current = "shape"
      return
    }
    if (userShapes.length) {
      // A Fibonacci drawing is several lines and goes as one.
      const n = lastDrawingSize(userShapes)
      setRedoStack((r) => [...r, ...userShapes.slice(-n)])
      setUserShapes((s) => s.slice(0, -n))
      return
    }
    if (userNotes.length) setUserNotes((n) => n.slice(0, -1))
  }

  const redoDrawing = () => {
    if (!redoStack.length) return
    const n = lastDrawingSize(redoStack)
    setUserShapes((s) => [...s, ...redoStack.slice(-n)])
    setRedoStack((r) => r.slice(0, -n))
    lastDrawn.current = "shape"
  }

  /**
   * Zoom about the centre of the window on screen.
   *
   * Driven through visibleRange, the same state the range bar and a mouse pan
   * write, so every way of changing the window goes through one path and the
   * x-axis, the y-autoscale and the aggregation cannot disagree about which
   * window is showing. `factor` < 1 zooms in.
   */
  /** Zoom by `factor` (< 1 in) around `anchor` (ms; the middle when not given). */
  const zoomBy = (factor: number, anchor?: number) => {
    if (bars.length < 2) return
    const first = new Date(bars[0].t).getTime()
    const last = new Date(bars[bars.length - 1].t).getTime()
    const cur = visibleRange ?? { start: Math.max(first, last - defaultWindow), end: last }
    const span = cur.end - cur.start
    // Never past the data; zoom in down to about 3 candles. The step is the bars'
    // own interval: the average gap counts overnight breaks and stopped zoom early.
    const minSpan = Math.max(2, barStepMs(bars.map((b) => b.t)) * 3)
    const next = Math.min(Math.max(span * factor, minSpan), last - first || minSpan)
    // The point under the cursor stays where it is on screen.
    const at = anchor ?? (cur.start + cur.end) / 2
    const k = span > 0 ? (at - cur.start) / span : 0.5
    let start = at - next * k
    start = Math.max(first, Math.min(start, last - next))
    setVisibleRange({ start, end: start + next })
    setActiveRange(null)
  }
  const zoomRef = useRef(zoomBy)
  zoomRef.current = zoomBy
  // The wheel zooms time only, fitted in one redraw (2026-11-30): Plotly's own wheel zoom
  // scaled the price axis on every click and the fit then snapped it back -- the wobble.
  useEffect(() => {
    const host = plotHostRef.current
    if (!host) return
    let factor = 1, anchor: number | undefined, frame = 0
    const gate = newWheelGate()
    const wheel = (e: WheelEvent) => {
      if (!(e.target as Element | null)?.closest?.(".nsewdrag, .draglayer")) return
      e.preventDefault(); e.stopPropagation()
      // a light touchpad brush or a sideways swipe is no zoom (lib/wheelGate.ts)
      if (!passesWheel(gate, e.timeStamp, e.deltaX, e.deltaY, e.ctrlKey)) return
      const gd = host.querySelector(".js-plotly-plot") as unknown as
        { _fullLayout?: { xaxis?: { _offset: number; p2c: (v: number) => number } } } | null
      const xa = gd?._fullLayout?.xaxis
      if (xa) {
        // Plotly's time is the bar's clock read as UTC; the view (visibleRange) reads it as local time.
        const u = new Date(xa.p2c(e.clientX - host.getBoundingClientRect().left - xa._offset))
        anchor = new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds()).getTime()
      }
      factor *= Math.exp(e.deltaY * 0.0015)
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; zoomRef.current(factor, anchor); factor = 1 })
    }
    host.addEventListener("wheel", wheel, { passive: false, capture: true })
    return () => { host.removeEventListener("wheel", wheel, { capture: true }); cancelAnimationFrame(frame) }
  }, [])

  const pickTool = (t: ToolSpec) => {
    if (t.id === "clear") {
      setRedoStack([])
      setUserShapes([])
      setUserNotes([])
      setDrawTool("pan")
      setDragMode("pan")
      return
    }
    if (t.place) {
      // Armed, not placed: the next click on the chart puts it there.
      setDrawTool(t.id)
      setDragMode("pan")
      return
    }
    if (t.mode) {
      setDrawTool(t.id)
      setDragMode(t.mode as DragMode)
    }
  }

  /* ── Click-to-place: horizontal line and note ──────────────────────────
     A click (not a drag -- a drag still pans) on the price panel while one
     of the two is armed puts it at that point, then hands the mouse back to
     Pan. The pixel is turned into a price and a time by the price axes' own
     p2d, so log scale and the rangebreaks are honoured exactly as drawn. */
  const plotWrapRef = useRef<HTMLDivElement>(null)
  const pointerDownAt = useRef<{ x: number; y: number } | null>(null)

  /** The eraser: remove the drawing nearest the click (within 14px), then stay
   *  armed for the next one -- back to Pan once nothing is left. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const eraseAt = (px: number, py: number, xa: any, ya: any) => {
    const X = (v: unknown, ref?: string) =>
      ref === "paper" ? Number(v) * xa._length : xa.c2p(xa.d2c(v))
    const Y = (v: unknown, ref?: string) =>
      ref === "paper" ? (1 - Number(v)) * ya._length : ya.c2p(ya.d2c(v))
    const toSeg = (x0: number, y0: number, x1: number, y1: number) => {
      const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy
      const k = L ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0
      return Math.hypot(px - (x0 + k * dx), py - (y0 + k * dy))
    }
    let best: { kind: "shape" | "note"; i: number; d: number } | null = null
    userShapes.forEach((sh, i) => {
      const x0 = X(sh.x0, sh.xref), x1 = X(sh.x1, sh.xref), y0 = Y(sh.y0, sh.yref), y1 = Y(sh.y1, sh.yref)
      if (![x0, x1, y0, y1].every(Number.isFinite)) return
      const edge = Math.min(toSeg(x0, y0, x1, y0), toSeg(x1, y0, x1, y1), toSeg(x1, y1, x0, y1), toSeg(x0, y1, x0, y0))
      const inside = px >= Math.min(x0, x1) && px <= Math.max(x0, x1) && py >= Math.min(y0, y1) && py <= Math.max(y0, y1)
      // Inside a box is a hit, but a note or line right under the cursor wins.
      const d = sh.type === "line" ? toSeg(x0, y0, x1, y1) : inside ? Math.min(edge, 10) : edge
      if (!best || d < best.d) best = { kind: "shape", i, d }
    })
    userNotes.forEach((n, i) => {
      const x = X(n.x, n.xref), y = Y(n.y, n.yref)
      // the anchor, or the note's box above it (ay)
      const d = Math.min(Math.hypot(px - x, py - y), Math.hypot(px - x, py - (y + Number(n.ay ?? 0))))
      if (!best || d < best.d) best = { kind: "note", i, d }
    })
    const hit = best as { kind: "shape" | "note"; i: number; d: number } | null
    if (!hit || hit.d > 14) return
    if (hit.kind === "shape") {
      // shortcut: a Fibonacci drawing is several lines, and this removes the one
      // clicked; Undo removes a whole Fibonacci set.
      setUserShapes((s) => s.filter((_, j) => j !== hit.i))
    } else {
      setUserNotes((n) => n.filter((_, j) => j !== hit.i))
    }
    if (userShapes.length + userNotes.length <= 1) { setDrawTool("pan"); setDragMode("pan") }
  }

  const placeAt = (clientX: number, clientY: number) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gd = plotWrapRef.current?.querySelector(".js-plotly-plot") as any
    const xa = gd?._fullLayout?.xaxis, ya = gd?._fullLayout?.yaxis
    if (!xa || !ya) return
    const rect = (gd as HTMLElement).getBoundingClientRect()
    const px = clientX - rect.left - xa._offset
    const py = clientY - rect.top - ya._offset
    // Only on the price panel: a click on an oscillator row is not a price.
    if (px < 0 || px > xa._length || py < 0 || py > ya._length) return
    if (drawTool === "erase") { eraseAt(px, py, xa, ya); return }
    const price = Number(ya.p2d(py))
    if (!Number.isFinite(price)) return
    if (drawTool === "hline") {
      setUserShapes((sh) => [...sh, {
        type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: price, y1: price,
        line: { color: "#38bdf8", width: 1.5, dash: "dot" },
        label: { text: price.toFixed(2), textposition: "end", font: { color: "#38bdf8", size: 10 } },
        editable: true,
      } as Partial<Shape>])
      lastDrawn.current = "shape"
      setRedoStack([])
    } else if (drawTool === "text") {
      const text = window.prompt("Note text", "Note")
      if (text == null || !text.trim()) return      // cancelled: stay armed
      setUserNotes((n) => [...n, {
        x: xa.p2d(px), y: price, xref: "x", yref: "y",
        text: text.trim(), showarrow: true, arrowhead: 2, ax: 0, ay: -30,
        font: { color: "#38bdf8", size: 11 },
        bgcolor: "rgba(15,23,42,0.85)", bordercolor: "#38bdf8", borderwidth: 1,
        captureevents: true,
      } as Partial<Annotations>])
      lastDrawn.current = "note"
    } else {
      return
    }
    setDrawTool("pan")
    setDragMode("pan")
  }

  /* Escape puts the mouse back to Pan from any tool. */
  useEffect(() => {
    if (drawTool === "pan") return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setDrawTool("pan"); setDragMode("pan") }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [drawTool])

  const activeTool = TOOLS.find((t) => t.id === drawTool)

  const handleRelayout = (ev: PlotRelayoutEvent) => {
    const e = ev as unknown as Record<string, unknown>

    /* A shape was drawn, dragged or erased.
       Plotly hands back the WHOLE shapes array, which is the chart's own
       study shapes followed by the user's. Everything past the built-in
       count is the user's, so slicing there keeps their drawings without
       ever copying a VWAP band or a value-area rectangle into user state --
       which would duplicate it on the next render and make it un-erasable.

       ONLY WHEN IT ACTUALLY CHANGED. Plotly includes `shapes` on relayouts
       that have nothing to do with drawing -- a pan recomputes every
       paper-referenced shape and reports the lot. Setting state
       unconditionally there queued a re-render mid-drag on every pointer
       move, and the chart stopped panning: e2e's "dragging the chart still
       pans it" caught exactly that. Comparing first makes a pan a no-op here
       while a real edit still lands. */
    if (Array.isArray(e.shapes)) {
      // `editable` is stamped on here rather than via a global `edits` config,
      // so a drawing can be dragged and reshaped afterwards while the chart's
      // own study shapes stay fixed -- see the config block for why that
      // distinction matters to panning.
      let next = (e.shapes as Partial<Shape>[])
        .slice(builtInShapeCount.current)
        .map((sh) => ({ ...sh, editable: true }) as Partial<Shape>)
      // Fibonacci, channel, measure and arrow all draw a plain line; it
      // becomes the real drawing here, once, as the drag ends.
      const drawn = next[next.length - 1]
      if (["fib", "channel", "measure", "arrow"].includes(drawTool)
          && next.length === userShapes.length + 1 && drawn?.type === "line" && !drawn.name) {
        const rest = next.slice(0, -1)
        const id = Date.now()
        if (drawTool === "fib") {
          next = [...rest, ...((fibShapes(drawn, id, bars[bars.length - 1]?.t) ?? []) as Partial<Shape>[])]
        } else if (drawTool === "channel") {
          next = [...rest, ...((channelShapes(drawn, bars, id) ?? []) as Partial<Shape>[])]
        } else if (drawTool === "measure") {
          const m = measureShape(drawn, bars.map((b) => b.t))
          next = m ? [...rest, m as Partial<Shape>] : rest
        } else {
          const arrow = arrowNote(drawn)
          next = rest
          if (arrow) {
            setUserNotes((n) => [...n, arrow as Partial<Annotations>])
            lastDrawn.current = "note"
          }
        }
      }
      if (JSON.stringify(next) !== JSON.stringify(userShapes)) setUserShapes(next)
    }
    /* A note was moved or its text edited. Same slice, same guard. */
    if (Array.isArray(e.annotations)) {
      const next = (e.annotations as Partial<Annotations>[]).slice(builtInNoteCount.current)
      if (JSON.stringify(next) !== JSON.stringify(userNotes)) setUserNotes(next)
    }

    if (e["xaxis.autorange"]) {
      clearTimeout(rangeTimer.current)
      if (!bars.length) return
      setVisibleRange({ start: new Date(bars[0].t).getTime(), end: new Date(bars[bars.length - 1].t).getTime() })
      setActiveRange("All")     // autorange IS the whole range
      return
    }
    // Dragged up or down on purpose: keep the price scale where it was left.
    // It snapped back to the fitted range on release, so the chart jumped
    // (2026-11-14). A wheel zoom changes the span and a sideways drag barely
    // moves it -- both keep the automatic scale. "auto" / reset give it back.
    const y0 = e["yaxis.range[0]"], y1 = e["yaxis.range[1]"]
    // A sideways pan or a zoom refits the price scale, even when the hand drifted up or down:
    // taking that drift as "keep the scale here" froze it, and the next zoom squashed the
    // candles into a strip (2026-11-30). Only a drag that is up or down alone keeps it.
    const nx0 = e["xaxis.range[0]"], nx1 = e["xaxis.range[1]"]
    const px = xRangeRef.current
    const xMoved = typeof nx0 === "string" && typeof nx1 === "string" && !!px && (() => {
      const [a0, a1] = px.map((v) => new Date(v).getTime()), b0 = new Date(nx0).getTime(), b1 = new Date(nx1).getTime()
      return Math.abs(b0 - a0) > (a1 - a0) * 0.02 || Math.abs(b1 - a1) > (a1 - a0) * 0.02
    })()
    if (xMoved) setManualY(null)
    else if (typeof y0 === "number" && typeof y1 === "number" && !logScale && priceYRangeRef.current) {
      const [c0, c1] = manualY ?? priceYRangeRef.current
      const span = c1 - c0
      // Moved OR stretched on the price axis alone: kept, and the swing numbers / tags are
      // spaced for it. A stretch was not kept, so they were spaced for the old range and sat
      // on the candles and on each other (2026-12-10).
      if (Math.abs(y0 - c0) > span * 0.03 || Math.abs(y1 - c1) > span * 0.03) setManualY([y0, y1])
    }
    const r0 = e["xaxis.range[0]"]
    const r1 = e["xaxis.range[1]"]
    if (typeof r0 === "string" && typeof r1 === "string") {
      const range = { start: new Date(r0).getTime(), end: new Date(r1).getTime() }
      clearTimeout(rangeTimer.current)
      rangeTimer.current = setTimeout(() => {
        setVisibleRange(range)
        // Dragged or zoomed by hand: whatever preset was lit no longer
        // describes what is on screen, so nothing is lit.
        setActiveRange(null)
      }, 180)
    }
  }

  const t = bars.map((b) => b.t)
  // Each study's own settings (Studies panel, 2026-11-27). At the standard lengths the
  // server's series is drawn; a changed length is worked out here (lib/oscCalc.ts).
  const ss = useStudySettings((st) => st.s)
  const emaShown = Object.fromEntries(EMA_KEYS.map((k) => [k, emaOn[k] && visibleOn(visBy[k] ?? DEFAULT_VISIBILITY, interval)])) as Record<EmaKey, boolean>
  const emaLines = useMemo(() => Object.fromEntries(EMA_KEYS.map((k) => [k, emaLine(bars, ss[k], indicators[k], Number(k.slice(3)))])) as Record<EmaKey, (number | null)[]>,
                           [bars, indicators, ss])
  const D = DEFAULT_STUDY_SETTINGS
  const osc2 = useMemo(() => {
    const close = bars.map((b) => b.c)
    const st = ss.stochrsi, sd = D.stochrsi
    const stoch = st.rsiLength === sd.rsiLength && st.kPeriod === sd.kPeriod && st.dPeriod === sd.dPeriod && st.slowing === sd.slowing
      ? { k: indicators.stochrsi_k, d: indicators.stochrsi_d }
      : calcStochRsi(close, st.rsiLength, st.kPeriod, st.dPeriod, st.slowing)
    return {
      // The server's series at the standard length on the close; any other source or length here.
      rsi2: ss.rsi2.length === D.rsi2.length && ss.rsi2.source === "close" ? indicators.rsi2 : calcRsi(bars.map(pickSource(ss.rsi2.source)), ss.rsi2.length),
      rsi13: ss.rsi13.length === D.rsi13.length && ss.rsi13.source === "close" ? indicators.rsi13 : calcRsi(bars.map(pickSource(ss.rsi13.source)), ss.rsi13.length),
      mfi: ss.mfi.length === D.mfi.length ? (indicators.mfi ?? [])
        : (bars.some((b) => b.v) ? calcMfi(bars.map((b) => ({ ...b, v: b.v ?? 0 })), ss.mfi.length) : []),
      stochK: stoch.k, stochD: stoch.d,
    }
  }, [bars, indicators, ss.rsi2.length, ss.rsi13.length, ss.rsi2.source, ss.rsi13.source, ss.mfi.length, ss.stochrsi]) // eslint-disable-line react-hooks/exhaustive-deps
  const zzDev = { d10: useConfigStore((c) => c.zigzagDev10), d3: useConfigStore((c) => c.zigzagDev3), d1: useConfigStore((c) => c.zigzagDev1) }
  const oscLevels = (row: OscKey) => ({ overbought: ss[row].overbought, oversold: ss[row].oversold })
  const oscTitle = (row: OscKey) => row === "stochrsi"
    ? `StochRSI (${ss.stochrsi.rsiLength}, ${ss.stochrsi.overbought}, ${ss.stochrsi.oversold}, WILDERS, CLOSE, ${ss.stochrsi.kPeriod}, ${ss.stochrsi.dPeriod}, ${ss.stochrsi.slowing}, SIMPLE)`
    : row === "mfi" ? `MoneyFlowIndex (${ss.mfi.oversold}, ${ss.mfi.overbought}, ${ss.mfi.length}, 1)`
    : `RSI (${ss[row].length}, ${ss[row].overbought}, ${ss[row].oversold}, CLOSE, WILDERS)`
  const defaultWindow = defaultWindowMs(t)
  // The span on screen (the default view, or the user's zoom), for the axis ticks below.
  const aggregationDefault = defaultAggregationSpanMs(t)
  const displayWindowMs = (() => {
    if (bars.length < 2) return aggregationDefault
    const first = new Date(bars[0].t).getTime()
    const last = new Date(bars[bars.length - 1].t).getTime()
    if (visibleRange) {
      return Math.max(1, Math.min(last, visibleRange.end) - Math.max(first, visibleRange.start))
    }
    return Math.min(aggregationDefault, last - first || aggregationDefault)
  })()
  // Every real candle is drawn at every zoom, as thinkorswim does. Merging them into
  // 2m / 3m display candles when zoomed out made 1m look as if it skipped minutes (2026-12-11).
  const candleBars = bars
  // Merged candles start on their own grid, so the first one can begin before
  // the first bar (09:10 for bars from 09:30). The window has to start at the
  // first DRAWN candle, or that candle is half cut and anything on it (the
  // "Swing A starts" tag) is outside the axis and hidden (2026-11-12).
  const firstBarMs = bars.length ? new Date(bars[0].t).getTime() : 0
  const firstDrawnMs = candleBars.length ? Math.min(new Date(candleBars[0].t).getTime(), firstBarMs) : firstBarMs
  const tShown = candleBars.length && firstDrawnMs < firstBarMs ? [candleBars[0].t, ...t] : t
  // Dragged to the first bar: start at the first drawn candle and keep the width -- moving only
  // the start shrank every pan into the edge, down to two candles (user, 2026-11-30).
  const viewShown = visibleRange && visibleRange.start <= firstBarMs
    ? { start: firstDrawnMs, end: Math.max(visibleRange.end, firstDrawnMs + (visibleRange.end - visibleRange.start)) }
    : visibleRange
  // Where a time lands across the plot, 0 (left edge) to 1 (right edge). On
  // screen the overnight gap is hidden and the drawn candles sit evenly, so
  // position is counted in candles, not clock time: by the clock, a window
  // starting in the gap put titles and tags past the edge (2026-11-12).
  // The plot's real width from the last draw (axis margins and legend
  // excluded); the host width less a guess left titles a few pixels over.
  const plotAreaPx = (() => {
    const gd = plotHostRef.current?.querySelector(".js-plotly-plot") as
      (HTMLElement & { _fullLayout?: { xaxis?: { _length?: number } } }) | null
    const len = gd?._fullLayout?.xaxis?._length
    return typeof len === "number" && len > 100 ? len : Math.max(200, plotWidthPx - 90)
  })()
  const drawnMs = candleBars.map((b) => new Date(b.t).getTime())
  const candlesBefore = (ms: number) => {
    let lo = 0, hi = drawnMs.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (drawnMs[mid] < ms) lo = mid + 1; else hi = mid }
    return lo
  }
  // The edge of the DRAWN candle a swing point sits on. A merged candle can
  // reach past the point's own price; the number's circle starts from this
  // edge so it never covers the candle (the dot stays at the exact price).
  const drawnCandleAt = new Map(candleBars.map((b) => [b.t, b]))
  const drawnTimes = candleBars.map((b) => b.t)
  const drawnEdge = (pt: { t: string; type: string; price: number }) => {
    const cb = drawnCandleAt.get(onDisplayCandle([pt.t], drawnTimes)[0])
    return pt.type === "H" ? Math.max(pt.price, cb?.h ?? pt.price) : Math.min(pt.price, cb?.l ?? pt.price)
  }
  // Once per render: barStepMs reads only the first 60 bars, but mapping every candle on
  // each call made the tags and swing titles quadratic in the bar count.
  const candleStepMs = Math.max(1, barStepMs(candleBars.slice(0, 60).map((b) => b.t)))
  const screenFraction = (ms: number, win: [number, number] | undefined): number | null => {
    if (!win || !drawnMs.length) return null
    const a = candlesBefore(win[0])
    const lastInWin = candlesBefore(win[1] + 1) - 1
    const padBars = win[1] > drawnMs[drawnMs.length - 1] ? Math.round((win[1] - drawnMs[drawnMs.length - 1]) / candleStepMs) : 0
    const span = Math.max(1, lastInWin - a + padBars + 0.5)
    return (candlesBefore(ms) - a + 0.25) / span
  }

  // Drawn only near the screen: one screen-width either side of the visible window, so a drag
  // still shows them and the rest appears once the view settles. Every swing box, title, number
  // and tag of a whole run at once made each drag step freeze ~0.8 s (2 days of 1m: 831 labels,
  // 288 boxes; 2026-12-10).
  const nearWin = (() => {
    const w = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    return w ? [w[0] - (w[1] - w[0]), w[1] + (w[1] - w[0])] as const : null
  })()
  const nearShown = (from: string | number, to: string | number = from) => {
    if (!nearWin) return true
    const a = typeof from === "number" ? from : new Date(from).getTime()
    const b = typeof to === "number" ? to : new Date(to).getTime()
    return b >= nearWin[0] && a <= nearWin[1]
  }

  // Row layout is built dynamically: price is always row 1, then one row per
  // oscillator switched on, in the order RSI(2) / StochRSI / RSI(13) / MFI. Axis
  // suffixes are assigned by position, so a row below one that is switched off
  // moves up a slot. See lib/oscillatorStudies.ts.
  // Each one's Visibility tab can keep it off this timeframe (2026-12-18).
  const oscillatorRows = activeOscillatorRows(Object.fromEntries(Object.entries(osc).map(([k, on]) => [k, on && visibleOn(visBy[k] ?? DEFAULT_VISIBILITY, interval)])) as OscToggles)
  // A dataset with no volume gets no row: there would be nothing to draw in it.
  const volRow = volOn && bars.some((b) => (b.v ?? 0) > 0)
  const deltaRow = deltaOn && (indicators.delta ?? []).some((v) => v != null)
  const cvdRow = cvdOn && (indicators.cvd ?? []).some((v) => v != null)
  // Sir's CVD Cluster brings its own CVD, counted once a day: the CVD study restarts three times.
  const clusterRow = clusterOn && (indicators.delta ?? []).some((v) => v != null)
  const indicatorRows: (OscRowKey | "vol" | "delta" | "cvd" | "clustercvd")[] = [
    ...oscillatorRows, ...(volRow ? ["vol" as const] : []),
    ...(deltaRow ? ["delta" as const] : []), ...(cvdRow ? ["cvd" as const] : []),
    ...(clusterRow ? ["clustercvd" as const] : []),
  ]
  const totalRows = 1 + indicatorRows.length
  const axisSuffix = ["", "2", "3", "4", "5", "6", "7", "8", "9"].slice(0, totalRows)
  const rowIndexOf = (name: (typeof indicatorRows)[number]) => 1 + indicatorRows.indexOf(name)
  const suffixOf = (name: (typeof indicatorRows)[number]) => axisSuffix[rowIndexOf(name)]

  // Price panel stays the dominant focus; the rest splits evenly across the
  // active indicator rows.
  //
  // Raised 0.55 -> 0.62 (candles read as too compact against the three
  // indicator rows). These are SHARES of the plotting area, so on their own a
  // bigger price share can only shrink the indicator rows. Their absolute
  // height is clawed back from three places that all freed real estate:
  // tighter inter-row spacing (0.05 -> 0.035), the range-selector no longer
  // occupying a margin row of its own, and swing headers capped at two
  // stacked rows instead of climbing to five.
  //
  // Raised again 0.62 -> 0.68 on a follow-up pass, with row spacing tightened
  // 0.035 -> 0.028 to keep the indicator rows off the floor. Measured at a
  // 683px container across the three passes:
  //
  //   price panel      221px -> 312px -> 350px   (+58% overall)
  //   each indicator    60px ->  64px ->  55px
  //
  // 55px still shows an RSI trace against its 0/50/100 gridlines, which is
  // what those rows are for. Going further starts costing legibility rather
  // than whitespace, so this is the last increase without a taller container.
  //
  // Total height is deliberately NOT increased -- see the minHeight note on
  // the wrapper div; forcing this taller than the parent Card clips the
  // bottom rows off entirely rather than shrinking them.
  // 0.52 on 2026-11-10, against sir's thinkorswim layout: the 0.68 left each
  // indicator too short to read, which is the "too small" reported then.
  const PRICE_WEIGHT = 0.52
  const ROW_SPACING = 0.028
  // With every oscillator off, price takes the whole chart instead of dividing
  // the indicator share by zero rows.
  // A folded row keeps a slim bar for its label; the space it gives up goes to the others.
  const isFolded = (name: string) => foldedRows.includes(name)
  const FOLDED_WEIGHT = 0.035
  // A dragged size wins over the default; weights are relative, so the rest share what is left.
  const rowWeightList = oscillatorRowHeights(indicatorRows.length, PRICE_WEIGHT)
    .map((h, k) => (k === 0 ? rowWeights.price ?? h : isFolded(indicatorRows[k - 1]) ? FOLDED_WEIGHT : rowWeights[indicatorRows[k - 1]] ?? h))
  // Price keeps at least 35% of the chart, however the rows were dragged (user, 2026-11-30:
  // a squashed price row read as the chart breaking).
  {
    const others = rowWeightList.slice(1).reduce((a, b) => a + b, 0)
    if (others > 0) rowWeightList[0] = Math.max(rowWeightList[0], (others * 0.35) / 0.65)
  }
  const domains = rowDomains(rowWeightList, ROW_SPACING)

  // The x-axis only shows a date label where the visible range crosses a day
  // boundary (Plotly's default date-axis behavior) -- when zoomed into a

  const data: Data[] = []
  const shapes: Partial<Shape>[] = []
  // Extended hours tinted, as thinkorswim does; across every row.
  if (chartStyle.shadeExtended) {
    for (const [a, b] of extendedHoursSpans(t, barStepMs(t), zoneOffset)) {
      shapes.push({ type: "rect", xref: "x", yref: "paper", x0: a, x1: b, y0: 0, y1: 1,
                    fillcolor: "rgba(148,163,184,0.07)", line: { width: 0 }, layer: "below" } as Partial<Shape>)
    }
  }

  // Chart settings, Canvas and Scales and lines (2026-12-18).
  const gridV = chartStyle.gridMode === "both" || chartStyle.gridMode === "vert"
  const gridH = chartStyle.gridMode === "both" || chartStyle.gridMode === "horz"
  /** The time scale's format: the date as chosen, 12 or 24 hours, the day of the week. */
  const timeTicks = (kind: "time" | "date" | "year") => {
    const day = chartStyle.dayOfWeek ? "%a " : ""
    const date = { auto: kind === "year" ? "%b %d, %Y" : "%b %d", dmy: kind === "year" ? "%d %b %Y" : "%d %b", mdy: kind === "year" ? "%b %d, %Y" : "%b %d", iso: kind === "year" ? "%Y-%m-%d" : "%m-%d" }[chartStyle.dateFormat]
    if (kind !== "time") return day + date
    return day + (chartStyle.hours12 ? "%I:%M %p" : "%H:%M")
  }
  /* Price alerts for THIS instrument, drawn as dashed levels across the plot.
     Filtered by symbol so an ES alert does not appear on an NQ chart. Amber
     rather than the drawing rail's blue: an alert is the chart telling the
     user something, not something the user drew. */
  const alertShapes: Partial<Shape>[] = alerts
    .filter((a) => chartStyle.alertLines && (!symbol || a.symbol === symbol))
    .map((a) => ({
      type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: a.price, y1: a.price,
      line: { color: chartStyle.alertColor ?? "#f59e0b", width: 1, dash: "dash" },
      layer: "above",
    } as Partial<Shape>))
  const annotations: Partial<Annotations>[] = []
  // Economic releases (Feature 8): a dotted line at each high or medium event inside the
  // bars, labelled at the top. Amber for high, sky for medium: two clearly different hues.
  if (eventsOn && t.length > 1) {
    for (const m of chartMarks(econEvents, t[0], t[t.length - 1]).filter((m) => m.impact === "high" || ss.events.medium)) {
      const color = m.impact === "high" ? "#f59e0b" : "#38bdf8"
      shapes.push({ type: "line", xref: "x", yref: "paper", x0: m.at, x1: m.at, y0: 0, y1: 1,
                    line: { color, width: 1.2, dash: "dot" }, layer: "below" } as Partial<Shape>)
      annotations.push({ x: m.at, xref: "x", y: 1, yref: "paper", yanchor: "bottom", showarrow: false,
                         text: m.label, font: { size: 10, color }, hovertext: m.titles.join("<br>") } as Partial<Annotations>)
    }
  }
  // The swing-level boxes, drawn last so no swing tag or circle sits on top of them.
  const levelBoxes: Partial<Annotations>[] = []

  // ── Row 1: Candlestick (9-min display bars) + EMA9/21 (still per-minute) ──
  // The Style menu's chart type. Only the drawing changes: every study and
  // the hover box keep reading the real bars.
  const priceBars = chartStyle.type === "heikin" ? heikinAshi(candleBars)
    : chartStyle.type === "renko" ? renkoBricks(bars, chartStyle.renkoBrick ?? autoRenkoBrick(bars))
    : candleBars
  if (chartStyle.type === "line") {
    data.push({ type: "scatter", mode: "lines", x: candleBars.map((b) => b.t), y: candleBars.map((b) => b.c),
                name: "Price", showlegend: false, line: { color: chartStyle.up, width: 1.6 },
                xaxis: "x", yaxis: "y" } as unknown as Data)
  } else {
    // Body (hollow when switched off), and borders with wicks when Chart settings gives them their own colour.
    const fill = (c: string) => (chartStyle.body ? c : "rgba(0,0,0,0)")
    const candles = (part: OHLCVRecord[], name: string, force?: "up" | "down") => {
      const upLine = chartStyle.borderUp ?? chartStyle.up, downLine = chartStyle.borderDown ?? chartStyle.down
      // Coloured by the previous close: each half is drawn in one colour whatever its own open.
      const inc = force === "down" ? { line: { color: downLine, width: 1.3 }, fillcolor: fill(chartStyle.down) } : { line: { color: upLine, width: 1.3 }, fillcolor: fill(chartStyle.up) }
      const dec = force === "up" ? { line: { color: upLine, width: 1.3 }, fillcolor: fill(chartStyle.up) } : { line: { color: downLine, width: 1.3 }, fillcolor: fill(chartStyle.down) }
      data.push({
        type: chartStyle.type === "bars" ? "ohlc" : "candlestick",
        x: part.map((b) => b.t), open: part.map((b) => b.o), high: part.map((b) => b.h),
        low: part.map((b) => b.l), close: part.map((b) => b.c),
        name, showlegend: false, increasing: inc, decreasing: dec, xaxis: "x", yaxis: "y",
      } as unknown as Data)
    }
    if (chartStyle.prevClose && priceBars.length > 1) {
      const rising = (i: number) => i === 0 ? priceBars[0].c >= priceBars[0].o : priceBars[i].c >= priceBars[i - 1].c
      candles(priceBars.filter((_, i) => rising(i)), "Price", "up")
      candles(priceBars.filter((_, i) => !rising(i)), "Price falling", "down")
    } else candles(priceBars, "Price")
  }

  // EMA lines kept thinner than the candles (1.0 vs 1.7) so candlesticks
  // stay the primary price representation, but clearly visible in their
  // own right rather than faded out. EMA 21 removed on request (2026-10-28);
  // the API still sends it, nothing draws it.
  // Each drawn as its own Inputs / Style / Visibility say (2026-12-18); at the defaults, exactly as before.
  // EMA 20 and 50 skipped when an older response has no such series.
  for (const k of EMA_KEYS) {
    const set = ss[k], y = emaLines[k]
    if (!emaShown[k] || !y.some((v) => v != null)) continue
    data.push({ type: "scatter", mode: "lines", x: t, y, name: `EMA${k.slice(3)}`,
      line: { color: set.color, width: set.width, dash: set.dash }, opacity: set.opacity / 100, xaxis: "x", yaxis: "y" } as unknown as Data)
    const last = lastReading(y)
    if (set.priceLabel && last != null) {
      annotations.push({ x: 1, xref: "paper", xanchor: "left", y: last, yref: "y", yanchor: "middle", showarrow: false,
                         text: last.toFixed(set.precision < 0 ? 2 : set.precision), font: { size: 10, color: "#0b0c10" }, bgcolor: set.color, borderpad: 2 } as Partial<Annotations>)
    }
  }

  // ── Session VWAP ±2σ ──────────────────────────────────────────────────
  // Magenta: distinct from EMA9 orange, both ZigZags (yellow /
  // sky blue) and every SWING_COLORS entry.
  //
  // The bands are drawn first so the VWAP line sits on top of them, and the
  // upper band fills down to the lower one via fill:"tonexty" -- which
  // requires the two to be adjacent traces in this order.
  //
  // A dataset with no volume serialises these as all-null, so the guard is on
  // the DATA, not just the prop: an explicit showVwap can't force a line that
  // has nothing behind it.
  const vwapHasData = (indicators.vwap ?? []).some((v) => v != null)
  // Offset and the band mode applied once; every band below is built from these two (lib/vwapSeries.ts).
  const vw = vwapSeries(indicators.vwap ?? [], indicators.vwap_upper ?? [], vwapSet)
  const vwapDp = vwapSet.precision < 0 ? 2 : vwapSet.precision
  const vwapUnit = vwapSet.bandMode === "pct" ? "%" : "σ"
  // The last reading of each band, captured from the arrays the traces are
  // actually built from. The Legend menu prints these; recomputing them there
  // would be a second copy of the sigma maths, free to drift from this one.
  const bandsNow: { level: number; upper: number | null; lower: number | null; colors: { upper: string; lower: string } }[] = []
  if (vwapOn && vwapHasData) {
    // Rebuild each band at the user's multiplier. devDn is stored negative,
    // matching the reference dialog's "num dev dn = -2.0" convention, so it is
    // added rather than subtracted.
    const base = vw.mid
    const shipped = vw.upper2
    const atDev = (mult: number) =>
      base.map((v, i) => {
        const u = shipped[i]
        if (v == null || u == null) return null
        return v + mult * ((u - v) / 2)
      })

    const hover = (label: string) => `<b>${label}</b>: %{y:.${vwapDp}f}<extra></extra>`
    // TradingView's Background: each band pair shaded, the lower line filling up to its upper.
    const fill = vwapSet.fill ? { fill: "tonexty", fillcolor: `${vwapSet.fillColor}${Math.round(Math.min(100, Math.max(0, vwapSet.fillOpacity)) * 2.55).toString(16).padStart(2, "0")}` } : {}
    const tag = (y: number | null, color: string) => {
      if (vwapSet.priceLabel && y != null) annotations.push({ x: 1, xref: "paper", xanchor: "left", y, yref: "y", yanchor: "middle", showarrow: false,
        text: y.toFixed(vwapDp), font: { size: 10, color: "#0b0c10" }, bgcolor: color, borderpad: 2 } as Partial<Annotations>)
    }
    // One pair per selected level. +/-2 keeps the colours the settings panel edits.
    for (const level of vwapLevels) {
      const upper = atDev(level)
      const lower = atDev(-level)
      const colors = level === 2
        ? { upper: vwapStyle.upper.color, lower: vwapStyle.lower.color }
        : vwapLevelColors(level)
      bandsNow.push({ level, upper: lastReading(upper), lower: lastReading(lower), colors })
      tag(lastReading(upper), colors.upper); tag(lastReading(lower), colors.lower)
      data.push(
        { type: "scatter", mode: "lines", x: t, y: upper, name: "UpperBand",
          line: { color: colors.upper, width: vwapStyle.upper.width, dash: vwapStyle.upper.dash },
          hovertemplate: hover("UpperBand"),
          legendgroup: "vwap", xaxis: "x", yaxis: "y" } as unknown as Data,
        { type: "scatter", mode: "lines", x: t, y: lower, name: "LowerBand",
          line: { color: colors.lower, width: vwapStyle.lower.width, dash: vwapStyle.lower.dash }, ...fill,
          hovertemplate: hover("LowerBand"),
          legendgroup: "vwap", xaxis: "x", yaxis: "y" } as unknown as Data,
      )
    }
    data.push(
      { type: "scatter", mode: "lines", x: t, y: vw.mid, name: "VWAP",
        line: { color: vwapStyle.vwap.color, width: vwapStyle.vwap.width,
                dash: vwapStyle.vwap.dash },
        hovertemplate: hover("VWAP"),
        legendgroup: "vwap", xaxis: "x", yaxis: "y" } as unknown as Data,
    )
    tag(lastReading(vw.mid), vwapStyle.vwap.color)
  }

  // Bollinger Bands were here until 2026-11-27, removed at sir's request.

  // ── Volume Profile ────────────────────────────────────────────────────
  // Drawn on its own x-axis (xaxis9) that OVERLAYS the price row rather than
  // taking a subplot column of its own. A column would cost ~15% of the chart
  // width permanently and force the three indicator rows to shrink to match,
  // or they would misalign with the candles above them. Overlaying keeps the
  // full price width and is what TradingView and thinkorswim do.
  //
  // The overlay axis is reversed, so bars grow leftward from the right edge
  // and stay out of the way of recent price action. It is capped at a third of
  // a quarter of the plot so the histogram cannot swamp the candles behind it.
  // Local recomputation, so bins / value-area% / opacity all redraw instantly.
  // Falls back to the server's profile only to decide whether volume exists at
  // all; with no volume both produce nothing.
  // Whole chart, or only the candles on screen, between two times, or from an anchor on (2026-12-22).
  const vpEndMs = visibleRange ? visibleRange.end : (bars.length ? new Date(bars[bars.length - 1].t).getTime() : 0)
  const vpFollow = vpTimePer === "CHART" && ss.vp.range === "visible"
  const vpViewStart = vpFollow ? (visibleRange ? visibleRange.start : vpEndMs - defaultWindow) : 0, vpViewEnd = vpFollow ? vpEndMs : 0
  const vpBars = useMemo(() => vpTimePer !== "CHART" ? bars : rangeBars(bars, ss.vp, vpViewEnd ? { start: vpViewStart, end: vpViewEnd } : null, zoneOffset),
    [bars, vpTimePer, ss.vp, vpViewStart, vpViewEnd, zoneOffset])
  const vpSlices = useMemo(
    () => computeVolumeProfiles(vpBars, {
      timePer: vpTimePer, multiplier: vpMultiplier, maxProfiles: vpMaxProfiles,
      rowMode: vpRowMode, customRowHeight: vpRowHeight,
      bins: vpBins, valueAreaPct: vpValueArea / 100,
      dayStart: ss.vp.dayStart, etOffsetMin: zoneOffset, withUp: ss.vp.volume !== "total",
    }),
    [vpBars, vpTimePer, vpMultiplier, vpMaxProfiles, vpRowMode, vpRowHeight,
     vpBins, vpValueArea, ss.vp.dayStart, ss.vp.volume, zoneOffset],
  )
  // The right-hand overlay only makes sense for a single whole-chart profile.
  // Per-session profiles are anchored in time instead, each inside its own
  // session's x-range, which is the only way several of them can coexist.
  // A fixed or anchored one covers part of the chart: it is drawn over its own candles too.
  const vpSingle = vpTimePer === "CHART" && (ss.vp.range === "all" || vpFollow) && vpSlices.length === 1
  // Worked out on Eastern times (sessions open on the Eastern clock), then moved to the chart's zone.
  const compositeSessions = useMemo(
    () => compositeOn && compositeBars
      ? shiftTimes(compositeBySession(compositeBars, compositeOpen, COMPOSITE_ROWS, COMPOSITE_VALUE_AREA, compositeOptions(ss.composite)), zoneOffset) : [],
    [compositeOn, compositeBars, compositeOpen, zoneOffset, ss.composite],
  )
  const vpLocal = vpSlices.length ? vpSlices[vpSlices.length - 1].profile
                                  : { prices: [], volumes: [], poc: null, val: null,
                                      vah: null, binSize: null }
  const vpVisible = vpHere && vpShowStudy && vpSingle && vpOnExpansion && vpLocal.prices.length > 0
  // TradingView's look (2026-12-20): Volume Total / Up-Down / Delta, colours, placement, width, values, extend.
  const vpLook: VpLook & { extendTo?: string; boxColor?: string } = {
    volume: ss.vp.volume, totalColor: ss.vp.totalColor, upColor: ss.vp.upColor, downColor: ss.vp.downColor,
    vaUpColor: ss.vp.vaUpColor, vaDownColor: ss.vp.vaDownColor, placement: ss.vp.placement, widthPct: ss.vp.widthPct, values: ss.vp.values,
    extend: { poc: ss.vp.extendPoc, vah: ss.vp.extendVah, val: ss.vp.extendVal }, extendTo: bars.length ? bars[bars.length - 1].t : undefined,
    boxColor: ss.vp.box ? ss.vp.boxColor : undefined,
  }
  // Developing POC / VA (2026-12-20): each profile's levels as they stood at every candle, step lines
  // like TradingView's. Worked out only when switched on: it rebuilds the profile once per candle.
  const vpDeveloping = useMemo(() => !(ss.vp.devPoc || ss.vp.devVa) ? [] : vpSlices.map((sl) =>
    developing(bars.filter((b) => b.t >= sl.startT && b.t <= sl.endT), sl.profile.prices.length, vpValueArea / 100, computeVolumeProfile)),
  [vpSlices, bars, ss.vp.devPoc, ss.vp.devVa, vpValueArea])
  if (vpHere && vpShowStudy && (vpVisible || !vpSingle)) {
    for (const dev of vpDeveloping) {
      const x = dev.map((d) => d.t)
      const line = (y: (number | null)[], name: string, color: string) => data.push({ type: "scatter", mode: "lines", x, y, name,
        line: { color, width: 1.2, shape: "hv" }, showlegend: false, hovertemplate: `${name}: %{y:.2f}<extra></extra>`, xaxis: "x", yaxis: "y" } as unknown as Data)
      if (ss.vp.devPoc) line(dev.map((d) => d.poc), "Developing POC", ss.vp.devPocColor)
      if (ss.vp.devVa) { line(dev.map((d) => d.vah), "Developing VAH", ss.vp.devVaColor); line(dev.map((d) => d.val), "Developing VAL", ss.vp.devVaColor) }
    }
  }
  const vpParts = vpVisible ? rowParts(vpLocal.prices, vpLocal.volumes, vpLocal.val, vpLocal.vah, vpSlices[vpSlices.length - 1].up, vpLook, vpOpacity) : []
  const vpLongest = Math.max(...vpParts.map((r) => r.reduce((n, x) => n + x.len, 0)), 1)
  if (vpVisible) {
    // One bar trace per piece (Up, then Down on top of it), each starting where the one before ended.
    // Value-area rows are brighter, the rest recede (rowParts).
    const pieces = Math.max(...vpParts.map((r) => r.length))
    for (let j = 0; j < pieces; j++) {
      const last = j === pieces - 1
      data.push({
        type: "bar", orientation: "h",
        x: vpParts.map((r) => r[j]?.len ?? 0), y: vpLocal.prices,
        base: vpParts.map((r) => r.slice(0, j).reduce((n, x) => n + x.len, 0)),
        width: vpLocal.binSize ?? undefined,
        marker: { color: vpParts.map((r) => r[j]?.color ?? "rgba(0,0,0,0)") },
        ...(last && vpLook.values ? {
          text: vpLocal.volumes.map((v, i) => compactVolume(vpLook.volume === "delta" ? 2 * (vpSlices[vpSlices.length - 1].up?.[i] ?? 0) - v : v)),
          textposition: "outside", textfont: { size: 9, color: "#d1d4dc" }, cliponaxis: false,
        } : {}),
        name: "Volume Profile",
        hovertemplate: "<b>Volume Profile</b><br>%{y:.2f}: %{x:,.0f}<extra></extra>",
        // Axis 9, not 5: the price row and four oscillator rows use axes 1 to 5.
        xaxis: "x9", yaxis: "y", showlegend: j === 0,
      } as unknown as Data)
    }
  }


  // Session-anchored profiles (time per profile = DAY / WEEK). Geometry lives
  // in lib/volumeProfileShapes.ts so its x-boundary handling can be tested.
  if (vpHere && vpShowStudy && !vpSingle && vpSlices.length) {
    shapes.push(...buildSessionProfileShapes(vpSlices, vpOpacity, vpShow, vpPlots, vpLook))
    annotations.push(...sessionValueLabels(vpSlices, vpLook))
  }

  // ── ZigZag overlay with per-swing numbering ───────────────────────────
  const zz10 = showZigzag ? zigzag.zigzag_10 : []
  const zz3 = showZigzag ? zigzag.zigzag_3 : []
  const zz1 = showZigzag ? zigzag.zigzag_1 ?? [] : []
  const nowStatus = showZigzag ? swingStatus(zigzag.zigzag_10) : null

  // 10-leg swing group boundaries, computed once up front -- used to draw
  // the swing rectangles further below. The 3-leg zigzag's own `swing` field
  // is its TRUE parent major swing -- computed server-side by
  // calc_nested_zigzag() (api/serializers.py), which runs the minor zigzag
  // independently within each major swing's own bar window, so containment
  // (never bleeding into the next swing) and the letter reset are already
  // guaranteed by construction. No client-side time-boundary lookup needed.
  const bySwing10 = new Map<number, ZigZagPoint[]>()
  for (const p of zz10) {
    if (!bySwing10.has(p.swing)) bySwing10.set(p.swing, [])
    bySwing10.get(p.swing)!.push(p)
  }
  const swingGroups = [...bySwing10.entries()].sort((a, b) => a[0] - b[0])

  // Every 10-leg point is ALSO a 3-leg point at the exact same price/time
  // (a major swing extreme is always also a minor one) -- that shared point
  // is already labeled by the 10-leg overlay's own circle, so it's excluded
  // here entirely (no letter, no circle) rather than drawn a second time.
  const zz10TimeSet = new Set(zz10.map((p) => p.t))
  const zz3Labelable = zz3.filter((p) => !zz10TimeSet.has(p.t))
  // Each swing's stretches, for the hover's buyers-vs-sellers box.
  const regionPointsBySwing = new Map<number, ZigZagPoint[]>()
  for (const p of zz3Labelable) {
    if (!regionPointsBySwing.has(p.swing)) regionPointsBySwing.set(p.swing, [])
    regionPointsBySwing.get(p.swing)!.push(p)
  }
  const swingSpans: SwingSpan[] = []
  /** A "Swing B starts" box sits BESIDE its point, level with the circle: above
   *  it, the box reached into the title row and hid a title (2026-11-13). */
  const START_TAG_PX = 26

  // Every 10 Leg / 3 Leg point for the hover box, by its own bar time.
  const swingPointInfo: SwingPointInfo[] = [
    ...zz10.map((p) => ({ t: p.t, level: "10 Leg" as const, label: p.label, type: p.type as "H" | "L", price: p.price,
                          structure: p.structure })),
    ...zz3Labelable.map((p) => ({ t: p.t, level: "3 Leg" as const, label: p.label, type: p.type as "H" | "L", price: p.price,
                                  structure: p.structure })),
    ...zz1.map((p) => ({ t: p.t, level: "1 Leg" as const, label: p.label, type: p.type as "H" | "L", price: p.price })),
  ]
  // Every swing number, drawn in a white circle once the price scale is known.
  // big: 10 Leg circle, small: 3 Leg circle, fine: 1 Leg letter (no circle).
  // structure: HH / HL / LH / LL beside the circle (2026-11-13).
  const swingLabels: { x: string; price: number; type: "H" | "L"; label: string; big: boolean; fine?: boolean;
                       structure?: string; t?: string; swing?: number }[] = []

  // Swing points sit on the DRAWN candle that holds them: with candles merged
  // for display, a point left at its own minute fell between two candles.
  const candleTimes = candleBars.map((b) => b.t)
  // The swing numbers on the oscillator rows, pushed after those rows' lines so
  // no line runs across a number (sir, 2026-11-23: "not visible enough").
  const oscCircles: Data[] = []
  const onCandle = (pts: ZigZagPoint[]) => onDisplayCandle(pts.map((p) => p.t), candleTimes)
  // The 3 Leg line runs through the 10 Leg points too: drawn through the small
  // points alone it joined a small high to the next small high across the big
  // low between them, floating over the candles (2026-11-12).
  const zzLine = [...zz10, ...zz3].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0))
  // Each line joins only its own level's points, inside one stretch of the coarser level (user,
  // 2026-12-12): the 3 Leg line never runs to or through a 10 Leg point, the 1 Leg line never to a
  // 3 Leg or 10 Leg point -- so no line lies on another.
  const drawLine = (pts: ZigZagPoint[], coarse: ZigZagPoint[]) => {
    const own = pts.filter((q) => !coarse.some((c) => c.t === q.t))
    const xs = onCandle(own)
    const at = new Map(own.map((p, i) => [p.t, xs[i]]))
    const seq = joinWithin(own, coarse)
    return { x: seq.map((q) => (q ? at.get(q.t) ?? null : null)), y: seq.map((q) => (q ? drawnEdge(q) : null)) }
  }

  if (zz3.length) {
    data.push({
      type: "scatter", mode: "lines", ...drawLine(zz3, zz10),
      name: "ZigZag (3L)", line: { color: "#f0c040", width: 1.0, dash: "dot" },
      hoverinfo: "skip", xaxis: "x", yaxis: "y",
    } as unknown as Data)
    for (const ptype of ["H", "L"] as const) {
      const pts = zz3Labelable.filter((p) => p.type === ptype)
      if (pts.length) {
        // A dot on the wick tip, where the swing touches the candle; the
        // number goes in a white circle just outside the candle, drawn once
        // the price scale is known (swingLabels, below the layout margins).
        const xs = onCandle(pts)
        pts.forEach((p, i) => swingLabels.push({ x: xs[i], price: p.price, type: p.type, label: p.label, big: false,
                                                 structure: p.structure, t: p.t, swing: p.swing }))
        data.push({
          // On the drawn candle's tip: zoomed out one drawn candle holds several
          // bars, and the bar's own price left the dot inside it (2026-11-13).
          type: "scatter", mode: "markers", x: xs, y: pts.map(drawnEdge), customdata: pts.map((p) => p.price),
          // White, like the numbers: a red dot on a green candle read as a
          // mistake (2026-11-12). Above or below the candle already says
          // high or low.
          marker: { symbol: "circle", size: 6, color: "white", line: { color: BG, width: 1 } },
          text: pts.map((p) => p.label),
          showlegend: false,
          hovertemplate: `<b>3 Leg ${ptype === "H" ? "high" : "low"} %{text}</b><br>%{x}<br>Price %{customdata:.2f}<extra></extra>`,
          xaxis: "x", yaxis: "y",
        } as unknown as Data)
      }
    }
  }

  // ── 1 Leg: every candle-close turn between the 10 Leg / 3 Leg points ──
  // (2026-11-13: "small swings in between ... ABCD"). Its own pink line through
  // all three levels; letters only, no circle, so it reads as the finest level.
  // Drawn only when zoomed in -- every drawn candle one real candle. Zoomed out
  // the letters crowded every candle (2026-11-13); the hover still names them.
  const showFine = zz1.length > 0 && candleBars.length === bars.length
  if (showFine) {
    data.push({
      type: "scatter", mode: "lines", ...drawLine(zz1, zzLine),
      name: "ZigZag (1L)", line: { color: FINE_PINK, width: 0.8, dash: "dot" },
      hoverinfo: "skip", xaxis: "x", yaxis: "y",
    } as unknown as Data)
    const xs = onCandle(zz1)
    zz1.forEach((p, i) => swingLabels.push({ x: xs[i], price: p.price, type: p.type, label: p.label, big: false, fine: true,
                                             t: p.t, swing: p.swing, structure: p.structure }))
    data.push({
      type: "scatter", mode: "markers", x: xs, y: zz1.map((p) => p.price),
      marker: { symbol: "circle", size: 4, color: FINE_PINK },
      text: zz1.map((p) => p.label), showlegend: false,
      hovertemplate: "<b>1 Leg point %{text}</b><br>%{x}<br>Price %{y:.2f}<extra></extra>",
      xaxis: "x", yaxis: "y",
    } as unknown as Data)
  }

  // Hoisted out of the `if` block below so the layout/margin/title code
  // further down (which needs to reserve enough vertical room for however
  // many swing-header rows collision avoidance actually produced) can read
  // the final value. HEADER_ROW_PX is hoisted alongside it so the
  // title/range-selector's own upward scaling grows at the EXACT same rate
  // as the header rows themselves -- two independent literals here drifting
  // apart is exactly what caused the title-collides-with-tallest-header bug
  // this was fixed for (2026-08-02).
  let maxHeaderLevel = 0
  // A second row of swing titles sits this many pixels above the first: three
  // lines of 10px text plus a gap. Pixels, not a share of the plot, so rows
  // never overlap however tall the chart is.
  const HEADER_ROW_PX = 18

  if (zz10.length) {
    data.push({
      type: "scatter", mode: "lines", x: onCandle(zz10), y: zz10.map(drawnEdge),
      name: "ZigZag (10L)", line: { color: "#2196f3", width: 1.2, dash: "dot" },
      hoverinfo: "skip", xaxis: "x", yaxis: "y",
    } as unknown as Data)
    // The level whose close-through ends the current swing, to the last candle.
    if (nowStatus && t.length) {
      const c = nowStatus.up ? "#ef4444" : "#22c55e"
      data.push({
        type: "scatter", mode: "lines", x: [t[0], t[t.length - 1]],
        y: [nowStatus.protectedPrice, nowStatus.protectedPrice],
        name: "Swing ends here", line: { color: c, width: 1, dash: "dash" }, showlegend: false,
        hovertemplate: `Swing ${nowStatus.name} ends on a close ${nowStatus.up ? "at or below" : "above"} %{y:.2f}<extra></extra>`,
        xaxis: "x", yaxis: "y",
      } as unknown as Data)
    }

    // ── Swing boundary rectangles + headers (span all 4 panels via yref="paper") ──

    const totalSpanMs = t.length > 1 ? new Date(t[t.length - 1]).getTime() - new Date(t[0]).getTime() : 0
    // Two headers overlap or not according to how far apart they are ON
    // SCREEN, which is governed by the visible window -- not by the full
    // session. Measuring against totalSpanMs was the real cause of the
    // climbing-staircase labels: the chart opens on a 2-hour window, so on a
    // full trading session 8% of the TOTAL span is wider than everything
    // actually on screen, every header "collided" with every other, and each
    // one was pushed a row higher than the last.
    const visibleSpanMs = visibleRange
      ? visibleRange.end - visibleRange.start
      : Math.min(defaultWindow, totalSpanMs || defaultWindow)

    // ── Collision avoidance for swing headers ──────────────────────────
    // Every swing gets a header (never omitted), placed at the base row by
    // default. A header only moves to a HIGHER row when it's genuinely
    // close enough in time to an already-placed header to collide with it
    // -- never as a blanket "every other swing" rule (tried and reverted:
    // that changed swing 2's treatment for no reason tied to swing 2
    // itself). This is the same proximity-based stacking pattern used
    // elsewhere in this codebase for decluttering point labels, applied
    // here to header annotations instead.
    // How close two headers' xMid positions can be (as a fraction of the
    // whole chart's visible time range) before they're considered a real
    // collision needing a row bump -- text content/format never changes,
    // only which row a header lands on. 0.03 (tuned back when short swings
    // got an abbreviated, narrower header) was too small once EVERY header
    // became full-length text (2026-08-02, full-audit): dense clusters of
    // full "Swing N (X to Y) | 3 Leg Dev (...)" headers still overlapped
    // on the same row because the threshold didn't reflect how much wider
    // full-length text actually needs. Widened to a value that keeps
    // typical full-header text clear of its neighbor at realistic chart
    // widths -- an approximation (no live text-width measurement is
    // available before Plotly renders), not a pixel-exact bound.
    // As a fraction of the VISIBLE window. A full header is roughly
    // "(9.0 to 9.1) | 3 Leg Dev (A to H)" -- about a seventh of the plot
    // width at this font size, so headers closer than that genuinely need
    // separating and anything further apart can share row 0.
    // A title moves up only when it would really overlap a neighbour,
    // judged by its estimated width in pixels (lib/swingHeaders.ts). Pixels
    // per millisecond come from the visible window across the plot's width,
    // less the axis margins.
    const pxPerMs = Math.max(200, plotWidthPx - 90) / Math.max(1, visibleSpanMs)
    // The window the x-axis draws, so titles can be kept inside it.
    const shownWin = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    const placedTitles: PlacedTitle[] = []
    function placeHeaderLevel(xPx: number, html: string, onScreen: boolean): number {
      const widthPx = titleWidthPx(html)
      const level = freeTitleLevel(placedTitles, xPx, widthPx)
      if (level < 0) return -1
      placedTitles.push({ xPx, widthPx, level })
      // Only titles on screen decide the rows reserved above the chart: a
      // second row kept for an off-screen swing left a blank band (2026-11-13).
      if (onScreen) maxHeaderLevel = Math.max(maxHeaderLevel, level)
      return level
    }

    swingGroups.forEach(([swingNum, grp], i) => {
      const x0 = grp[0].t
      const x1 = i + 1 < swingGroups.length ? swingGroups[i + 1][1][0].t : t[t.length - 1]
      const color = SWING_COLORS[(swingNum - 1) % SWING_COLORS.length]
      const near = nearShown(x0, x1)

      if (near) shapes.push({
        type: "rect", xref: "x", yref: "paper",
        // Price row only (user, 2026-11-29): down through every row, its edges read as two
        // stray dotted lines in the CVD panel.
        x0, x1, y0: domains[0][0], y1: 1,
        fillcolor: "rgba(0,0,0,0)",
        line: { color, width: 1.1, dash: "dot" },
        layer: "below",
      })
      const firstLabel = grp[0].label
      const lastLabel = grp[grp.length - 1].label
      const xMid = grp[Math.floor(grp.length / 2)].t
      // Every swing header uses the IDENTICAL format, font, color, and
      // alignment -- full text always, no abbreviation. The only thing that
      // ever varies is which row it sits on, when a real neighbor is too
      // close (placeHeaderLevel(), below).
      //
      // A 2-way vertical stagger was tried and reverted (made alternating
      // swings float inconsistently into the toolbar row) because it
      // staggered EVERY swing by parity, not just the ones that actually
      // collided. An arbitrary "every other swing" skip/abbreviate rule was
      // also tried and reverted, as was a proportional width-based
      // abbreviation rule (2026-08-02): both made SOME swings render a
      // shorter header than others (including swing 1 itself, once it was
      // narrow enough) -- inconsistent formatting read as a bug regardless
      // of how principled the underlying rule was. Collision avoidance is
      // now handled ENTIRELY by row placement instead: text format is never
      // the variable, so every header is always identical to swing 1's.
      // "10 Leg Dev" named before (A to B), as the 3-leg part already is (2026-11-10).
      // Who dominated the swing's 10 Leg stretch, as a coloured tag beside its
      // title, so it reads without hovering.
      // The title tag and the hover's 10 Leg Dev measure the SAME stretch. A swing
      // with one point so far is measured from where it starts (the last point
      // of the swing before it): from its point to itself it read "No bars" (2026-11-13).
      const prevEnd = i > 0 ? swingGroups[i - 1][1].at(-1)! : null
      const tenLeg = grp.length > 1 || !prevEnd
        ? { from: grp[0].t, to: grp.length > 1 ? grp[grp.length - 1].t : x1, label: `${firstLabel} to ${lastLabel}`,
            fromPrice: grp[0].price, toPrice: grp[grp.length - 1].price }
        : { from: prevEnd.t, to: grp[0].t, label: `start to ${lastLabel}`, fromPrice: prevEnd.price, toPrice: grp[0].price }
      const sides = dominantTitle(swingBreakeven(bars, tenLeg.from, tenLeg.to))
      const tagHtml = sides ? `  ${sides}` : ""
      // One line: three-line titles stacked in two rows and took the top of the
      // chart (2026-11-13). The 10 / 3 / 1 Leg Dev ranges are in the hover box.
      const headerText = `<b>Swing ${swingName(swingNum)}</b>${tagHtml}`
      const minor = regionPointsBySwing.get(swingNum) ?? []
      const fine = zz1.filter((p) => p.swing === swingNum)
      // Swing to swing: the swing's Volume Breakeven and 50% Equilibrium, measured on
      // its 10 Leg stretch and drawn across the WHOLE swing -- over the stretch alone
      // they read as half lines (user, 2026-11-17).
      const marks = swingLevelsOn ? swingLevelMarks(bars, tenLeg.from, tenLeg.to) : null
      let levelsInfo: SwingSpan["levels"] = null
      if (marks) {
        // Each swing: a light band from its 50% Equilibrium to its Volume Breakeven,
        // a thin breakeven line ending in a dot, and one small dark box. Kept small
        // and quiet: the big coloured boxes read as bulky (user, 2026-11-17). Only
        // who was in control is coloured, in the standard green / red.
        const tone = marks.side === "sellers" ? "#ff5252" : marks.side === "buyers" ? "#00e676" : "#e5e7eb"
        const [bandLo, bandHi] = [Math.min(marks.breakeven, marks.equilibrium), Math.max(marks.breakeven, marks.equilibrium)]
        if (near) shapes.push(
          { type: "rect", xref: "x", yref: "y", x0, x1, y0: bandLo, y1: bandHi,
            fillcolor: tone, opacity: 0.12, line: { width: 0 }, layer: "below" },
          { type: "line", xref: "x", yref: "y", x0, x1, y0: marks.breakeven, y1: marks.breakeven,
            line: { color: tone, width: 2 } },
        )
        // The box sits over the visible part of its swing, just under the titles,
        // pinned to a real candle (a point in a hidden gap is not drawn). Rows come
        // from the titles' own overlap check, in pixels.
        const sx0 = new Date(x0).getTime(), sx1 = new Date(x1).getTime()
        const a = shownWin ? Math.max(sx0, shownWin[0]) : sx0
        const b = shownWin ? Math.min(sx1, shownWin[1]) : sx1
        let at: string | null = null, last: string | null = null, gap = Infinity
        for (const tt of t) {
          const ms = new Date(tt).getTime()
          if (ms < a || ms > b) continue
          last = tt
          if (Math.abs(ms - (a + b) / 2) < gap) { at = tt; gap = Math.abs(ms - (a + b) / 2) }
        }
        // The dot where the swing's breakeven line ends.
        if (last) {
          data.push({
            type: "scatter", mode: "markers", x: [last], y: [marks.breakeven],
            marker: { size: 7, color: tone, line: { color: "#0e1011", width: 1 } },
            showlegend: false, hoverinfo: "skip", xaxis: "x", yaxis: "y",
          } as unknown as Data)
        }
        if (at) {
          // Three points, label and value, inside the swing's dotted area. No heading:
          // the swing's name and "Dominant" are in its title above (user, 2026-11-17).
          // The swing's whole range per level: the hover box shows only the hovered point's leg (2026-11-17).
          // "10 Leg (1-8) | 3 Leg (i-xxii) | 1 Leg (a-b)" (user, 2026-11-17).
          const span = (pts: { label: string }[]) => (pts.length >= 2 ? `(${pts[0].label}-${pts[pts.length - 1].label})` : null)
          const range = [`10 Leg (${tenLeg.label.replace(" to ", "-")})`,
            span(minor) && `3 Leg ${span(minor)}`, span(fine) && `1 Leg ${span(fine)}`].filter(Boolean).join("  |  ")
          // The figures go to the Data Window for the swing under the cursor, not into a
          // box over the candles -- several stacked over the chart (user, 2026-11-27: "keep it clean").
          levelsInfo = { range, buyerPct: marks.buyerPct, breakeven: marks.breakeven, equilibrium: marks.equilibrium }
        }
      }
      swingSpans.push({
        swing: swingNum, color, start: x0, end: x1,
        tenLeg, levels: levelsInfo,
        threeLeg: minor.length >= 2
          ? { from: minor[0].t, to: minor[minor.length - 1].t,
              label: `${minor[0].label} to ${minor[minor.length - 1].label}`,
              fromPrice: minor[0].price, toPrice: minor[minor.length - 1].price }
          : null,
        oneLeg: fine.length >= 2
          ? { from: fine[0].t, to: fine[fine.length - 1].t,
              label: `${fine[0].label} to ${fine[fine.length - 1].label}`,
              fromPrice: fine[0].price, toPrice: fine[fine.length - 1].price }
          : null,
      })
      // Kept inside the plot: centred over a swing that starts at the left
      // edge, "Swing A" hung off the side and read "wing A" (2026-11-12). A
      // title that would cross an edge is pinned to that edge instead --
      // only for a swing that is on screen.
      const onScreen = shownWin && new Date(x1).getTime() >= shownWin[0] && new Date(x0).getTime() <= shownWin[1]
      // Where a title of this text sits; tried with the full title, then the short one.
      const spot = (headerText: string) => {
        const halfMs = (titleWidthPx(headerText) / 2 + 6) / pxPerMs
        const midMs = new Date(xMid).getTime()
        let titleX = xMid
        let titleAnchor: "center" | "left" | "right" = "center"
        let titleCentreMs = midMs
        const halfFrac = (titleWidthPx(headerText) / 2 + 14) / plotAreaPx
        const midFrac = screenFraction(midMs, shownWin)
        if (shownWin && onScreen && midFrac != null && midFrac - halfFrac < 0) {
          titleX = toNaiveString(shownWin[0]); titleAnchor = "left"; titleCentreMs = shownWin[0] + halfMs
        } else if (shownWin && onScreen && midFrac != null && midFrac + halfFrac > 1) {
          titleX = toNaiveString(shownWin[1]); titleAnchor = "right"; titleCentreMs = shownWin[1] - halfMs
        }
        // Spaced by where the titles land ON SCREEN, counted in drawn candles: by the
        // clock, hidden weekends and nights put 4h titles on top of each other (2026-11-13).
        const titlePx = titleAnchor === "left" ? titleWidthPx(headerText) / 2 + 6
          : titleAnchor === "right" ? plotAreaPx - titleWidthPx(headerText) / 2 - 6
          : midFrac != null ? midFrac * plotAreaPx : titleCentreMs * pxPerMs
        return { titleX, titleAnchor, titlePx }
      }
      let titleText = headerText, at = spot(titleText)
      // Rows only for titles near the screen: placing every swing's title of the whole run on
      // each redraw was the last slow part of a drag (2026-12-10).
      let headerLevel = near && swingLabelsOn ? placeHeaderLevel(at.titlePx, titleText, !!onScreen) : -1
      if (near && swingLabelsOn && headerLevel < 0) {
        titleText = `<b>Swing ${swingName(swingNum)}</b>`; at = spot(titleText)
        headerLevel = placeHeaderLevel(at.titlePx, titleText, !!onScreen)
      }
      const { titleX, titleAnchor } = at
      if (near && headerLevel >= 0) annotations.push({
        // The box's own padding would still poke past the edge it is pinned to.
        x: titleX, xanchor: titleAnchor, xshift: titleAnchor === "left" ? 6 : titleAnchor === "right" ? -6 : 0, y: 1.015, yshift: headerLevel * HEADER_ROW_PX, xref: "x", yref: "paper", yanchor: "bottom",
        text: titleText,
        showarrow: false, font: { color, size: 10 }, align: "center",
      })
      if (near) data.push({
        type: "scatter", mode: "markers", x: [x0], y: [grp[0].price],
        marker: { symbol: "star", size: 10, color, line: { color: "white", width: 0.6 } },
        showlegend: false, hoverinfo: "skip", xaxis: "x", yaxis: "y",
      } as unknown as Data)
    })

    // ── Decimal-labeled circles on the price chart ──
    for (const ptype of ["H", "L"] as const) {
      const pts = zz10.filter((p) => p.type === ptype)
      if (!pts.length) continue
      // Dot on the wick tip; the number's circle is drawn with swingLabels.
      const xs = onCandle(pts)
      pts.forEach((p, i) => swingLabels.push({ x: xs[i], price: p.price, type: p.type, label: p.label, big: true,
                                               structure: p.structure, t: p.t, swing: p.swing }))
      data.push({
        type: "scatter", mode: "markers",
        x: xs, y: pts.map(drawnEdge), customdata: pts.map((p) => p.price),
        name: ptype === "H" ? "Swing High" : "Swing Low",
        marker: { symbol: "circle", size: 7, color: "white", line: { color: BG, width: 1 } },
        text: pts.map((p) => p.label),
        hovertemplate: `<b>10 Leg ${ptype === "H" ? "high" : "low"} %{text}</b><br>%{x}<br>Price %{customdata:.2f}<extra></extra>`,
        xaxis: "x", yaxis: "y",
      } as unknown as Data)
    }

    // ── Same decimal labels mirrored on whichever indicator rows are active ──
    const byTime = new Map(t.map((ts, i) => [ts, i]))
    // A point's own bar. Never a fallback to bar 0: that drew the circle at
    // the FIRST bar's RSI/MFI value. No bar, no value -- Plotly skips null.
    const valueAt = (vals: (number | null)[], ts: string) => {
      const i = byTime.get(ts)
      return i === undefined ? null : vals[i] ?? null
    }
    const panelValues: Record<OscRowKey, (number | null)[]> = {
      rsi2: osc2.rsi2, stochrsi: osc2.stochK, rsi13: osc2.rsi13,
      mfi: osc2.mfi,
    }
    // One number per circle width, and none over the row's name at its left edge: zoomed out,
    // neighbouring circles sat on each other ("2 3", "5 1") and on "RSI (2)" (user, 2026-12-12).
    // The price row above still shows every number.
    const OSC_CIRCLE_PX = 24, ROW_NAME_PX = 80
    const oscWin = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    const oscShown: ZigZagPoint[] = []
    let lastPx = -Infinity
    for (const p of zz10) {
      const f = screenFraction(new Date(p.t).getTime(), oscWin)
      if (f === null) continue                                   // off screen
      const px = f * plotAreaPx
      if (px < ROW_NAME_PX || px > plotAreaPx || px - lastPx < OSC_CIRCLE_PX + 2) continue
      oscShown.push(p)
      lastPx = px
    }
    for (const name of oscillatorRows) {
      const suffix = suffixOf(name)
      const vals = panelValues[name]
      oscCircles.push({
        type: "scatter", mode: "text+markers",
        // kept inside the row (22..78 of 0..100): at 0 or 100 the circle hung over the date labels
        x: oscShown.map((p) => p.t), y: oscShown.map((p) => { const v = valueAt(vals, p.t); return v === null ? null : Math.min(78, Math.max(22, v)) }),
        marker: { size: OSC_CIRCLE_PX, color: BG, line: { color: "white", width: 2 } },
        text: oscShown.map((p) => p.label), textposition: "middle center",
        textfont: { size: 13, color: "white", family: "Arial Black, Arial" },
        showlegend: false, cliponaxis: false,
        customdata: oscShown.map((p) => valueAt(vals, p.t)),
        hovertemplate: "<b>Swing %{text}</b><br>%{customdata:.1f}<extra></extra>",
        xaxis: `x${suffix}`, yaxis: `y${suffix}`,
      } as unknown as Data)
    }
  }

  // ── Trade entry / exit markers ─────────────────────────────────────────
  const barTimes = new Set(t)
  // With the CVD Cluster on, only its own Entry and Exit are on the candles (user, 2026-12-18):
  // the strategy's marks beside them read as clutter. Trade Log and Trade boxes still have them.
  const marked = clusterOn || !chartStyle.executions ? [] : trades
  // Chart settings > Trading > Execution labels: the price beside each mark.
  const execText = (xs: number[], where: string) => (chartStyle.execLabels ? { mode: "markers+text", text: xs.map((v) => v.toFixed(2)), textposition: where, textfont: { size: 10, color: INK } } : {})
  const longs = marked.filter((tr) => tr.direction === "LONG" && barTimes.has(tr.entry_time))
  const shorts = marked.filter((tr) => tr.direction === "SHORT" && barTimes.has(tr.entry_time))
  const exits = marked.filter((tr) => tr.exit_time && barTimes.has(tr.exit_time))
  // Trade markers sit just outside their candle -- above its high or below its low -- never on
  // its body or wick (user, 2026-12-12). The hover gives the real price.
  // Clear of the neighbouring candles too: zoomed out a marker is wider than one candle and sat on
  // the next one's wick. A second marker on the same side of the same candle (an exit and the next
  // entry) goes one step further out instead of on top of the first (full chart check, 2026-12-12).
  const barIdx = new Map(bars.map((b, i) => [b.t, i]))
  const usedSide = new Map<string, number>()
  // how many candles one marker (about 14 px) spans at this zoom
  const markerWin = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
  const barPx = bars.length > 1
    ? Math.abs(((screenFraction(new Date(bars[1].t).getTime(), markerWin) ?? 0) - (screenFraction(new Date(bars[0].t).getTime(), markerWin) ?? 0)) * plotAreaPx)
    : 10
  const spread = Math.min(60, Math.max(2, Math.ceil(9 / Math.max(0.2, barPx))))
  const markerPlace = (time: string, side: "above" | "below", fallback: number) => {
    const i = barIdx.get(time)
    if (i === undefined) return { anchor: fallback, up: side === "above", n: 0 }
    const near = bars.slice(Math.max(0, i - spread), i + spread + 1)
    const key = `${time}|${side}`
    const n = usedSide.get(key) ?? 0
    usedSide.set(key, n + 1)
    return { anchor: side === "above" ? Math.max(...near.map((b) => b.h)) : Math.min(...near.map((b) => b.l)), up: side === "above", n }
  }
  // First guess in price (0.08% out); moved to a fixed number of PIXELS clear of the candles once
  // the price scale is known (`marker.place` below): a share of price was ~1 px on a wide view.
  const outside = (time: string, side: "above" | "below", fallback: number) => {
    const q = markerPlace(time, side, fallback)
    placed.push(q)
    return q.up ? q.anchor * (1.0008 + q.n * 0.0014) : q.anchor * (0.9992 - q.n * 0.0014)
  }
  let placed: { anchor: number; up: boolean; n: number }[] = []
  const takePlaced = () => { const out = placed; placed = []; return out }

  if (longs.length) {
    data.push({
      type: "scatter", mode: "markers",
      x: longs.map((tr) => tr.entry_time), y: longs.map((tr) => outside(tr.entry_time, "below", tr.entry_price)),
      customdata: longs.map((tr) => tr.entry_price),
      name: "Long Entry", meta: { place: takePlaced() }, ...execText(longs.map((tr) => tr.entry_price), "bottom center"),
      marker: { symbol: "triangle-up", size: 13, color: GREEN, line: { color: "white", width: 1 } },
      hovertemplate: "<b>LONG ENTRY</b><br>%{x}<br>Price %{customdata:.2f}<extra></extra>",
      xaxis: "x", yaxis: "y",
    } as unknown as Data)
  }
  if (shorts.length) {
    data.push({
      type: "scatter", mode: "markers",
      x: shorts.map((tr) => tr.entry_time), y: shorts.map((tr) => outside(tr.entry_time, "above", tr.entry_price)),
      customdata: shorts.map((tr) => tr.entry_price),
      name: "Short Entry", meta: { place: takePlaced() }, ...execText(shorts.map((tr) => tr.entry_price), "top center"),
      marker: { symbol: "triangle-down", size: 13, color: RED, line: { color: "white", width: 1 } },
      hovertemplate: "<b>SHORT ENTRY</b><br>%{x}<br>Price %{customdata:.2f}<extra></extra>",
      xaxis: "x", yaxis: "y",
    } as unknown as Data)
  }
  // Live signals: the strategy on bars that closed after the run. Theme ink with the
  // side's colour as a thick ring and the words LIVE BUY / LIVE SELL beside it, so
  // they never pass for the backtest's filled triangles -- by shape, fill or word.
  const liveShown = liveSignals.filter((s) => barTimes.has(s.t))
  if (liveShown.length) {
    const ring = liveShown.map((s) => (s.side === "BUY" ? GREEN : s.side === "SELL" ? RED : INK_DIM))
    data.push({
      type: "scatter", mode: "markers+text",
      x: liveShown.map((s) => s.t), y: liveShown.map((s) => s.price),
      name: "Live signal", text: liveShown.map((s) => `LIVE ${s.side}`),
      textposition: liveShown.map((s) => (s.side === "SELL" ? "top center" : "bottom center")),
      textfont: { color: INK, size: 11, family: "Arial Black, Arial" },
      marker: { symbol: "diamond", size: 14, color: INK, line: { color: ring, width: 3 } },
      customdata: liveShown.map((s) => s.reason || "-"),
      hovertemplate: "<b>%{text}</b><br>%{x}<br>Price %{y:.2f}<br>%{customdata}<extra></extra>",
      xaxis: "x", yaxis: "y", cliponaxis: false,
    } as unknown as Data)
  }
  if (exits.length) {
    const exitColors = exits.map((tr) => (tr.pnl >= 0 ? GREEN : RED))
    // Outside its candle, as the entry triangles: at the exit price the cross sat inside the
    // candle's body (user, 2026-12-12). A long exits by selling -- above the high; a short below
    // the low. The hover still gives the exit price.
    const exitY = exits.map((tr) => outside(tr.exit_time!, tr.direction === "LONG" ? "above" : "below", tr.exit_price!))
    data.push({
      type: "scatter", mode: "markers",
      x: exits.map((tr) => tr.exit_time!), y: exitY,
      name: "Exit", meta: { place: takePlaced() }, ...execText(exits.map((tr) => tr.exit_price!), "top center"),
      marker: { symbol: "x", size: 12, color: exitColors, line: { color: exitColors, width: 2 } },
      customdata: exits.map((tr) => [money(tr.pnl, 0), tr.direction, tr.exit_price!]),
      hovertemplate: "<b>EXIT (%{customdata[1]})</b><br>%{x}<br>Price %{customdata[2]:.2f}<br>P&L: %{customdata[0]}<extra></extra>",
      xaxis: "x", yaxis: "y",
    } as unknown as Data)
  }

  // Over the white RSI lines: red past overbought, green past oversold. Their
  // own x array, so the hover boxes do not read them as more studies.
  const pushZones = (values: (number | null)[], row: "rsi2" | "rsi13", suffix: string) => {
    const lv = oscLevels(row)
    const { above, below } = zoneOverlays(values, lv.overbought, lv.oversold)
    const axes = { xaxis: `x${suffix}`, yaxis: `y${suffix}`, showlegend: false, hoverinfo: "skip" }
    for (const [level, color, past] of [[lv.overbought, ss.zones.above, Math.max], [lv.oversold, ss.zones.below, Math.min]] as const) {
      // The area past the level, filled (2026-12-18), in the zone's own colour.
      data.push({ type: "scatter", mode: "lines", x: [...t], y: t.map(() => level), line: { width: 0, color }, ...axes } as unknown as Data)
      data.push({ type: "scatter", mode: "lines", x: [...t], y: values.map((v) => (v == null ? level : past(v, level))), line: { width: 0, color },
                  fill: "tonexty", fillcolor: `${color}59`, ...axes } as unknown as Data)
    }
    for (const [y, color] of [[above, ss.zones.above], [below, ss.zones.below]] as const) {
      data.push({ type: "scatter", mode: "lines", x: [...t], y, showlegend: false, hoverinfo: "skip",
                  line: { color, width: 2 }, xaxis: `x${suffix}`, yaxis: `y${suffix}` } as unknown as Data)
    }
  }

  // TradingView's RSI extras (2026-12-20): the RSI-based MA and its Bollinger Bands, and the divergence
  // lines from one RSI pivot to the next, in the divergence study's bull / bear colours.
  const pushRsiExtras = (values: (number | null)[], row: "rsi2" | "rsi13", suffix: string) => {
    const set = ss[row], axes = { xaxis: `x${suffix}`, yaxis: `y${suffix}`, showlegend: false }
    const dp = set.precision < 0 ? 1 : set.precision
    if (set.maType !== "none") {
      const ma = maOf(values, set.maType, set.maLength, bars.map((b) => b.v ?? 0))
      data.push({ type: "scatter", mode: "lines", x: t, y: ma, name: "RSI-based MA", line: { color: set.maColor, width: 1 },
                  hovertemplate: `RSI-based MA: %{y:.${dp}f}<extra></extra>`, ...axes } as unknown as Data)
      if (set.maType === "sma_bb") {
        const bb = bollinger(values, set.maLength, set.bbMult)
        for (const [y, name] of [[bb.upper, "Upper Bollinger Band"], [bb.lower, "Lower Bollinger Band"]] as const) {
          data.push({ type: "scatter", mode: "lines", x: t, y, name, line: { color: set.bbColor, width: 1 },
                      hovertemplate: `${name}: %{y:.${dp}f}<extra></extra>`, ...axes } as unknown as Data)
        }
      }
    }
    if (set.divergence) {
      const divs = rsiDivergences(values, bars.map((b) => b.l), bars.map((b) => b.h))
      for (const kind of ["bull", "bear"] as const) {
        const mine = divs.filter((d) => d.kind === kind)
        if (!mine.length) continue
        const color = kind === "bull" ? ss.div.bull : ss.div.bear
        data.push({ type: "scatter", mode: "lines+text", name: kind === "bull" ? "Bullish divergence" : "Bearish divergence",
                    x: mine.flatMap((d) => [t[d.from], t[d.to], null]), y: mine.flatMap((d) => [values[d.from], values[d.to], null]),
                    text: mine.flatMap(() => ["", kind === "bull" ? "Bull" : "Bear", ""]), textposition: kind === "bull" ? "bottom center" : "top center",
                    textfont: { size: 10, color }, line: { color, width: 2 }, hoverinfo: "skip", ...axes } as unknown as Data)
      }
    }
  }

  // ── RSI(2) / StochRSI / RSI(13) / MFI -- a trace only for a row that exists ──
  // suffixOf() on a row that is not drawn resolves to the PRICE axis, which
  // would lay an oscillator line across the candles. So every trace is guarded
  // by its row actually being in indicatorRows.
  if (indicatorRows.includes("rsi2")) {
    const rsi2Suffix = suffixOf("rsi2")
    data.push({
      type: "scatter", mode: "lines", x: t, y: osc2.rsi2, name: "RSI(2)", showlegend: false,
      line: { color: ss.rsi2.color, width: ss.rsi2.width, dash: ss.rsi2.dash }, hovertemplate: `RSI(${ss.rsi2.length}): %{y:.${ss.rsi2.precision < 0 ? 1 : ss.rsi2.precision}f}<extra></extra>`,
      xaxis: `x${rsi2Suffix}`, yaxis: `y${rsi2Suffix}`,
    } as unknown as Data)
    pushZones(osc2.rsi2, "rsi2", rsi2Suffix)
    pushRsiExtras(osc2.rsi2, "rsi2", rsi2Suffix)
  }
  if (indicatorRows.includes("stochrsi")) {
    // StochRSI's two plots, named as the reference platform names them.
    const stochRsiSuffix = suffixOf("stochrsi")
    data.push(
      { type: "scatter", mode: "lines", x: t, y: osc2.stochK, name: "FullK", showlegend: false,
        line: { color: ss.stochrsi.kColor, width: ss.stochrsi.width, dash: ss.stochrsi.dash }, hovertemplate: "FullK: %{y:.1f}<extra></extra>",
        xaxis: `x${stochRsiSuffix}`, yaxis: `y${stochRsiSuffix}` } as unknown as Data,
      { type: "scatter", mode: "lines", x: t, y: osc2.stochD, name: "FullD", showlegend: false,
        line: { color: ss.stochrsi.dColor, width: ss.stochrsi.width, dash: ss.stochrsi.dash }, hovertemplate: "FullD: %{y:.1f}<extra></extra>",
        xaxis: `x${stochRsiSuffix}`, yaxis: `y${stochRsiSuffix}` } as unknown as Data,
    )
  }
  if (indicatorRows.includes("rsi13")) {
    const rsi13Suffix = suffixOf("rsi13")
    data.push({
      type: "scatter", mode: "lines", x: t, y: osc2.rsi13, name: "RSI(13)", showlegend: false,
      line: { color: ss.rsi13.color, width: ss.rsi13.width, dash: ss.rsi13.dash }, hovertemplate: `RSI(${ss.rsi13.length}): %{y:.${ss.rsi13.precision < 0 ? 1 : ss.rsi13.precision}f}<extra></extra>`,
      xaxis: `x${rsi13Suffix}`, yaxis: `y${rsi13Suffix}`,
    } as unknown as Data)
    pushZones(osc2.rsi13, "rsi13", rsi13Suffix)
    pushRsiExtras(osc2.rsi13, "rsi13", rsi13Suffix)
  }
  // Money Flow Index needs volume. Without it the series is all empty and, like
  // VWAP, no line is drawn -- the row keeps its 80/20 lines and nothing else.
  const mfiHasData = osc2.mfi.some((v) => v != null)
  if (indicatorRows.includes("mfi") && mfiHasData) {
    const mfiSuffix = suffixOf("mfi")
    data.push({
      type: "scatter", mode: "lines", x: t, y: osc2.mfi, name: "MoneyFlowIndex",
      line: { color: ss.mfi.color, width: ss.mfi.width, dash: ss.mfi.dash }, hovertemplate: "MoneyFlowIndex: %{y:.1f}<extra></extra>",
      xaxis: `x${mfiSuffix}`, yaxis: `y${mfiSuffix}`,
    } as unknown as Data)
  }
  data.push(...oscCircles)

  // VolumeAvg, per source bar like the oscillators above -- never the widened
  // display candles, or the 20 would change meaning every time the chart zooms.
  const volumes = bars.map((b) => b.v)
  const volAvg = useMemo(() => volumeAverageWithContext(bars, volumeContext, volLength), [bars, volumeContext, volLength])
  if (volRow) {
    const volSuffix = suffixOf("vol")
    const axes = { xaxis: `x${volSuffix}`, yaxis: `y${volSuffix}` }
    data.push(
      { type: "bar", x: t, y: volumes, name: "Vol", showlegend: false,
        marker: { color: volumeBarColors(bars.map((b) => b.c)), line: { width: 0 } },
        // Thin with a gap between, as thinkorswim's are; the width follows the timeframe.
        width: barStepMs(t) * 0.55 || undefined,
        ...axes } as unknown as Data,
      { type: "scatter", mode: "lines", x: t, y: volAvg, name: "VolAvg", showlegend: false,
        line: { color: VOLUME_AVG_COLOR, width: 1.2 },
        ...axes } as unknown as Data,
    )
  }

  // Volume Delta: one bar per candle around 0 (sir, 2026-11-26). Past ±60% of the
  // candle's volume -- his filter -- the bar takes a different hue.
  const deltaPct = indicators.delta_pct ?? []
  // Words on the strongest signal bars in view (2026-12-02: "where have the percentages
  // gone on 1 minute"): on every timeframe and zoom, the biggest blue / orange bars on
  // screen are labelled, never two closer than ~70 px, so they never pile up.
  const vEndMs = visibleRange ? visibleRange.end : (t.length ? new Date(t[t.length - 1]).getTime() : 0)
  const vStartMs = visibleRange ? visibleRange.start : vEndMs - displayWindowMs
  const labelledDelta = deltaRow && ss.delta.numbers
    ? pickDeltaLabels(t.map((x) => new Date(x).getTime()), indicators.delta ?? [], deltaPct, ss.delta.filter,
                      // ~40 px in from the right edge, so a label is never cut in half; ~130 px from the
                      // left, clear of the "Volume Delta" row title (2026-12-03: a label hid behind it).
                      vStartMs + ((vEndMs - vStartMs) * 130) / Math.max(200, plotWidthPx - 90),
                      vEndMs - ((vEndMs - vStartMs) * 40) / Math.max(200, plotWidthPx - 90),
                      ((vEndMs - vStartMs) * 70) / Math.max(200, plotWidthPx - 90))
    : new Set<number>()
  if (deltaRow) {
    const s = suffixOf("delta")
    const deltaColors = (indicators.delta ?? []).map((v, i) => {
      const p = deltaPct[i] ?? 0
      return (v ?? 0) >= 0 ? (p > ss.delta.filter ? ss.delta.bigUp : ss.delta.weakUp) : (p < -ss.delta.filter ? ss.delta.bigDown : ss.delta.weakDown)
    })
    const deltaText = labelledDelta.size
      ? (indicators.delta ?? []).map((v, i) => (labelledDelta.has(i) ? `<span style="color:${deltaColors[i]}">${deltaBarText(v, deltaPct[i] ?? null, ss.delta.filter)}</span>` : "")) : undefined
    data.push(
      { type: "bar", x: t, y: indicators.delta, name: "Delta", showlegend: false,
        marker: { line: { width: 0 }, color: deltaColors },
        ...(deltaText ? { text: deltaText, textposition: "outside", cliponaxis: true, constraintext: "none",
                          textfont: { size: 9, family: "Inter, system-ui, sans-serif" } } : {}),
        width: barStepMs(t) * 0.55 || undefined, xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data,
      // In the readout beside Delta; draws nothing.
      { type: "scatter", mode: "none", x: t, y: deltaPct, name: "Delta %", showlegend: false,
        hoverinfo: "skip", xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data,
    )
    // Extras (2026-12-02: "something extra, but no fuzz"): the 20-candle average of Delta
    // -- is pressure building on the buying or selling side -- and the bars on screen in one line.
    if (ss.delta.extras) {
      const dv = indicators.delta ?? []
      const avg = dv.map((_, i) => {
        if (i < 19) return null
        let sum = 0
        for (let k = i - 19; k <= i; k++) sum += dv[k] ?? 0
        return sum / 20
      })
      data.push({ type: "scatter", mode: "lines", x: t, y: avg, name: "Delta Avg (20)", showlegend: false,
                  line: { color: "#e5e7eb", width: 1.2, dash: "dot" }, xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data)
      const onScreen = t.flatMap((x, i) => { const ms = new Date(x).getTime(); return ms >= vStartMs && ms <= vEndMs ? [i] : [] })
      const line = deltaSummary(onScreen, dv, bars.map((b) => b.v))
      if (line) annotations.push({ ...ROW_SUMMARY, text: line, yref: `y${s} domain` } as Partial<Annotations>)
    }
    shapes.push({ type: "line", xref: "paper", yref: `y${s}` as Shape["yref"], x0: 0, x1: 1, y0: 0, y1: 0,
                  line: { color: LEVEL_LINE, width: 1 } })
  }
  // CVD: the running total of Delta, restarting at 6 PM, midnight and 8 AM ET.
  // CVD Divergence, sir's third study, its own switch: between consecutive 10 Leg swing
  // highs / lows (lib/cvdDivergence.ts). Drawn on the CVD row when that row is on, and
  // only then on price -- one place, not two (user, 2026-11-27: "keep it clean").
  // From the swing points themselves, so hiding the swing count does not hide them.
  const cvdMarksOn = cvdRow && ss.cvd.marks
  // 1 Leg: every turn -- the 1 Leg points only sit between the 10 / 3 Leg ones, so alone they
  // rarely pair up. Each keeps its own count's name for the Data panel.
  const divPoints = levelPoints(zigzag, ss.div.swings)
  const divergences = divOn && (indicators.cvd ?? []).some((v) => v != null)
    ? cvdDivergences(showZigzagProp ? divPoints : [], t,
                     indicators.cvd ?? [], volAvg, zoneOffset, { weakBelow: ss.div.minStrength, strongAbove: ss.div.strongAbove })
        .filter((d) => (d.kind.startsWith("Regular") ? ss.div.regular : ss.div.hidden))
    : []
  // The next timeframe up's trend at each divergence (the brief's higher-timeframe
  // context): shown, never used to hide one -- every divergence stays on the chart.
  const htf = higherTimeframeMinutes((barStepMs(bars.map((b) => b.t)) || 60_000) / 60_000)
  const trends = divOn && htf ? higherTrend(bars, htf, divergences.map((d) => d.to.t)) : []
  const divLevel = `${ss.div.swings} Leg`
  // Every timeframe's divergences on all three counts, times in Eastern ms.
  const tfDivs = useMemo(() => timeframeDivergences?.map((r) => {
    const ems = (x: string) => Date.parse(`${x.slice(0, 19)}Z`)
    return { ...r, divs: (["10", "3", "1"] as const).flatMap((k) => r.by[k].all.map((d) => ({ kind: d.kind, fromMs: ems(d.from.t), toMs: ems(d.to.t) }))) }
  }) ?? null, [timeframeDivergences])
  // A real table (2026-12-03: "– · 4 · 2" could not be read): how many divergences each
  // timeframe has on each count, with column names.
  const tfLines = useMemo((): ReadoutLine[] => !tfDivs ? [{ label: "Divergences per timeframe: loading…", value: "", kind: "heading" }] : [
    { label: "Divergences per timeframe", value: "", kind: "heading" },
    { label: "", value: "", header: true, cells: ["Timeframe", "10 Leg", "3 Leg", "1 Leg"] },
    ...tfDivs.map((r): ReadoutLine => ({ label: "", value: "", cells: [r.tf, ...(["10", "3", "1"] as const).map((k) => String(r.by[k].count))] })),
    // The chart draws one count's divergences; the table counts all three (2026-12-03: "3 Leg 1, 1 Leg 1 but I can't find them").
    { label: "Drawn on the chart", value: `${ss.div.swings} Leg only` },
    // The full list is a table of its own (2026-12-03: in here it was too long).
    { label: "Every divergence", value: "CVD Divergences tab" },
  ], [tfDivs, ss.div.swings])
  // The Data panel's CVD Divergence box (2026-12-02): the divergence the hovered candle sits in,
  // else the last one before it -- which swing points, when, price and CVD at both ends.
  // The Volume Delta and CVD boxes in words (2026-12-03), under their numbers.
  const deltaAxis = deltaRow ? `y${suffixOf("delta")}` : null, cvdAxis = cvdRow ? `y${suffixOf("cvd")}` : null
  const boxExtras = (axis: string, i: number): ReadoutLine[] =>
    axis === deltaAxis ? deltaBoxLines(indicators.delta?.[i] ?? null, indicators.delta_pct?.[i] ?? null, bars[i]?.v ?? null, ss.delta.filter)
    : axis === cvdAxis ? cvdBoxLines(t, indicators.cvd ?? [], i, zoneOffset)
    : clusterRow && axis === `y${suffixOf("clustercvd")}` ? [
        { label: "Delta", value: compactSigned(indicators.delta?.[i] ?? 0) },
        { label: "Last 5 candles", value: ((d) => (d > 0 ? "rising" : d < 0 ? "falling" : "flat"))(clusterCvdLine[i] - clusterCvdLine[Math.max(0, i - 5)]) },
      ] : []
  // The same divergence on other timeframes (2026-12-03): one backed by another timeframe reads stronger.
  const alsoLine = (d: (typeof divergences)[number]) => {
    const chartMs = (x: string) => Date.parse(`${x.slice(0, 19)}Z`) - zoneOffset * 60_000
    const also = alsoOnTimeframes({ fromMs: chartMs(d.from.t), toMs: chartMs(d.to.t), bullish: d.kind.endsWith("Bullish") },
                                  tfDivs ?? [], interval ?? "")
    return { label: "Also on", value: also.length ? also.join(" · ") : "this timeframe only",
             valueColor: also.length ? "#22c55e" : "#64748b" }
  }
  const divergenceBox = divOn ? (bt: string) => {
    const hit = divergenceAt(divergences, bt)
    const more = onDivergenceShown ? [{ label: "", value: "", kind: "divider" as const }, ...tfLines] : []
    if (!hit) return { title: "CVD Divergence", lines: [{ label: "None up to this candle", value: "" }, ...more] }
    const { d, inside } = hit
    const n = divergences.indexOf(d)
    const name = `${d.kind.endsWith("Bearish") ? "Bearish" : "Bullish"} divergence${d.strong ? " · strong" : ""}`
    return {
      title: inside ? "CVD Divergence" : "CVD Divergence · last before this candle",
      color: d.kind.endsWith("Bullish") ? ss.div.bull : ss.div.bear,
      lines: [{ label: name, value: "", kind: "heading" as const },
              { label: "Kind", value: d.kind },
              ...divergenceLines(d, divLevel, { bars: t.indexOf(d.to.t) - t.indexOf(d.from.t),
                                                context: htf ? trendWords(d.kind, trends[n] ?? null, htf) : "" }),
              ...(tfDivs ? [alsoLine(d)] : []),
              { label: divergenceWords(d.kind), value: "", bullet: true }, ...more],
    }
  } : undefined
  // After the "CVD Delta Divergence" look the user chose (2026-12-18): Delta as faint bars, CVD as
  // one thick line, gold while it rises and red while it falls, and its 20-candle average.
  // `extras`: the delta bars and the average. The Cluster CVD row leaves them out (user, 2026-12-20:
  // too much in one row, sir could not read it); the Volume Delta row already shows the bars.
  const twoColour = (v: readonly number[], avg: readonly number[], s: string, extras = true) => {
    const row = { xaxis: `x${s}`, yaxis: `y${s}`, hoverinfo: "skip", showlegend: false }
    const rises = (i: number) => v[i] >= v[i - 1]
    if (extras) {
      data.push({ type: "bar", x: t, y: indicators.delta, width: (barStepMs(t) || 60_000) * 0.6, ...row,
                  marker: { line: { width: 0 }, color: (indicators.delta ?? []).map((d) => ((d ?? 0) >= 0 ? "rgba(250,180,20,0.42)" : "rgba(226,40,50,0.42)")) } } as unknown as Data)
      data.push({ type: "scatter", mode: "lines", x: t, y: avg, line: { color: "#7f1d1d", width: 2 }, ...row } as unknown as Data)
    }
    for (const [color, mine] of [[CLUSTER_UP, true], [CLUSTER_DOWN, false]] as const) {
      const y = v.map((c, i) => ((i > 0 && rises(i) === mine) || (i + 1 < v.length && rises(i + 1) === mine) ? c : null))
      data.push({ type: "scatter", mode: "lines", x: t, y, line: { color: `${color}38`, width: 8 }, ...row } as unknown as Data)
      data.push({ type: "scatter", mode: "lines", x: t, y, line: { color, width: 2.6 }, ...row } as unknown as Data)
    }
  }
  if (cvdRow) {
    const s = suffixOf("cvd")
    if (ss.cvd.boxes) {
      // One box per CVD session: green when buyers ended it ahead, violet when sellers did.
      for (const b of cvdBoxes(t, indicators.cvd ?? [], cvdSessions(t, zoneOffset))) {
        const color = b.last >= 0 ? "#16a34a" : "#a21caf"
        shapes.push({ type: "rect", xref: `x${s}` as Shape["xref"], yref: `y${s}` as Shape["yref"], x0: b.from, x1: b.to, y0: b.lo, y1: b.hi,
                      fillcolor: color, opacity: 0.2, line: { color, width: 1 }, layer: "below" })
        if (!cvdMarksOn) annotations.push({ x: b.to, xref: `x${s}`, y: b.last >= 0 ? b.hi : b.lo, yref: `y${s}`, xanchor: "right", yanchor: b.last >= 0 ? "bottom" : "top", showarrow: false,
                                            text: compactSigned(b.last), font: { size: 11, color: b.last >= 0 ? "#4ade80" : "#e879f9" } } as Partial<Annotations>)
      }
    }
    if (cvdStyle === "bars") {
      // Bars (sir, 2026-11-27), each swing point of a divergence in gold: the confluence.
      const confluence = new Set(divergences.flatMap((d) => [d.from.t, d.to.t]))
      data.push({ type: "bar", x: t, y: indicators.cvd, name: "CVD", showlegend: false,
                  marker: { line: { width: 0 }, color: (indicators.cvd ?? []).map((v, i) =>
                    confluence.has(t[i]) ? ss.cvd.confluence : (v ?? 0) >= 0 ? ss.cvd.up : ss.cvd.down) },
                  width: (barStepMs(t) || 60_000) * 0.55,
                  xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data)
    } else {
      data.push({ type: "scatter", mode: "lines", x: t, y: indicators.cvd, name: "CVD", showlegend: false,
                  line: { color: ss.cvd.line, width: cvdStyle === "two" ? 0 : 1.4 }, xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data)
    }
    shapes.push({ type: "line", xref: "paper", yref: `y${s}` as Shape["yref"], x0: 0, x1: 1, y0: 0, y1: 0,
                  line: { color: LEVEL_LINE, width: 1, dash: "dot" } })
    // The CVD row in words (2026-12-02: "nothing is there, blank"): the peak and the low on
    // screen, and where buyers or sellers took over (CVD crossed zero and stayed). A few
    // labels, never one per bar.
    if (cvdRow && ss.cvd.extras) {
      // Where CVD starts again (6 PM / 12 AM / 8 AM): a faint line, so a drop to zero reads as
      // a new session, not a sell-off. Intraday only -- a daily bar is a session of its own.
      if ((barStepMs(t) || 60_000) < 60 * 60_000) {
        for (const g of cvdSessionStarts(t, t.map((x) => new Date(x).getTime()), vStartMs, vEndMs, zoneOffset)) {
          shapes.push({ type: "line", xref: `x${s}` as Shape["xref"], yref: `y${s} domain` as Shape["yref"], x0: t[g.i], x1: t[g.i],
                        y0: 0, y1: 1, line: { color: "#64748b", width: 1, dash: "dot" } })
          annotations.push({ x: t[g.i], xref: `x${s}`, y: 0, yref: `y${s} domain`, yanchor: "bottom", xanchor: "left",
                             text: `${g.name} start`, showarrow: false, font: { size: 9, color: "#94a3b8" } } as Partial<Annotations>)
        }
      }
      const line = cvdSummary(t, indicators.cvd ?? [], zoneOffset)
      if (line) annotations.push({ ...ROW_SUMMARY, text: line, yref: `y${s} domain` } as Partial<Annotations>)
    }
    if (cvdMarksOn) {
      const pxMs = (vEndMs - vStartMs) / Math.max(200, plotWidthPx - 90)
      for (const m of cvdMarks(t.map((x) => new Date(x).getTime()), indicators.cvd ?? [], vStartMs + 240 * pxMs, vEndMs - 40 * pxMs, 160 * pxMs, 5, [vStartMs, vEndMs])) {   // 240 px: clear of the row title
        const above = m.kind === "peak" || m.kind === "buyers"
        // Each its own hue, apart from the cyan / pink bars (2026-12-02: "same colour").
        const color = MARK_COLORS[m.kind]
        const turn = m.kind === "buyers" || m.kind === "sellers"
        annotations.push({
          x: t[m.i], y: turn ? 0 : indicators.cvd![m.i], xref: `x${s}`, yref: `y${s}`,
          text: m.text, showarrow: true, arrowhead: 0, arrowwidth: 1, arrowcolor: color, ax: 0, ay: above ? -22 : 22,
          font: { size: 10, color }, bgcolor: "rgba(11,12,16,0.9)", bordercolor: color, borderwidth: 1, borderpad: 3,
        } as Partial<Annotations>)
      }
    }
  }
  const clusterCvdLine = useMemo(() => (clusterOn ? clusterCvd(bars.map((b) => b.t), indicators.delta ?? [], zoneOffset) : []),
                                 [clusterOn, bars, indicators.delta, zoneOffset])
  if (cvdRow && cvdStyle === "two") {
    const own = (indicators.cvd ?? []).map((c) => c ?? 0), sessions = cvdSessions(t, zoneOffset)
    twoColour(own, runningEma(own, 20, (i) => i > 0 && sessions[i] !== sessions[i - 1]), suffixOf("cvd"))
  }
  if (clusterRow) {
    const s = suffixOf("clustercvd")
    twoColour(clusterCvdLine, [], s, false)
    const v = clusterCvdLine
    // The values under the cursor come from this one.
    data.push({ type: "scatter", mode: "lines", x: t, y: v, name: "Cluster CVD", showlegend: false, line: { color: CLUSTER_CVD_COLOR, width: 0 },
                xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data)
    shapes.push({ type: "line", xref: "paper", yref: `y${s}` as Shape["yref"], x0: 0, x1: 1, y0: 0, y1: 0,
                  line: { color: LEVEL_LINE, width: 1, dash: "dot" } })
  }
  // EMA Cluster (2026-12-03): a soft band on price wherever the EMAs are in compression -- by the
  // zone table on /ES 1m - 1h, by that timeframe's delta elsewhere.
  const emaAtr = useMemo(() => (emaClusterOn ? indicators.atr14 ?? atrSeries(bars, 14) : []), [emaClusterOn, bars, indicators.atr14])
  const isEs = /^M?ES$/i.test(symbol ?? "")
  const emaMinutes = timeframeMinutes(interval)
  const emaDelta = emaDeltaFor(emaMinutes, ss.ema)
  // Each cluster is a box over its own price range, edged green / red by the way price broke out
  // (grey: not yet); its details are in the Data panel, not on the chart.
  const clusters = emaClusterOn
    ? clusterDetails(clusterRuns(compressionFlags(indicators.ema9 ?? [], indicators.ema20 ?? [], indicators.ema50 ?? [],
                                                  emaAtr, emaMinutes, isEs, emaDelta, ss.ema.by)), bars)
    : []
  if (emaClusterOn) {
    const step = barStepMs(t) || 60_000
    for (const c of clusters) {
      shapes.push({ type: "rect", xref: "x", yref: "y", x0: t[c.from],
                    x1: t[c.to + 1] ?? toNaiveString(new Date(t[c.to]).getTime() + step),
                    y0: c.low, y1: c.high, fillcolor: ss.ema.shade, opacity: 0.22, layer: "below",
                    line: { width: 2, color: BREAKOUT_COLORS[c.breakout ?? "none"] } } as Partial<Shape>)
    }
  }
  // Sir's Composite: a dotted line at each group's POC across the session on screen, ending in a box right of
  // the price scale with its name and price (user, 2026-12-21, instead of four volume profiles).
  const compositeNow = compositeSessions.filter((sc) => sc.result.global && (!visibleRange || new Date(sc.from).getTime() <= visibleRange.end)).at(-1) ?? null
  // The Data panel's Composite block: the session of the candle under the cursor (user, 2026-12-09).
  const compositeBox = compositeSessions.length ? (i: number) => {
    const at = bars[i]?.t
    const sc = at ? compositeSessions.find((x) => x.from <= at && at <= x.to) : undefined
    const r = sc?.result
    if (!r?.global) return null
    const f = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(2))
    const yn = (b: boolean | null | undefined) => (b == null ? "—" : b ? "Yes" : "No")
    const regime = REGIMES[r.regime]
    return {
      title: "Composite",
      lines: [
        { label: "Regime", value: regime.name, valueColor: regime.color },
        { label: "Global POC", value: f(r.global.poc), valueColor: ss.composite.globalColor },
        { label: "Macro POC", value: f(r.tiers.macro?.poc), valueColor: ss.composite.macroColor },
        { label: "Meso POC", value: f(r.tiers.meso?.poc), valueColor: ss.composite.mesoColor },
        { label: "Micro POC", value: f(r.tiers.micro?.poc), valueColor: ss.composite.microColor },
        { label: "Global VA", value: `${f(r.global.val)} – ${f(r.global.vah)}` },
        { label: "", value: "", kind: "divider" as const },
        { label: "ε", value: `${f(r.epsilon)} (c ${ss.composite.c})` },
        { label: "ΔPOC Macro–Meso", value: f(r.anchor?.deltaPoc) },
        { label: "Anchor zone", value: r.anchor?.converged ? `${f(r.anchor.low)} – ${f(r.anchor.high)}` : "not converged",
          valueColor: r.anchor?.converged ? COMPOSITE_COLORS.anchor : undefined },
        { label: "Tight", value: yn(r.anchor?.tight) },
        { label: "ΔPOC tiers · MAD", value: `${f(r.spread?.deltaPocTiers)} · ${f(r.spread?.mad)}` },
        { label: "Aligned", value: yn(r.spread?.aligned) },
        { label: "Value overlap", value: r.overlap?.valid ? `${f(r.overlap.val)} – ${f(r.overlap.vah)}` : "none",
          valueColor: r.overlap?.valid ? COMPOSITE_COLORS.overlap : undefined },
        { label: "R overlap", value: r.overlap?.ratio == null ? "—" : `${Math.round(r.overlap.ratio * 100)}%` },
        { label: "Skew", value: r.skew == null ? "—" : r.skew.toFixed(2) },
      ],
    }
  } : undefined
  const emaClusterBox = emaClusterOn ? (i: number) => {
    const inside = clusters.find((c) => i >= c.from && i <= c.to)
    const last = inside ?? [...clusters].reverse().find((c) => c.to < i)
    return {
      title: "EMA Cluster",
      lines: [...emaClusterLines({ e9: indicators.ema9?.[i] ?? null, e20: indicators.ema20?.[i] ?? null, e50: indicators.ema50?.[i] ?? null,
                                   atr: emaAtr[i] ?? null, delta: emaDelta, minutes: emaMinutes, es: isEs,
                                   tick: isEs ? 0.25 : undefined, by: ss.ema.by }),
              ...(last ? [{ label: inside ? "This cluster" : "Last cluster", value: "", kind: "heading" as const },
                          ...clusterLines(last, (k) => cursorTimeLabel(t[k]))] : [])],
    }
  } : undefined
  const divNames: ({ x: string } & Record<string, unknown>)[] = []
  if (divOn) {
    const s = cvdRow ? suffixOf("cvd") : null
    // Labels open toward the middle, so one near either edge is not cut off.
    const vEnd = visibleRange ? visibleRange.end : (bars.length ? new Date(bars[bars.length - 1].t).getTime() : 0)
    const vMid = vEnd - (visibleRange ? vEnd - visibleRange.start : defaultWindow) / 2
    const priced = new Set<string>()
    divergences.forEach((d, n) => {
      const color = d.kind.endsWith("Bullish") ? ss.div.bull : ss.div.bear
      // A small label on the chart; what it means on hover (user, 2026-12-02: the big
      // boxes were clutter). Plain words, with the higher timeframe's trend as context.
      const name = `${d.kind.endsWith("Bearish") ? "Bearish" : "Bullish"} divergence${d.strong ? " · strong" : ""}`
      const context = htf ? trendWords(d.kind, trends[n] ?? null, htf) : ""
      const detail = `<b>${name}</b><br>${divergenceWords(d.kind)}<br>Strength ${d.strength.toFixed(1)}${context ? `<br>${context}` : ""}`
      const line = { color, width: d.strong ? 2.2 : 1.4, dash: "dot" }
      const marker = { size: 7, color, line: { color: "#0b0c10", width: 1 } }
      const up = d.to.type === "H"
      const label = { text: `${name}<br>${d.from.price.toFixed(2)} → ${d.to.price.toFixed(2)}`, align: "left", showarrow: true, arrowhead: 2, arrowwidth: 1, arrowcolor: color,
                      ax: 0, font: { size: 10, color }, hovertext: detail,
                      xanchor: new Date(d.to.t).getTime() > vMid ? "right" : "left",
                      bgcolor: "rgba(11,12,16,0.9)", bordercolor: color, borderwidth: 1, borderpad: 3 }
      if (s) {
        data.push({ type: "scatter", mode: "lines+markers", x: [d.from.t, d.to.t], y: [d.cvdFrom, d.cvdTo], line, marker,
                    hovertext: [detail, detail], hoverinfo: "text", showlegend: false, xaxis: `x${s}`, yaxis: `y${s}` } as unknown as Data)
        // Two boxes, as the user drew them (2026-12-21): the price straight above each point, and what it is
        // below the whole graph, its arrow bending out of the foot of the bar (divNames, once the row's height is known).
        const at = { ...label, name: WAITS, arrowhead: 0, xref: `x${s}`, yref: `y${s}` }
        for (const [p, y] of [[d.from, d.cvdFrom], [d.to, d.cvdTo]] as const) {
          if (priced.has(p.t)) continue
          priced.add(p.t)
          annotations.push({ ...at, text: `<b>${p.price.toFixed(2)}</b>`, xanchor: "center", x: p.t, y, ay: -36 } as unknown as Partial<Annotations>)
        }
        divNames.push({ ...at, text: name.replace(" · strong", " <b>(Strong)</b>"), x: d.to.t, y: cvdStyle === "bars" ? Math.min(0, d.cvdTo) : d.cvdTo, name: BENDS, arrowwidth: 1.4 })
      } else {
        // No CVD row: on price instead, the label set well clear of the swing tags.
        const [x0, x1] = onCandle([d.from, d.to])
        data.push({ type: "scatter", mode: "lines+markers", x: [x0, x1], y: [d.from, d.to].map(drawnEdge), line, marker,
                    hovertext: [detail, detail], hoverinfo: "text", showlegend: false, xaxis: "x", yaxis: "y" } as unknown as Data)
        annotations.push({ ...label, x: x1, y: drawnEdge(d.to), xref: "x", yref: "y", ay: up ? -95 : 95 } as Partial<Annotations>)
      }
    })
  }

  // Overbought/oversold reference lines, for the rows being drawn. The values
  // live in lib/oscillatorStudies.ts, which the settings panels read too, so
  // what a panel says and what the chart draws cannot disagree.
  for (const { row, value } of oscillatorRows.flatMap((row) => [oscLevels(row).overbought, oscLevels(row).oversold].map((value) => ({ row, value })))) {
    shapes.push({
      type: "line", xref: "paper", yref: `y${suffixOf(row)}` as Shape["yref"],
      x0: 0, x1: 1, y0: value, y1: value,
      line: { color: row === "stochrsi" ? LEVEL_STOCH : LEVEL_LINE, width: 1 },
    })
  }

  const axisEndMs = visibleRange ? visibleRange.end : (bars.length ? new Date(bars[bars.length - 1].t).getTime() : 0)
  const axisStartMs = visibleRange ? visibleRange.start : axisEndMs - defaultWindow
  // CVD Cluster: each one's divergence on price and on its own CVD row. The chosen cluster (or the
  // newest on screen) is drawn in full and named in the panel over the chart; the others stay faint.
  const cvdClusterList = clusterOn && cvdClusters && cvdClusters !== "missing" ? cvdClusters.clusters : []
  const onScreen = (k: CvdCluster) => { const ms = new Date(k.t).getTime(); return ms >= axisStartMs && ms <= axisEndMs }
  const shownCluster = cvdClusterList.find((k) => k.t + k.side === clusterPick && onScreen(k)) ?? cvdClusterList.filter(onScreen).at(-1) ?? null
  const clusterColor = (c: CvdCluster) => (c.side === "Buy" ? ss.div.bull : ss.div.bear)
  /** The next cluster either way, moved onto the screen with its whole line. */
  const stepCluster = (by: 1 | -1) => {
    const at = shownCluster ? cvdClusterList.indexOf(shownCluster) + by
      : by > 0 ? cvdClusterList.findIndex((k) => new Date(k.t).getTime() > axisEndMs) : cvdClusterList.findLastIndex((k) => new Date(k.t).getTime() < axisEndMs)
    const c = cvdClusterList[at] ?? cvdClusterList.at(-1)
    if (!c || !bars.length) return
    setClusterPick(c.t + c.side)
    // Its line and its trade: the entry can come an hour after the cluster (live ES, 2026-12-18).
    const from = new Date(c.divergences[0].from.t).getTime(), to = Math.max(new Date(c.closed).getTime(), c.trade ? new Date(c.trade.exit).getTime() : 0)
    const width = Math.max(axisEndMs - axisStartMs, (to - from) * 1.5), first = new Date(bars[0].t).getTime()
    const last = Math.max(first + width, new Date(bars[bars.length - 1].t).getTime())
    const start = Math.max(first, Math.min((from + to) / 2 - width / 2, last - width))
    setVisibleRange({ start, end: start + width })
    setActiveRange(null)
  }
  const add = (trace: object) => data.push({ type: "scatter", hoverinfo: "skip", showlegend: false, xaxis: "x", yaxis: "y", ...trace } as unknown as Data)
  // The ribbon (after the "MSL Buy Sell" look): sir's own EMAs 9, 20 and 50, under price and green
  // while 20 is over 50, above it and red while it is under. With the CVD Cluster, or on its own.
  const [e9, e20, e50] = [indicators.ema9 ?? [], indicators.ema20 ?? [], indicators.ema50 ?? []]
  const isUp = (i: number) => (e20[i] ?? 0) >= (e50[i] ?? 0)
  if ((clusterOn || ribbonOn) && e50.some((v) => v != null)) {
    for (const up of [true, false]) {
      const color = up ? ss.div.bull : ss.div.bear, pick = up ? Math.max : Math.min
      const on = (i: number) => e9[i] != null && e20[i] != null && e50[i] != null && isUp(i) === up
      const mid = t.map((_, i) => (on(i) ? e20[i] : e50[i]))
      add({ mode: "lines", x: t, y: e50, line: { width: 0, color } })
      add({ mode: "lines", x: t, y: mid, line: { width: 0, color }, fill: "tonexty", fillcolor: `${color}40` })
      add({ mode: "lines", x: t, y: t.map((_, i) => (on(i) ? pick(e9[i]!, e20[i]!) : e50[i])), line: { width: 0, color }, fill: "tonexty", fillcolor: `${color}1f` })
      add({ mode: "lines", x: t, y: e50.map((v, i) => (on(i) || on(i + 1) ? v : null)), line: { color, width: 2.4 } })
    }
  }
  const hhmm = (k: string) => cursorTimeLabel(k).split(" ").slice(1).join(" ")
  // As in the pictures the user chose (2026-12-18, "realistic"): the divergence's two points ringed,
  // as a chart analyst marks them, and the trade as TradingView's position tool -- a red zone from the
  // entry to the stop, the move to the exit beside it, small tags at the edge. The rest is in Chart Values.
  const ring = (xs: string[], ys: number[], xaxis = "x", yaxis = "y") =>
    add({ xaxis, yaxis, mode: "markers", x: xs, y: ys, marker: { symbol: "circle-open", size: 20, color: INK, line: { color: INK, width: 2 } } })  // the theme's ink: white on dark, dark on light
  const pill = (x: string, y: number, text: string, bg: string, ink = "#ffffff", yanchor: "middle" | "top" | "bottom" = "middle") =>
    // inside the box at its right end, so the chart's edge never cuts them
    annotations.push({ x, y, xref: "x", yref: "y", xanchor: "right", yanchor, xshift: -4, showarrow: false, text, font: { size: 10.5, color: ink }, bgcolor: bg, borderpad: 3 } as Partial<Annotations>)
  const lanes = { Buy: { ms: -Infinity, lane: 0 }, Sell: { ms: -Infinity, lane: 0 } }
  const laneFor = (side: "Buy" | "Sell", ms: number) => {
    const l = lanes[side]
    l.lane = ms - l.ms < (axisEndMs - axisStartMs) * (90 / Math.max(300, plotWidthPx)) ? (l.lane + 1) % 3 : 0
    l.ms = ms
    return l.lane
  }
  for (const c of cvdClusterList) {
    const main = c === shownCluster, buy = c.side === "Buy", color = clusterColor(c), gold = buy ? CLUSTER_UP : CLUSTER_DOWN
    const { from, to } = c.divergences[0]
    const [x0, x1] = onDisplayCandle([from.t, to.t], candleTimes)
    const [y0, y1] = [from, to].map((e) => drawnEdge({ t: e.t, type: buy ? "L" : "H", price: e.price }))
    add({ mode: "lines", x: [x0, x1], y: [y0, y1], line: { color, width: main ? 1.6 : 1.1, dash: "dash" }, opacity: main ? 0.9 : 0.45 })
    if (main) ring([x0, x1], [y0, y1])
    // Tags close together on the same side step further out, so two never sit on each other
    // (live ES 2026-12-18: two Buy 8/12 four minutes apart overlapped).
    const lane = laneFor(c.side, new Date(to.t).getTime())
    // Its signal with the score, as picture 197's BUY / SELL tag (user, 2026-12-18: "that part is important").
    annotations.push({ x: x1, y: y1, xref: "x", yref: "y", yanchor: buy ? "top" : "bottom", yshift: (buy ? -1 : 1) * (14 + lane * 22), showarrow: false, opacity: main ? 1 : 0.6,
                       text: `<b>${buy ? "BUY" : "SELL"} ${c.score}/12</b>`, font: { size: main ? 11.5 : 10, color: "#ffffff" }, bgcolor: buy ? "#0f766e" : "#c62828", borderpad: 3 } as Partial<Annotations>)
    const d = main ? c.trade : null
    const xIn = d && onDisplayCandle([d.enter], candleTimes)[0]
    if (d && xIn && chartStyle.positionBox) {
      const xEnd = d.open ? t[t.length - 1] : onDisplayCandle([d.exit], candleTimes)[0] ?? t[t.length - 1], won = d.points >= 0
      shapes.push({ type: "rect", xref: "x", yref: "y", x0: xIn, x1: xEnd, y0: d.entry, y1: d.stop, fillcolor: "#ef4444", opacity: 0.16, line: { width: 0 }, layer: "below" },
                  { type: "rect", xref: "x", yref: "y", x0: xIn, x1: xEnd, y0: d.entry, y1: d.exit_price, fillcolor: won ? "#14b8a6" : "#ef4444", opacity: 0.2, line: { width: 0 }, layer: "below" },
                  { type: "line", xref: "x", yref: "y", x0: xIn, x1: xEnd, y0: d.entry, y1: d.entry, line: { color: "#cbd5e1", width: 1 } })
      add({ mode: "lines", x: [xIn, xEnd], y: [d.entry, d.exit_price], line: { color: "#cbd5e1", width: 1, dash: "dot" } })
      // Entry and Exit each sit on the far side of their line from the other, so a price near the
      // entry never hides its tag (live ES 2026-12-18: "Now" covered "Entry", 3.5 points apart).
      const exitAbove = d.exit_price >= d.entry
      pill(xEnd, d.entry, `${buy ? "BUY" : "SELL"} · Entry ${d.entry.toFixed(2)}`, "#475569", "#ffffff", exitAbove ? "top" : "bottom")
      pill(xEnd, d.stop, `SL ${d.stop.toFixed(2)}`, "#b91c1c")
      // Chart settings > Trading > Profit & loss: in points, or in dollars for one contract.
      const pnl = chartStyle.pnlMoney && perPoint > 0 ? `${d.points < 0 ? "−" : "+"}$${Math.round(Math.abs(d.points) * perPoint).toLocaleString("en-US")}` : signedPts(d.points).replace(" pts", "")
      pill(xEnd, d.exit_price, `${d.open ? "Now" : "Exit"} ${d.exit_price.toFixed(2)} (${pnl})`, won ? "#0f766e" : "#b91c1c", "#ffffff", exitAbove ? "bottom" : "top")
      // The side is in the Entry tag (user, 2026-12-20): a separate tag on the entry candle sat on top of it on a short trade.
    }
    // Only the selected cluster on the Cluster CVD row (user, 2026-12-20: a faded line with no rings
    // read as a second cluster missing its circles); the others come up with the < > arrows.
    if (clusterRow && main) {
      const s = suffixOf("clustercvd"), xs = onDisplayCandle([from.cvd_t, to.cvd_t], candleTimes)
      // The same two points on CVD, ringed with their values: price one way, CVD the other.
      add({ xaxis: `x${s}`, yaxis: `y${s}`, mode: "lines", x: xs, y: [from.cvd, to.cvd], line: { color: gold, width: main ? 2 : 1.4, dash: "dash" }, opacity: main ? 1 : 0.5 })
      if (main) {
        ring(xs, [from.cvd, to.cvd], `x${s}`, `y${s}`)
        // Picture 227's tags on the CVD line, clear of the rings: each point's CVD, the second with its divergence and score.
        // Near the right edge a tag reads leftwards, so the price scale never cuts it.
        const nearRight = (x: string) => (axisEndMs - new Date(x).getTime()) / Math.max(1, axisEndMs - axisStartMs) < 0.3
        // Above or below its ring, on the side the dashed line does not run (user, 2026-12-21: the tags covered it).
        const tag = (x: string, y: number, text: string, above: boolean) => annotations.push({ x, y, xref: "x", yref: `y${s}`, xanchor: nearRight(x) ? "right" : "left", xshift: nearRight(x) ? 10 : -10, yshift: above ? 13 : -13, yanchor: above ? "bottom" : "top", showarrow: false,
          text, font: { size: 11, color: "#f5d94e" }, bgcolor: "rgba(60,48,8,0.92)", bordercolor: "#a1862a", borderwidth: 1, borderpad: 3 } as Partial<Annotations>)
        tag(xs[0], from.cvd, `CVD ${compactSigned(from.cvd)}`, to.cvd < from.cvd)
        tag(xs[1], to.cvd, `${buy ? "BULL" : "BEAR"} ${c.score}/12 · CVD ${compactSigned(to.cvd)}`, to.cvd > from.cvd)
      }
    }
  }
  if (boxesOn) {
    for (const b of tradeBoxes(trades, axisStartMs, axisEndMs)) {
      const color = b.won ? ss.div.bull : ss.div.bear, [x0, x1] = onDisplayCandle([b.from, b.to], candleTimes)
      shapes.push({ type: "rect", xref: "x", yref: "y", x0, x1, y0: b.lo, y1: b.hi, fillcolor: color, opacity: 0.22, line: { color, width: 1.2 } })
      const wide = ((new Date(b.to).getTime() - new Date(b.from).getTime()) / Math.max(1, axisEndMs - axisStartMs)) * plotWidthPx
      if (wide > 34) annotations.push({ x: x1, y: b.hi, xref: "x", yref: "y", xanchor: "right", yanchor: "bottom", showarrow: false, text: signedPts(b.points).replace(" pts", ""),
                                        font: { size: 10, color }, bgcolor: "rgba(11,12,16,0.7)" } as Partial<Annotations>)
    }
  }
  const trendStep = barStepMs(t) || 60_000
  const trendColumns = "1fr 1.25fr 0.8fr 1.15fr 0.9fr 1.35fr 1.15fr"
  const trendBox = trendOn && onTrendShown ? (bt: string) => {
    const tint = (w: number) => (w > 0 ? "#22c55e" : w < 0 ? "#ef4444" : "#94a3b8")
    const groups = timeframeTrend ? trendGroups(timeframeTrend, toNaiveString(new Date(bt).getTime() + trendStep)) : []
    const all = groups.flatMap((g) => g.rows).flatMap((x) => x.cells), up = all.filter((x) => x.way > 0).length, down = all.filter((x) => x.way < 0).length
    return { title: "All timeframes", lines: !groups.length ? [{ label: "Loading, or no 1-minute data for this run", value: "" }] : [
      { label: "", value: "", header: true, columns: trendColumns, cells: ["", "EMA", "RSI", "Stoch", "MFI", "VWAP", "Swing"] },
      ...groups.flatMap((g) => [
        { label: g.name, value: `${g.buy} buy · ${g.sell} sell of ${g.rows.length}`, valueColor: tint(g.buy - g.sell) },
        ...g.rows.map((x) => ({ label: "", value: "", columns: trendColumns, cells: [x.tf, ...x.cells.map((c) => c.text)], cellColors: [undefined, ...x.cells.map((c) => tint(c.way))] })),
      ]),
      { label: "Up · down", value: `${up} · ${down} of ${all.length}`, valueColor: tint(up - down) },
    ] }
  } : undefined
  // Everything about a cluster, in the Data panel, not over the candles (user, 2026-12-18): the one at
  // or last before the candle under the cursor; off the chart, the one whose entry and exit are drawn.
  const clusterAt = (bt: string) => {
    const before = cvdClusterList.filter((x) => onDisplayCandle([x.t], candleTimes)[0] <= bt).at(-1) ?? null
    return bt === t[t.length - 1] ? shownCluster ?? before : before ?? shownCluster
  }
  const checklistBox = clusterOn && !checklistOff ? (bt: string) => {
    const c = clusterAt(bt)
    if (!c) return null
    // Read on 1-minute candles whatever the chart shows. Chart times back to Eastern, then an hour to Central: sir's day session is on his clock.
    const ct = c.checked ? new Date(new Date(c.checked).getTime() - (zoneOffset + 60) * 60_000) : null
    return checklistRows(c, `${symbol} / 1m`, ct ? ct.getHours() * 60 + ct.getMinutes() : null)
  } : undefined
  const cvdClusterBox = clusterOn ? (bt: string) => {
    const c = clusterAt(bt)
    if (!c) {
      return { title: "CVD Cluster", lines: [{ label: cvdClusters === "missing" ? "Needs 1-minute data for this run" : !cvdClusters ? "Loading…" : "No cluster on this chart", value: "" }] }
    }
    // The pictures' two boxes (user, 2026-12-18): the signal, then CVD in numbers.
    const i = Math.max(0, t.indexOf(bt)), [a, m, z] = [e9[i], e20[i], e50[i]]
    const trend = a == null || m == null || z == null ? null : a > m && m > z ? "up" : a < m && m < z ? "down" : "mixed"
    return { title: "", lines: [], lists: [signalTable(c, trend, hhmm, perPoint), cvdTable(c, clusterCvdLine, indicators.delta ?? [], i, cvdClusterList, hhmm)] }
  } : undefined
  const volAxisTop = bars.length ? volumeAxisMax(bars, volAvg, axisStartMs, axisEndMs) : 1
  // Delta and CVD have no fixed scale: fitted to what is on screen. CVD is fitted to
  // the line alone, not forced to show 0, so its swings read (forcing 0 flattened it).
  const tMs = t.map((x) => new Date(x).getTime())
  // The bars on screen -- or, zoomed in between two candles, the nearest ones; a window
  // with no bar in it scaled Delta and CVD to ±1 and drew them as solid blocks (2026-11-27).
  const shownIdx = windowIndices(tMs, axisStartMs, axisEndMs)
  // Chart settings' price lines (2026-12-18): a dotted line at the last close; the highest and lowest on screen.
  if (chartStyle.lastLine && bars.length) {
    const c = bars[bars.length - 1].c
    shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: c, y1: c, line: { color: c >= bars[bars.length - 1].o ? chartStyle.up : chartStyle.down, width: 1, dash: "dot" } })
  }
  // Chart settings: session breaks, the previous trading day's close, the watermark, row separators (2026-12-18).
  // A trading day runs 6 PM to 5 PM ET; chart times are in the chart's zone.
  const dayOf = (x: string) => Math.floor((Date.parse(`${x.slice(0, 19)}Z`) - zoneOffset * 60_000 + 6 * 3_600_000) / 86_400_000)
  if (chartStyle.sessionBreaks && bars.length > 1) {
    for (let i = 1; i < bars.length; i++) {
      if (dayOf(bars[i].t) === dayOf(bars[i - 1].t)) continue
      shapes.push({ type: "line", xref: "x", yref: "paper", x0: bars[i].t, x1: bars[i].t, y0: 0, y1: 1, line: { color: "#5d606b", width: 1, dash: "dot" }, layer: "below" })
    }
  }
  if (chartStyle.prevDayClose && bars.length > 1) {
    const today = dayOf(bars[bars.length - 1].t), prev = [...bars].reverse().find((b) => dayOf(b.t) < today)
    if (prev) {
      shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: prev.c, y1: prev.c, line: { color: "#9aa4b2", width: 1, dash: "dashdot" } })
      annotations.push({ x: 0, xref: "paper", xanchor: "left", y: prev.c, yref: "y", yanchor: "bottom", showarrow: false,
                         text: `Prev close ${prev.c.toFixed(chartStyle.precision < 0 ? 2 : chartStyle.precision)}`, font: { size: 10, color: "#9aa4b2" } } as Partial<Annotations>)
    }
  }
  if (chartStyle.watermark) {
    annotations.push({ x: 0.5, xref: "paper", y: 0.5, yref: "y domain" as Annotations["yref"], xanchor: "center", yanchor: "middle", showarrow: false,
                       text: `${symbol} · ${interval}`, font: { size: 64, color: chartStyle.watermarkColor }, opacity: 0.07 } as Partial<Annotations>)
  }
  if (chartStyle.separators) {
    for (const [lo] of domains.slice(0, -1)) {
      shapes.push({ type: "line", xref: "paper", yref: "paper", x0: 0, x1: 1, y0: lo - ROW_SPACING / 2, y1: lo - ROW_SPACING / 2, line: { color: chartStyle.separators, width: 1 } })
    }
  }
  if (chartStyle.highLow && shownIdx.length) {
    const hi = Math.max(...shownIdx.map((i) => bars[i].h)), lo = Math.min(...shownIdx.map((i) => bars[i].l))
    for (const [y, word] of [[hi, "High"], [lo, "Low"]] as const) {
      shapes.push({ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: y, y1: y, line: { color: "#9aa4b2", width: 1, dash: "dash" } })
      annotations.push({ x: 0, xref: "paper", xanchor: "left", y, yref: "y", yanchor: word === "High" ? "bottom" : "top", showarrow: false,
                         text: `${word} ${y.toFixed(chartStyle.precision < 0 ? 2 : chartStyle.precision)}`, font: { size: 10, color: "#9aa4b2" } } as Partial<Annotations>)
    }
  }
  const visibleExtent = (vals: readonly (number | null)[] | undefined): [number, number] => {
    let lo = Infinity, hi = -Infinity
    for (const i of shownIdx) {
      const v = vals?.[i]
      if (v == null) continue
      lo = Math.min(lo, v); hi = Math.max(hi, v)
    }
    return Number.isFinite(lo) ? [lo, hi] : [0, 1]
  }
  // Delta: fitted to the 98th percentile of the bars on screen, so one closing-bell
  // spike (+32,553 on 24 Nov 1m) does not flatten every other bar; a spike runs off the top.
  const visibleAbs = shownIdx.flatMap((i) => {
    const v = indicators.delta?.[i]
    return v == null ? [] : [Math.abs(v)]
  }).sort((a, b) => a - b)
  // Room above and below for the numbers on the strong bars, so they stay inside the row.
  const deltaP98 = Math.max(visibleAbs[Math.floor((visibleAbs.length - 1) * 0.98)] ?? 0, 1)
  // With numbers on, the tallest bar's number must fit too (it was cut at the row's edge).
  // The summary box takes the row's top corner too.
  const deltaTop = (labelledDelta.size ? Math.max(deltaP98 * 1.45, (visibleAbs.at(-1) ?? 0) * 1.5) : deltaP98 * 1.15)
    * (deltaRow && ss.delta.extras ? 1.3 : 1)
  const cvdFit = visibleExtent(indicators.cvd)
  // Bars rise from 0, so their scale has to show 0; the line is fitted to itself.
  const cvdExt: [number, number] = cvdStyle === "bars" ? [Math.min(0, cvdFit[0]), Math.max(0, cvdFit[1])] : cvdFit
  const cvdPad = Math.max((cvdExt[1] - cvdExt[0]) * 0.12, 1)
  // The divergences' names stand below the graph, on the line where no neighbour's arrow crosses them.
  const namesShown = divNames.filter((a) => { const ms = new Date(a.x).getTime(); return ms >= axisStartMs && ms <= axisEndMs }).sort((p, q) => p.x.localeCompare(q.x))
  const nameSpots = nameLanes(namesShown.map((a) => new Date(a.x).getTime()), ((axisEndMs - axisStartMs) * 180) / Math.max(200, plotWidthPx), axisEndMs)
  const nameLines = Math.max(0, ...nameSpots.map((p) => p.line + 1))
  namesShown.forEach((a, i) => {
    const { left, line } = nameSpots[i]
    annotations.push({ ...a, xanchor: left ? "right" : "left", ax: left ? -34 : 34, ayref: a.yref, ay: cvdExt[0] - cvdPad * (2.2 + line * 2.4) } as unknown as Partial<Annotations>)
  })
  const clusterFit = visibleExtent(clusterRow ? clusterCvdLine : undefined), clusterPad = Math.max((clusterFit[1] - clusterFit[0]) * 0.12, 1)
  /** Each indicator row's y range. */
  const rowRange = (name: string): [number, number] =>
    // Room for the words at the line's two ends.
    name === "clustercvd" ? [clusterFit[0] - clusterPad * 1.5, clusterFit[1] + clusterPad * 2.5] : name === "vol" ? [0, volAxisTop] : name === "delta" ? [-deltaTop, deltaTop]
      // Room above and below the bars for the Peak / Low words.
      // (and the summary box in the top-right corner, clear of the bars and the Peak word).
      : name === "cvd" ? [cvdExt[0] - cvdPad * Math.max(cvdMarksOn ? 2.5 : 1, nameLines && 1 + nameLines * 2.4),
                          cvdExt[1] + cvdPad * (cvdRow && ss.cvd.extras ? 4.5 : divOn ? 4 : cvdMarksOn ? 2.5 : 1)] : name === "rsi13" ? rsi13Range : [0, 100]
  const freeScale = (name: string) => name === "vol" || name === "delta" || name === "cvd" || name === "clustercvd"
  // How many divergences, and where the newest is -- in the Order Flow panel, not on the
  // chart: a note over the candles was clutter (user, 2026-11-27: "keep it clean").
  const lastDiv = divergences.at(-1)
  const divStatus = !divOn ? null
    : !lastDiv ? `None on this chart (needs strength ${ss.div.minStrength} or more).`
    : `${divergences.length} on this chart${divergences.some((d) => { const ms = new Date(d.to.t).getTime(); return ms >= axisStartMs && ms <= axisEndMs })
        ? "" : " (none in view)"}; newest ${lastDiv.kind} ${lastDiv.strength.toFixed(1)} at ${lastDiv.to.t.slice(5, 16).replace("T", " ")}.`
  // The fit always includes both level lines, as thinkorswim's does.
  const rsi13Fit = fittedRange(osc2.rsi13, t.map((x) => new Date(x).getTime()), axisStartMs, axisEndMs)
  const rsi13Levels = oscLevels("rsi13")
  const rsi13Range: [number, number] = [
    Math.min(rsi13Fit[0], rsi13Levels.oversold - 3), Math.max(rsi13Fit[1], rsi13Levels.overbought + 3),
  ]

  const hasSwingHeaders = showZigzag && swingLabelsOn && zz10.length > 0
  // maxHeaderLevel (set above by placeHeaderLevel() while building swing
  // headers) is how many EXTRA rows collision avoidance actually needed --
  // 0 when no two headers were ever close enough to collide. Everything
  // below that used to assume swing headers always occupy exactly one row
  // now needs to reserve room for however many rows were really used, or a
  // stacked header would just collide with the range-selector/title instead
  // of a neighboring swing.
  const extraHeaderRows = hasSwingHeaders ? maxHeaderLevel : 0
  // The range-selector's y is relative to the price axis's own (smaller)
  // domain, while the title's y=1.05 is relative to the whole plot area --
  // so this needs a bigger raw number than the title to land at roughly the
  // same physical height (hand-tuned, not exact). Nudged up from 1.09 to
  // 1.13 to sit closer to where Plotly's native modebar (camera/zoom/pan/
  // home icons, top-right) naturally renders. Swing headers sit lower still
  // (y=1.015 + stacked rows -- see placeHeaderLevel() above) so nothing in
  // this compact top strip overlaps, even when headers stack.
  // The range-selector's y is measured against the PRICE ROW's own domain,
  // while everything else up here (title, swing headers) is measured against
  // the whole paper. Those are different units, so the old code adding a
  // paper-sized `extraHeaderRows * <row height>` straight onto a
  // price-row y was mixing them -- the buttons drifted by the wrong amount
  // whenever headers stacked. Converting through the price row's share of
  // the paper makes one paper unit mean one paper unit for both.
  // The paper/price-row conversion that used to position Plotly's floating
  // rangeselector went with it: ChartRangeBar is a DOM strip under the plot,
  // so it needs no coordinate conversion and cannot drift when swing headers
  // stack. The comment above is kept because the same conversion would be
  // needed again by anything else that has to sit in the top margin.

  // The default window (lib/chartWindow.ts) exists because aggregation alone
  // couldn't make candles look wide on a full-day view, because "wide" is a
  // function of how many bars are visible at once, not just how much time
  // each one covers. "All" (and the other range-selector buttons) still
  // show/restore the complete range.

  // Price panel's Y-range must be computed from the bars actually inside
  // the CURRENTLY VISIBLE x-window (the user's zoom/pan via visibleRange,
  // falling back to the default 2-hour window before any interaction), NOT
  // the whole day -- using the full day's high/low here was the real reason
  // candles looked short/flat by default: the axis was scaled to fit a much
  // bigger price range than what's actually visible, so the visible candles
  // only filled a fraction of the panel's height. Tight 1.5% padding on top
  // of the CORRECT (windowed) range is what actually makes them read as
  // tall. Recomputing this per visibleRange (rather than hardcoding the
  // 2-hour window every render) is what keeps candles from being plotted
  // outside the y-axis bounds -- and therefore invisible -- once the user
  // zooms/pans to a window with a different price band.
  // The price row's real height in pixels, from the last draw (Plotly keeps it
  // on the axis). Estimating it from the host and the margins missed the
  // swing-title rows and put some circles past the row's edge.
  const measuredPriceRowPx = (() => {
    const gd = plotHostRef.current?.querySelector(".js-plotly-plot") as
      (HTMLElement & { _fullLayout?: { yaxis?: { _length?: number } } }) | null
    const len = gd?._fullLayout?.yaxis?._length
    return typeof len === "number" && len > 40 ? len : null
  })()
  const priceYRange: [number, number] | undefined = bars.length
    ? (() => {
        // The SAME window the x-axis draws (xWindowMs), so the scale is fitted
        // to exactly the candles on screen.
        const lastMs = new Date(bars[bars.length - 1].t).getTime()
        const shownWindow = xWindowMs(tShown, viewShown, defaultWindow, 0)
        const windowStartMs = shownWindow ? shownWindow[0] : lastMs - defaultWindow
        const windowEndMs = shownWindow ? shownWindow[1] : lastMs
        // Zoomed in between two candles, nothing is inside the window: fit the nearest
        // ones rather than every bar on the chart (user, 2026-11-27).
        const scope = windowIndices(bars.map((b) => new Date(b.t).getTime()), windowStartMs, windowEndMs)
          .map((i) => bars[i])
        let lo = Math.min(...scope.map((b) => b.l))
        let hi = Math.max(...scope.map((b) => b.h))
        const barLo = lo, barHi = hi

        // Overlays drawn on this panel have to be inside its range or they
        // are silently invisible -- Plotly clips rather than complains.
        //
        // Session VWAP accumulates from the session OPEN while this range is
        // built from the visible window (the last two hours by default), so
        // on a trending day the VWAP legitimately sits well outside the
        // window's high/low. That is exactly what happened when VWAP shipped:
        // all three traces were present and legended, and every one of them
        // was drawn below the floor of the axis -- range [4540.3, 4591.7] for
        // a VWAP spanning 4499.1 to 4538.2.
        const idxInWindow: number[] = []
        bars.forEach((b, i) => {
          const ms = new Date(b.t).getTime()
          if (ms >= windowStartMs && ms <= windowEndMs) idxInWindow.push(i)
        })
        const finite = (xs: (number | null | undefined)[]) =>
          xs.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
        const pick = (arr?: (number | null)[]) =>
          arr ? finite((idxInWindow.length ? idxInWindow : bars.map((_, i) => i)).map((i) => arr[i])) : []

        if (vwapOn && vwapHasData) {
          // All three series count, with no cap on how far they widen the
          // axis. A capped version was tried first (bands admitted only while
          // they stayed inside twice the bars' span) and it silently dropped
          // the one that mattered: on the default synthetic ES view the three
          // series need 119.1 points against a 51-point bar span -- 2.33x --
          // so −2σ sat entirely below the floor and only two of the three
          // lines ever appeared.
          //
          // The trade-off is real: on a wide-band session the candles
          // compress to make room. That is what the reference platform does
          // too, and a band you cannot see is not worth protecting candle
          // height for. Turning VWAP off restores the tight bars-only scale.
          // Scale the shipped ±2σ envelope to whatever the user selected, or
          // widening the bands would push them straight back outside the axis.
          const baseV = pick(vw.mid)
          const shippedU = pick(vw.upper2)
          const sigma = baseV.map((v, i) =>
            shippedU[i] != null ? (shippedU[i] - v) / 2 : 0)
          const all = [
            ...baseV,
            ...vwapLevels.flatMap((l) => baseV.flatMap((v, i) => [v + l * sigma[i], v - l * sigma[i]])),
          ]
          if (all.length) {
            lo = Math.min(lo, ...all)
            hi = Math.max(hi, ...all)
          }
        }

        // Whatever the overlays did, the candles themselves must still fit.
        lo = Math.min(lo, barLo)
        hi = Math.max(hi, barHi)

        // Room for the swing-number circles, which sit outside the candle: a
        // high's circle above it, a low's below. At the edge of the window
        // the circle went past the price row and hid behind the RSI row
        // (big "8" at the day's low, 2026-11-12). Widened only on the side
        // that needs it, by the circle's reach in pixels converted at the
        // row's scale, so a window with no swing at its edge keeps its height.
        if (showZigzag && hi > lo) {
          const inWin = [...zigzag.zigzag_10, ...zigzag.zigzag_3].filter((p) => {
            const ms = new Date(p.t).getTime()
            return ms >= windowStartMs && ms <= windowEndMs
          })
          // The circle, then the HH / HL tag; a long numeral (xviii) grows its
          // circle, so the room is for the widest one on screen.
          const hostH = plotHostRef.current?.clientHeight || 700
          const rowPx = measuredPriceRowPx ?? Math.max(120, (hostH - 110) * (domains[0][1] - domains[0][0]))
          // Never more than a fifth of the row each side: the candles keep the rest.
          // Exactly what is drawn: gap 5 + circle 26, and the HH tag (centre 10px
          // past the circle, ~9px half height). It was 12px more, which left the
          // top of the chart empty (2026-11-13).
          // The widest numeral on the whole chart, not just on screen: as long ones
          // (xxxviii) scrolled in and out the room changed and the price scale
          // wobbled while zooming (2026-11-14).
          const longestLabelExtra = Math.max(0, ...[...zigzag.zigzag_10, ...zigzag.zigzag_3].map((p) => p.label.length - 2))
          // Matches the drawing below: gap 5, the circle, then the tag (its font has an 8 px floor).
          const mk = markScale(rowPx), tagFontR = Math.max(8, 10.5 * mk)
          // + one push step: a number moved out of a crowd (numberOffsets) still fits (14 Feb 2022 1m "9").
          const reachPx = Math.min(rowPx * 0.2, 5 + mk * (26 + longestLabelExtra * 6) + mk * 26 * 0.6 +
            tagFontR * 1.3 + 6 + 3)
          const perPx = (hi - lo) / Math.max(40, rowPx - 2 * reachPx)
          const highs = inWin.filter((p) => p.type === "H").map(drawnEdge)
          const lows = inWin.filter((p) => p.type === "L").map(drawnEdge)
          // A "Swing B starts" tag reaches further: arrow plus its box.
          // Room for its box one step past the circles and HH tags when the row level with it is taken.
          const startReachPx = Math.min(rowPx * 0.3, START_TAG_PX + 56)
          const starts = swingStarts(zigzag.zigzag_10).filter((st) => {
            const ms = new Date(st.t).getTime()
            return ms >= windowStartMs && ms <= windowEndMs
          })
          const perPxS = (hi - lo) / Math.max(40, rowPx - 2 * startReachPx)
          const sHighs = starts.filter((st) => st.type === "H").map((st) => drawnEdge(st) + startReachPx * perPxS)
          const sLows = starts.filter((st) => st.type === "L").map((st) => drawnEdge(st) - startReachPx * perPxS)
          if (highs.length) hi = Math.max(hi, Math.max(...highs) + reachPx * perPx, ...sHighs)
          if (lows.length) lo = Math.min(lo, Math.min(...lows) - reachPx * perPx, ...sLows)
        }
        if (shownCluster) {
          // Room for the cluster's Buy / Sell tag past its candle.
          const rowPx = measuredPriceRowPx ?? Math.max(120, ((plotHostRef.current?.clientHeight || 700) - 110) * (domains[0][1] - domains[0][0]))
          const reachPx = Math.min(rowPx * 0.35, 84), reach = (reachPx * (hi - lo)) / Math.max(40, rowPx - reachPx)
          if (shownCluster.side === "Buy") lo = Math.min(lo, shownCluster.price - reach)
          else hi = Math.max(hi, shownCluster.price + reach)
        }
        // Chart settings > Canvas > Margins: extra room above and below, % of the range.
        const span = hi - lo
        return [lo - span * (0.004 + chartStyle.marginBottom / 100), hi + span * (0.004 + chartStyle.marginTop / 100)]
      })()
    : undefined
  // ── Volume Footprint (lib/footprint.ts) ───────────────────────────────
  // Numbers only, no candle bodies (user, 2026-12-21: the red / green body hid them): sellers on the left,
  // buyers on the right, one row per price. Text grows with the zoom; on Auto, thin rows are joined until
  // they can be read. Zoomed out too far for numbers, the cells are coloured by who won the row.
  const fpTick = spec?.tick_size ?? 0.25
  const fpScale = manualY && !logScale ? manualY : priceYRange
  const compositeGroups = !compositeNow ? [] : [...COMPOSITE_TIERS.map(([k, name]) => ({ k, name, at: compositeNow.result.tiers[k], on: ss.composite[`${k}On`], color: ss.composite[`${k}Color`] })),
    { k: "global" as const, name: "Global", at: compositeNow.result.global, on: ss.composite.globalOn, color: ss.composite.globalColor }].filter((g) => g.on && g.at)
  const compositeWidth = compositeGroups.length ? 128 : 0
  if (fpScale && compositeNow && compositeGroups.length) {
    const rowPx = Math.max(60, measuredPriceRowPx ?? 300), regime = REGIMES[compositeNow.result.regime], left = vpLeftAxis ? 12 : AXIS_W + 8
    const px = (y: number) => ((fpScale[1] - y) / (fpScale[1] - fpScale[0])) * rowPx
    const pocs = compositeGroups.map((g) => ({ ...g, poc: g.at!.poc })).sort((a, b) => b.poc - a.poc)
    // Close prices are spaced apart; one off the screen waits at the edge with an arrow to its side.
    const at = pocs.map((g) => Math.min(rowPx, Math.max(0, px(g.poc)))), spaced = spaceOut(at, 23, rowPx)
    const win = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    const from = Math.max(axisStartMs, new Date(compositeNow.from).getTime()), edge = win ? win[1] : axisEndMs
    pocs.forEach(({ name, poc, color }, i) => {
      const off = poc > fpScale[1] ? "▲ " : poc < fpScale[0] ? "▼ " : "", main = name === "Global"
      if (!off) {
        shapes.push({ type: "line", xref: "x", yref: "y", x0: toNaiveString(from), x1: toNaiveString(edge), y0: poc, y1: poc, opacity: ss.composite.opacity / 100,
                      line: { color, width: main ? 2 : 1.5, dash: "dot" } } as Partial<Shape>)
        // On from the plot's edge to the box without a gap, behind the price scale's numbers; bent when the box had to move.
        shapes.push({ type: "path", xref: "paper", yref: "y", xsizemode: "pixel", ysizemode: "pixel", xanchor: 1, yanchor: poc, opacity: ss.composite.opacity / 100,
                      path: `M0,0H${left - 12}L${left + 2},${at[i] - spaced[i]}`, layer: "below", line: { color, width: main ? 2 : 1.5, dash: "dot" } } as unknown as Partial<Shape>)
      }
      annotations.push({ x: 1, xref: "paper", xshift: left + 2, xanchor: "left", ...(off ? { y: 1, yref: "y domain", yshift: -spaced[i] } : { y: poc, yref: "y", yshift: at[i] - spaced[i] }), yanchor: "middle", showarrow: false,
                         text: `${off}<b>${name}</b> ${poc.toFixed(2)}`, width: 104, align: "center", font: { size: 11, color: main ? "#0b0c10" : color },
                         bgcolor: main ? color : "rgba(11,12,16,0.92)", bordercolor: color, borderwidth: 1, borderpad: 3 } as unknown as Partial<Annotations>)
    })
    // Whose session it is; the regime in full on hover and in Chart Values.
    annotations.push({ x: 1, xref: "paper", xshift: left + 2, xanchor: "left", y: 1, yref: "paper", yanchor: "bottom", showarrow: false, align: "left",
                       text: `${new Date(compositeNow.to).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · ${regime.name.split(" ")[0]}`,
                       hovertext: `${regime.name}: ${regime.meaning}`, font: { size: 10, color: regime.color } } as unknown as Partial<Annotations>)
  }
  const fpPerPx = fpScale ? (fpScale[1] - fpScale[0]) / Math.max(60, measuredPriceRowPx ?? 300) : 0
  const cellPx = (plotAreaPx / Math.max(1, candlesBefore(axisEndMs) - candlesBefore(axisStartMs))) * 0.9
  // Room for two short numbers side by side; without it the rows stay fine and only their colour is drawn.
  const fpNumbers = ss.fp.numbers && cellFont(cellPx, 20, 5) > 0  // "12.3K" each side
  const fpRowSize = ss.fp.rowMode === "manual" ? Math.max(1, ss.fp.rowTicks) * fpTick : readableRowSize(autoRowSize(bars, fpTick), fpPerPx, fpNumbers ? 12 : 4)
  const fpCandles = useMemo(() => !fpOn || !Array.isArray(footprintMinutes) || !candleBars.length ? [] :
    footprint(candleBars, footprintMinutes, fpRowSize, ss.fp, (tt) => dayIndex(tt, "globex", zoneOffset)),
  [fpOn, footprintMinutes, candleBars, fpRowSize, ss.fp, zoneOffset])
  // Switched on (or a new timeframe opened) where the candles are too narrow for numbers: zoom to where they
  // fit, keeping the right edge. It opened as empty boxes (user, 2026-12-21).
  const fpReady = fpCandles.length > 0
  useEffect(() => {
    if (!fpReady || !ss.fp.numbers || fpNumbers) return
    const last = Math.min(candleBars.length, candlesBefore(axisEndMs + 1)), first = Math.max(0, last - Math.max(4, Math.floor(plotAreaPx / 84)))
    if (last - first < 2) return
    setVisibleRange({ start: drawnMs[first] - candleStepMs / 2, end: drawnMs[last - 1] + candleStepMs / 2 })
    setActiveRange(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on switching on, a new timeframe or run; later zooms are the user's
  }, [fpReady, interval, runKey])
  // Zoomed out past that by hand: the ordinary candles, and how to get the numbers back.
  if (fpReady && ss.fp.numbers && !fpNumbers) {
    annotations.push({ x: 0.5, xref: "paper", y: 1, yref: "y domain", yanchor: "top", yshift: -8, showarrow: false, text: "Footprint: zoom in to see the numbers",
                       font: { size: 12, color: "#0b0c10" }, bgcolor: "#facc15", borderpad: 5 } as unknown as Partial<Annotations>)
  } else if (fpReady) {
    const fp = ss.fp
    const fmtX = formatterFor(fpCandles[0].t)
    const step = candleStepMs
    const at = (tt: string, f: number) => fmtX(Date.parse(tt) + f * step)
    // Only the candles on screen (and one each side): the rest would only slow the chart.
    const seen = fpCandles.filter((c) => { const ms = new Date(c.t).getTime(); return ms >= axisStartMs - step && ms <= axisEndMs + step })
    const cells = seen.flatMap((c) => c.rows.filter((r) => r.buy + r.sell > 0)
      .map((r) => ({ c, r, buyImb: c.buyImb.includes(r.price), sellImb: c.sellImb.includes(r.price) })))
    const val = (r: { buy: number; sell: number }) => (fp.type === "total" ? r.buy + r.sell : r.buy - r.sell)
    const two = fp.type === "bidask"
    const fontFor = (say: (v: number) => string) => {
      const chars = Math.max(1, ...cells.map(({ r }) => (two ? Math.max(say(r.buy).length, say(r.sell).length) : say(val(r)).length / 2)))
      return cellFont(cellPx, fpRowSize / Math.max(1e-9, fpPerPx), chars)
    }
    const full = (v: number) => String(Math.round(v))
    const say = fontFor(full) >= 10 ? full : compactCount
    const font = fpNumbers ? fontFor(say) : 0
    const zMax = Math.max(1, ...cells.map(({ r }) => Math.abs(val(r))))
    const a = Math.min(100, Math.max(5, fp.opacity)) / 100
    const hexA = (hex: string, k: number) => `${hex}${Math.round(Math.min(1, k) * 255).toString(16).padStart(2, "0")}`
    for (const d of data as unknown as { name?: string; increasing?: object; decreasing?: object }[]) {
      if (d.name !== "Price" && d.name !== "Price falling") continue
      d.increasing = d.decreasing = { line: { color: "rgba(0,0,0,0)" }, fillcolor: "rgba(0,0,0,0)" }
    }
    // One bar per cell, standing on its row: a heatmap would vanish on this axis (it skips nights and
    // weekends, which Plotly heatmaps cannot follow). Under numbers only the imbalances are tinted.
    data.unshift({
      type: "bar", name: "Footprint", x: cells.map(({ c }) => c.t), base: cells.map(({ r }) => r.price), y: cells.map(() => fpRowSize),
      width: cells.map(() => step * 0.9), offset: cells.map(() => -step * 0.45),
      marker: { color: cells.map(({ r, buyImb, sellImb }) => {
        const v = val(r), color = fp.type !== "total" && v < 0 ? fp.sellColor : fp.buyColor
        return font ? (buyImb || sellImb ? hexA(buyImb ? fp.buyColor : fp.sellColor, a * 0.4) : "rgba(0,0,0,0)") : hexA(color, a * (0.12 + 0.88 * Math.abs(v) / zMax)) }),
                line: { width: 0 } },
      customdata: cells.map(({ c, r }) => `Sell ${Math.round(r.sell)} × Buy ${Math.round(r.buy)}<br>Candle: volume ${c.volume} · delta ${c.delta} · session CVD ${c.cvd}`),
      hovertemplate: "<b>Footprint</b> %{base:.2f}<br>%{customdata}<extra></extra>", showlegend: false, xaxis: "x", yaxis: "y",
    } as unknown as Data)
    const numbers = (pick: (x: (typeof cells)[number]) => boolean, text: (r: { buy: number; sell: number }) => string, side: string, color: string, strong: boolean) => {
      const off = side === "middle left" ? -0.03 : side === "middle right" ? 0.03 : 0
      const on = cells.filter(pick)
      if (on.length) data.push({ type: "scatter", mode: "text", name: "Footprint numbers", x: on.map(({ c }) => at(c.t, off)), y: on.map(({ r }) => r.price + fpRowSize / 2),
        text: on.map(({ r }) => (strong ? `<b>${text(r)}</b>` : text(r))), textposition: side, textfont: { size: font, color, family: "Inter, system-ui, sans-serif" },
        hoverinfo: "skip", showlegend: false, xaxis: "x", yaxis: "y" } as unknown as Data)
    }
    if (font && two) {
      const sell = (r: { sell: number }) => say(r.sell), buy = (r: { buy: number }) => say(r.buy)
      numbers((x) => !x.sellImb, sell, "middle left", INK, false); numbers((x) => x.sellImb, sell, "middle left", fp.sellColor, true)
      numbers((x) => !x.buyImb, buy, "middle right", INK, false); numbers((x) => x.buyImb, buy, "middle right", fp.buyColor, true)
    } else if (font) numbers(() => true, (r) => say(val(r)), "middle center", INK, false)
    const rect = (c: (typeof seen)[number], y0: number, y1: number, color: string, width: number) =>
      shapes.push({ type: "rect", xref: "x", yref: "y", x0: at(c.t, -0.45), x1: at(c.t, 0.45), y0, y1, fillcolor: "rgba(0,0,0,0)", line: { color, width } } as Partial<Shape>)
    const upright = (c: (typeof seen)[number], f: number, y0: number, y1: number, color: string, width: number) =>
      shapes.push({ type: "line", xref: "x", yref: "y", x0: at(c.t, f), x1: at(c.t, f), y0, y1, line: { color, width } } as Partial<Shape>)
    for (const c of seen) {
      if (!c.rows.length) continue
      const lo = c.rows[0].price, hi = c.rows[c.rows.length - 1].price + fpRowSize
      if (font) { rect(c, lo, hi, "#475569", 1); if (two) upright(c, 0, lo, hi, "#334155", 1) }
      if (fp.poc && c.poc != null) rect(c, c.poc, c.poc + fpRowSize, fp.pocColor, font ? 1.4 : 0.7)
      for (const [y0, y1] of c.stackedBuy) upright(c, 0.48, y0, y1, fp.buyColor, 3)
      for (const [y0, y1] of c.stackedSell) upright(c, -0.48, y0, y1, fp.sellColor, 3)
    }
    if (fp.unfinished) {
      const pts = seen.flatMap((c) => [...(c.unfinishedHigh ? [[c.t, c.rows[c.rows.length - 1].price + fpRowSize]] : []), ...(c.unfinishedLow ? [[c.t, c.rows[0].price]] : [])])
      if (pts.length) data.push({ type: "scatter", mode: "markers", x: pts.map((p) => p[0]), y: pts.map((p) => p[1]), name: "Unfinished auction", showlegend: false,
                                  marker: { symbol: "x-thin-open", size: 6, color: INK }, hovertemplate: "Unfinished auction %{y:.2f}<extra></extra>", xaxis: "x", yaxis: "y" } as unknown as Data)
    }
  }
  // Smart Money Concepts (2026-12-22): blocks, gaps and zones under the candles, the breaks and equal levels over them.
  const smc = useMemo(() => {
    if (!smcOn || !bars.length) return null
    const swing = structureBreaks(bars, zigzag.zigzag_10), internal = structureBreaks(bars, zigzag.zigzag_3)
    const atr = new Map(bars.map((b, i) => [b.t, indicators.atr14?.[i]]))
    const gaps = fairValueGaps(bars, ss.smc.gapAuto), zones = premiumDiscount(bars, zigzag.zigzag_10), equal = equalLevels(zigzag.zigzag_3, (x) => atr.get(x))
    // Kill zones and Power of 3 run on New York time; above 1 hour a candle spans several sessions.
    const intraday = candleStepMs <= 3_600_000
    return { swing, internal, blocks: (all: typeof swing, n: number) => (n ? orderBlocks(bars, all).filter((o) => o.to == null).slice(-n) : []),
             gaps, equal, zones,
             liquidity: liquidity(bars, zigzag.zigzag_10, equal), inverse: inverseGaps(bars, gaps), cisd: changeInState(bars, zigzag.zigzag_10),
             poi: pointsOfInterest([...orderBlocks(bars, swing), ...orderBlocks(bars, internal)], gaps, zones, bars[bars.length - 1].c),
             sessions: intraday ? sessionBoxes(bars, zoneOffset) : [], amd: intraday ? powerOfThree(bars, zoneOffset) : [] }
  }, [smcOn, bars, zigzag, indicators.atr14, ss.smc.gapAuto, candleStepMs, zoneOffset])
  if (smc) {
    const m = ss.smc, end = t[t.length - 1], color = (up: boolean) => (up ? m.upColor : m.downColor), name = (up: boolean) => (up ? "Up" : "Down")
    const seen = (a: string, z: string) => new Date(z).getTime() >= axisStartMs && new Date(a).getTime() <= axisEndMs
    const box = (from: string, to: string, lo: number, hi: number, c: string, o: number, border = 0) => shapes.push({ type: "rect", xref: "x", yref: "y", layer: "below", x0: from, x1: to, y0: lo, y1: hi,
      fillcolor: rgba(c, o), line: { color: c, width: border } } as Partial<Shape>)
    const tag = (x: string, y: number, text: string, c: string, above: boolean, size = 10) => annotations.push({ name: SLIDES, x, y, xref: "x", yref: "y", yanchor: above ? "bottom" : "top", showarrow: false, text, font: { size, color: c } } as unknown as Partial<Annotations>)
    // A box's name sits inside its visible right end, clear of the candles it starts from.
    const inside = (to: string, y: number, text: string, c: string) => annotations.push({ name: SLIDES, ...(new Date(to).getTime() > axisEndMs ? { x: 1, xref: "paper" } : { x: to, xref: "x" }), y, yref: "y", xanchor: "right", yanchor: "middle", showarrow: false, text, font: { size: 9, color: c } } as unknown as Partial<Annotations>)
    if (m.zones && smc.zones) for (const [label, [lo, hi], c] of [["Premium", smc.zones.premium, m.downColor], ["Equilibrium", smc.zones.equilibrium, "#94a3b8"], ["Discount", smc.zones.discount, m.upColor]] as const) {
      box(smc.zones.from, end, lo, hi, c, m.opacity / 200); inside(end, (lo + hi) / 2, label, c)
    }
    for (const [list, label, border] of [[smc.blocks(smc.internal, m.internalBlocks), "iOB", 0], [smc.blocks(smc.swing, m.swingBlocks), "OB", 1]] as const)
      for (const o of list) if (seen(bars[o.from].t, end)) { box(bars[o.from].t, end, o.bottom, o.top, color(o.up), m.opacity / 100, border); inside(end, (o.top + o.bottom) / 2, `${label} ${name(o.up)}`, color(o.up)) }
    if (m.gaps) for (const g of smc.gaps) {
      const to = bars[Math.min(g.from + m.gapExtend, bars.length - 1)].t
      if (g.to == null && seen(bars[g.from].t, to)) { box(bars[g.from].t, to, g.bottom, g.top, color(g.up), m.opacity / 100); inside(to, (g.top + g.bottom) / 2, "FVG", color(g.up)) }
    }
    for (const [on, list, dash] of [[m.internal, smc.internal, "dash"], [m.swing, smc.swing, "solid"]] as const) if (on) for (const k of list) {
      const a = bars[k.from].t, z = bars[k.at].t
      if (!seen(a, z)) continue
      add({ mode: "lines", x: [a, z], y: [k.price, k.price], line: { color: color(k.up), width: dash === "solid" ? 1.8 : 1, dash } })
      tag(bars[(k.from + k.at) >> 1].t, k.price, dash === "solid" ? `<b>${k.kind}</b>` : k.kind, color(k.up), k.up, dash === "solid" ? 11 : 9)
    }
    if (m.equal) for (const e of smc.equal) if (seen(e.a.t, e.b.t)) {
      const c = color(!e.high)
      add({ mode: "lines", x: [e.a.t, e.b.t], y: [e.a.price, e.b.price], line: { color: c, width: 1.2, dash: "dot" } })
      tag(e.b.t, e.b.price, e.high ? "EQH" : "EQL", c, e.high, 9)
    }
    // 2026-12-26: liquidity runs from its point until a candle takes it, its name where it ends. Clean chart: only the
    // 3 nearest untaken on each side, and the sweeps (a wick through that closed back); a close straight through is a BOS.
    const last = bars[bars.length - 1].c
    const open_ = (buy: boolean) => smc.liquidity.filter((q) => q.to == null && q.buy === buy).sort((a, b) => Math.abs(a.price - last) - Math.abs(b.price - last)).slice(0, 3)
    if (m.liquidity) for (const q of [...open_(true), ...open_(false), ...smc.liquidity.filter((x) => x.sweep)]) {
      const a = bars[q.from].t, z = q.to == null ? end : bars[q.to].t
      if (!seen(a, z)) continue
      const c = color(!q.buy)
      add({ mode: "lines", x: [a, z], y: [q.price, q.price], line: { color: c, width: 1, dash: "dashdot" } })
      // A wick through that closes back is the sweep: named in bold where it happened.
      tag(z, q.price, q.sweep ? `<b>${q.buy ? "BSL" : "SSL"} sweep</b>` : q.buy ? "BSL" : "SSL", c, q.buy, 9)
    }
    if (m.inverse) for (const g of smc.inverse) {
      const to = g.to == null ? bars[Math.min(g.from + m.gapExtend, bars.length - 1)].t : null
      if (to && seen(bars[g.from].t, to)) { box(bars[g.from].t, to, g.bottom, g.top, color(g.up), m.opacity / 100, 1); inside(to, (g.top + g.bottom) / 2, "IFVG", color(g.up)) }
    }
    if (m.cisd) for (const k of smc.cisd) {
      const a = bars[k.from].t, z = bars[k.at].t
      if (!seen(a, z)) continue
      add({ mode: "lines", x: [a, z], y: [k.price, k.price], line: { color: color(k.up), width: 1, dash: "dot" } })
      tag(bars[(k.from + k.at) >> 1].t, k.price, "CISD", color(k.up), k.up, 9)
    }
    if (m.poi) for (const p of smc.poi) if (seen(bars[p.from].t, end)) {
      box(bars[p.from].t, end, p.bottom, p.top, color(p.up), m.opacity / 200, 2.5)
      inside(end, p.up ? p.bottom : p.top, `<b>POI</b> ${p.kind}`, color(p.up))
    }
    // Sessions: one hue each, none of them the up / down colours. Power of 3 names the Asia box Accumulation.
    const SESSION_HUE = { Asia: "#a78bfa", London: "#e2e8f0", "New York": "#f59e0b" } as const
    const accum = new Set(m.amd ? smc.amd.map((x) => x.asia.from) : [])
    for (const s of smc.sessions) {
      if (!m.sessions && !accum.has(s.from)) continue
      const a = bars[s.from].t, z = bars[Math.min(s.to + 1, bars.length - 1)].t
      if (!seen(a, z)) continue
      const c = SESSION_HUE[s.name]
      box(a, z, s.low, s.high, c, 0.05, 1)
      annotations.push({ name: SLIDES, x: a, y: s.high, xref: "x", yref: "y", xanchor: "left", yanchor: "bottom", showarrow: false,
        text: accum.has(s.from) ? `${s.name} · Accumulation` : s.name, font: { size: 9, color: c } } as unknown as Partial<Annotations>)
    }
    if (m.amd) for (const x of smc.amd) {
      if (x.manipulation && seen(bars[x.manipulation.at].t, bars[x.manipulation.at].t))
        tag(bars[x.manipulation.at].t, x.manipulation.price, "Manipulation", color(!x.manipulation.up), x.manipulation.up, 9)
      if (x.distribution && x.manipulation && seen(bars[x.distribution.at].t, bars[x.distribution.at].t)) {
        const b = bars[x.distribution.at]
        tag(b.t, x.manipulation.up ? b.l : b.h, "Distribution", color(!x.manipulation.up), !x.manipulation.up, 9)
      }
    }
  }
  if (levelsOn && keyLevels && bars.length) {
    const perPx = priceYRange ? (priceYRange[1] - priceYRange[0]) / Math.max(60, measuredPriceRowPx ?? 300) : 0, used: { y: number; x: number }[] = []
    for (const l of keyLevels) {
      const from = l.from < t[0] ? t[0] : l.from, to = l.to > t[t.length - 1] ? t[t.length - 1] : l.to
      if (to < from || new Date(to).getTime() < axisStartMs || new Date(from).getTime() > axisEndMs) continue
      if (priceYRange && (l.price < priceYRange[0] || l.price > priceYRange[1])) continue
      const color = LEVEL_COLORS[l.name.split(" ")[0]] ?? "#94a3b8", taken = l.taken != null && l.taken <= to ? l.taken : null
      const at = taken && taken > from ? taken : taken ? from : to
      add({ mode: "lines", x: [from, at], y: [l.price, l.price], line: { color, width: 1.8 } })
      if (taken) add({ mode: "lines", x: [at, to], y: [l.price, l.price], line: { color, width: 1.2, dash: "dot" }, opacity: 0.5 })
      // Names side by side keep a line's height apart, at the left end of what is on screen.
      let shift = 0
      const left = (Math.max(0, new Date(from).getTime() - axisStartMs) / Math.max(1, axisEndMs - axisStartMs)) * plotWidthPx
      while (used.some((u) => Math.abs(u.x - left) < 250 && Math.abs(u.y - (l.price + shift * perPx)) < 15 * perPx)) shift += 16
      used.push({ y: l.price + shift * perPx, x: left })
      // A level starting near the right edge is named inside it, not across the price scale (2026-12-21).
      const place = left > plotWidthPx - 330 ? { x: 1, xref: "paper", xanchor: "right" } : new Date(from).getTime() < axisStartMs ? { x: 0, xref: "paper", xanchor: "left" } : { x: from, xref: "x", xanchor: "left" }
      annotations.push({ name: SLIDES, ...place, y: l.price, yref: "y", yshift: shift, showarrow: false,
                         text: `<b>${l.name}</b> ${l.price.toFixed(2)} · ${taken ? `reached ${hhmm(taken)}` : "not reached yet"}`, font: { size: 10, color: "#0b0c10" }, bgcolor: color, borderpad: 2 } as unknown as Partial<Annotations>)
    }
  }
  // A copy: Plotly writes a drag's range into the array it was handed, which made
  // every vertical drag look like no move at all.
  priceYRangeRef.current = priceYRange ? [priceYRange[0], priceYRange[1]] : undefined

  // Pad the x-axis range a few bars beyond the first/last candle so the
  // edge tick labels (e.g. the last time on the right) aren't clipped by
  // sitting exactly on the plot boundary. Bar timestamps are naive
  // "wall clock" strings with no timezone marker -- new Date(...) parses
  // them as local time, so the padded boundary must be re-serialized with
  // local getters too (never toISOString(), which forces UTC and would
  // shift the range by the browser's UTC offset relative to the bars).
  // See xWindowMs: right space only after the last candle, never mid-chart,
  // or x shows candles the price scale was not fitted to.
  const xRange = (() => {
    const w = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    return w ? [toNaiveString(w[0]), toNaiveString(w[1])] : undefined
  })()
  // A copy: Plotly writes a drag's range into the array it was handed.
  xRangeRef.current = xRange ? [...xRange] : undefined

  const spikeAxis = {
    showspikes: false, spikemode: "across" as const, spikesnap: "cursor" as const,
    spikethickness: 1, spikedash: "dot" as const, spikecolor: chartStyle.crosshair,
  }

  // Axis definitions are built per active row (price + whichever oscillator
  // rows are on) instead of hardcoded blocks, so whichever row is last takes
  // over the bottom-axis role (tick labels, automargin).
  // The row label is the study's NAME ONLY -- "RSI (2)", "StochRSI". It used
  // to carry the latest reading and the inputs ("StochRSI 14 14 3 3 49.26
  // 59.67"); removed 2026-10-27 on request. The readings are in the hover.
  // Each label is drawn in its own line's colour, bold, on a dark backing, so
  // it reads at a glance -- the dim grey it was in did not.
  const rowTitles: Record<string, string> = {
    // Only the price row keeps a right-hand axis title; the oscillator rows'
    // vertical "RSI(2)" / "MFI" titles repeated the label on the left.
    price: "Price", rsi2: "", stochrsi: "", rsi13: "", mfi: "", vol: "", delta: "", cvd: "",
  }
  /** Each oscillator row's label, and the colour of the line it names. */
  const rowLabel: Record<string, { text: string; color: string }> = {
    rsi2: { text: `RSI (${ss.rsi2.length})`, color: ss.rsi2.color },
    stochrsi: { text: "StochRSI", color: ss.stochrsi.kColor },
    rsi13: { text: `RSI (${ss.rsi13.length})`, color: ss.rsi13.color },
    mfi: { text: "MFI", color: ss.mfi.color },
    vol: { text: `VolumeAvg (${volLength})`, color: VOLUME_AVG_COLOR },
    // Names only (user, 2026-12-02); what they mean is in the study's ⓘ.
    delta: { text: "Volume Delta", color: ss.delta.bigUp },
    cvd: { text: "CVD (Cumulative Volume Delta)", color: ss.cvd.line },
    clustercvd: { text: "Cluster CVD", color: CLUSTER_CVD_COLOR },
  }
  // Keyed on `bars`, not on `t` -- `t` is rebuilt every render, so memoising
  // against it would recompute every time and defeat the point.
  const rangebreaks = useMemo(() => computeRangebreaks(bars.map((b) => b.t)), [bars])

  // POC / VAH / VAL as horizontal levels across the price panel, matching the
  // reference platform. Solid for the point of control, dashed for the value
  // area bounds -- one is a single price, the others are a band's edges.
  const vpLevels: { key: PlotKey; value: number; label: string; style: PlotStyle }[] = []
  const vpValues: Record<PlotKey, number | null> = {
    poc: null, profileHigh: null, profileLow: null, vah: null, val: null,
  }
  // Several profiles (each day, a fixed range ...): Chart Values reads the newest one; it said N/A.
  const vpShown = vpVisible || (vpHere && vpShowStudy && !vpSingle && vpLocal.prices.length > 0)
  if (vpShown) {
    // ProfileHigh / ProfileLow are the outer edges of the profile's own price
    // range -- the top of the highest bucket and the bottom of the lowest.
    const half = (vpLocal.binSize ?? 0) / 2
    vpValues.poc = vpLocal.poc
    vpValues.vah = vpLocal.vah
    vpValues.val = vpLocal.val
    vpValues.profileHigh = vpLocal.prices.length ? vpLocal.prices[vpLocal.prices.length - 1] + half : null
    vpValues.profileLow = vpLocal.prices.length ? vpLocal.prices[0] - half : null
    for (const key of ["poc", "vah", "val", "profileHigh", "profileLow"] as PlotKey[]) {
      const value = vpValues[key]
      if (vpVisible && vpPlots[key].show && value != null) {
        vpLevels.push({ key, value, label: PLOT_LABEL[key], style: vpPlots[key] })
      }
    }
  }
  // "Show plot names": Plotly has no per-trace on-chart label, so each level
  // gets a small annotation pinned at its right-hand end -- the same thing the
  // reference platform draws beside its plots.
  if (vpShowPlotNames) {
    for (const lv of vpLevels) {
      annotations.push({
        x: 1, xref: "paper", xanchor: "right",
        y: lv.value, yref: "y", yanchor: "middle",
        text: lv.label, showarrow: false,
        font: { size: 9, color: lv.style.color },
        bgcolor: HOVER, borderpad: 2,
      } as Partial<Annotations>)
    }
  }
  // Per-plot "Show bubble": the level's price tagged on the price axis.
  for (const lv of vpLevels) {
    if (lv.style.bubble) annotations.push(bubbleAnnotation(lv.value, lv.style, vpLeftAxis ? "left" : "right"))
  }
  // Per-plot "Show title": name and value in a line at the top of the price panel.
  const vpTitleLine = vpVisible ? titleEntries(vpPlots, vpValues) : ""
  if (vpTitleLine) {
    annotations.push({
      x: 0, xref: "paper", xanchor: "left",
      y: 1, yref: "y domain", yanchor: "top",
      text: vpTitleLine, showarrow: false,
      font: { size: 10, color: "#7dd3fc" },
      bgcolor: HOVER, borderpad: 2,
    } as unknown as Partial<Annotations>)
  }

  // Each level as a trace, so it also appears in the unified tooltip the way the
  // reference panel lists these values. Draw as / Style / Width / Colour apply.
  for (const lv of vpLevels) data.push(levelTrace(lv.label, lv.value, t, lv.style))

  const rowOrder = ["price", ...indicatorRows]
  const dynamicAxes: Record<string, unknown> = {}
  rowOrder.forEach((name, idx) => {
    const suffix = axisSuffix[idx]
    const isPrice = idx === 0
    const isBottom = idx === rowOrder.length - 1
    dynamicAxes[`xaxis${suffix}`] = {
      gridcolor: chartStyle.gridColor ?? GRID, showgrid: gridV,
      ...(chartStyle.scaleLines ? { showline: isBottom, linecolor: chartStyle.scaleLines } : {}),
      // Every row shares the price row's x, but rangebreaks are not inherited
      // through `matches` -- each axis needs its own copy or the indicator
      // panels stay stretched over the skipped periods and drift out of
      // alignment with the candles above them.
      rangebreaks,
      ...(isPrice
        ? {
            showgrid: gridV,
            rangeslider: { visible: false },
            // NO Plotly rangeselector. It floated above the price row with six
            // buttons; ChartRangeBar along the bottom now carries nine, in the
            // reference's order, and writes the same visibleRange the user's
            // zoom and pan write. Two range controls on one chart would drift
            // apart the moment one set a window the other did not know about.
            range: xRange,
          }
        : { matches: "x" }),
      domain: [0, 1] as [number, number],
      anchor: `y${suffix}`,
      showticklabels: isBottom,
      // tickformat forced to time-only -- Plotly's default date-axis
      // behavior auto-inserts a one-off date label (e.g. "Jul 8, 2026") at
      // the start of the axis when ticks span less than a day, which is
      // redundant with the date already in the chart title. An explicit
      // format with no date component suppresses that bookend entirely.
      // Time only suits intraday bars, where a view spans hours. From 2h bars
      // up the default view spans weeks and every tick lands on the same
      // session open, so the ticks read "09:30 09:30 09:30" -- those carry the
      // date instead. Daily and weekly views span months to years, so theirs
      // carry the year too.
      ...(isBottom
        ? { automargin: true, tickfont: { size: chartStyle.textSize, ...(chartStyle.textColor ? { color: chartStyle.textColor } : {}) },
            tickformat: timeTicks(barStepMs(t) >= 20 * 3_600_000 ? "year" : barStepMs(t) >= DEFAULT_WINDOW_MS ? "date" : "time"),
            // Zoomed in to a few candles, Plotly ticked between them and printed
            // each time twice ("14:58 14:58"): tick once per drawn candle instead.
            ...(candleBars.length > 1 && displayWindowMs < 12 * barStepMs(candleBars.map((c) => c.t))
              // One tick on each drawn candle, none between: an even step put ticks on
              // hidden weekends, which Plotly moved onto Monday ("Oct 19, Oct 19").
              ? { tickmode: "array" as const, tickvals: candleBars.map((c) => c.t),
                  // 4h candles under a date-only format read "Oct 19, Oct 19": add the time
                  ...(barStepMs(t) >= DEFAULT_WINDOW_MS && barStepMs(candleBars.map((c) => c.t)) < 20 * 3_600_000
                    ? { tickformat: "%b %d %H:%M" } : {}) } : {}) }
        : {}),
      ...spikeAxis,
    }
    dynamicAxes[`yaxis${suffix}`] = {
      // Volume Delta and CVD get grid lines too: bare bars with two numbers read as empty (2026-11-27).
      gridcolor: chartStyle.gridColorH ?? chartStyle.gridColor ?? GRID, showgrid: gridH && (isPrice || name === "delta" || name === "cvd" || name === "clustercvd"),
      ...(chartStyle.scaleLines ? { showline: true, linecolor: chartStyle.scaleLines } : {}),
      // Chart settings: the scale's text, and the price's decimals.
      ...(isPrice ? { tickfont: { size: chartStyle.textSize, ...(chartStyle.textColor ? { color: chartStyle.textColor } : {}) },
                      ...(chartStyle.precision >= 0 ? { tickformat: `,.${chartStyle.precision}f` } : {}) } : {}),
      // "Left axis" from the reference dialog. Left is Plotly's default, so
      // unticking it moves the price scale to the right-hand side.
      side: (vpLeftAxis ? "left" : "right") as "left" | "right",
      title: { text: rowTitles[name], font: { size: 9, color: INK_DIM } },
      domain: domains[idx], anchor: `x${suffix}`,
      fixedrange: !isPrice,
      ...(freeScale(name) ? { tickformat: ",.0f", nticks: name === "vol" ? 3 : 6, tickfont: { size: 10 } } : {}),
      // Oscillator numbers INSIDE the row, never on its edges: 0 and 100 sat on the
      // borders, so one row's "0" printed over the next row's "100" and the rows'
      // numbers could not be read (user, 2026-11-22).
      ...(!isPrice && !freeScale(name) ? { tickvals: innerTicks(name === "rsi13" ? rsi13Range : [0, 100]), tickfont: { size: 10 } } : {}),
      // Log applies to the PRICE row only: an oscillator is already bounded
      // 0-100 and a log scale on it would be meaningless.
      ...(isPrice && logScale ? { type: "log" as const } : {}),
      // A log axis takes its range as log10 of the price, so handing it the
      // linear range would put the window in the wrong place entirely.
      range: isPrice
        ? (manualY && !logScale ? manualY : logScale && priceYRange
            ? [Math.log10(Math.max(1e-9, priceYRange[0])), Math.log10(Math.max(1e-9, priceYRange[1]))]
            : priceYRange)
        : rowRange(name),
    }

    // THE ROW'S CURRENT READING, as the reference draws it: horizontal, at the
    // top-left inside the row. The y-axis title is rotated and cannot hold a
    // number without colliding with its neighbours, which is why this is an
    // annotation rather than part of the title.
    //
    // Anchored to THIS ROW'S OWN AXIS DOMAIN (`y<suffix> domain`), not to a
    // paper offset indexed by position -- that put every label one panel above
    // the one it described, because the domain list is not in the same order
    // as the row list. Tied to the axis, the label cannot land on the wrong
    // row however the studies are switched on and off.
    const label0 = rowLabel[name]
    // Chart settings > Status line > Indicators: titles on or off, the lengths in them on or off.
    const label = label0 && chartStyle.indTitles ? { ...label0, text: chartStyle.indInputs ? label0.text : label0.text.replace(/\s*\([^)]*\)/g, "") } : null
    if (label) {
      // Click the label to fold the row to a slim bar, again to open it (2026-11-29).
      annotations.push({
        name: `row:${name}`, captureevents: true,
        hovertext: isFolded(name) ? `Open ${label.text}` : `Fold ${label.text}`,
        text: `<b>${isFolded(name) ? "▸" : "▾"} ${label.text}</b>`,
        xref: "x domain" as Annotations["xref"],
        yref: `y${suffix} domain` as Annotations["yref"],
        x: 0.004, xanchor: "left",
        y: 0.97, yanchor: "top",
        showarrow: false, align: "left",
        // One header style for every row (2026-11-27): a pill outlined in the row's colour.
        font: { size: 11, color: label.color, family: "Arial" },
        bgcolor: "rgba(10,14,22,0.92)", bordercolor: label.color, borderwidth: 1, borderpad: 3,
      } as Partial<Annotations>)
    }
  })


  // Overlay axis for the profile. Reversed so bars extend leftward from the
  // right edge; capped so the histogram occupies at most a third of the width.
  if (vpVisible) {
    // Width % of box scales the old cap (90% = as before); placement left grows from the left edge.
    const span = vpLongest * 4.6 * 90 / Math.min(100, Math.max(1, ss.vp.widthPct))
    dynamicAxes["xaxis9"] = {
      overlaying: "x", side: "top", anchor: "y",
      range: ss.vp.placement === "left" ? [0, span] : [span, 0],     // reversed; 4.6x cap => bars use <= ~1/4.6 width,
                                    // which keeps them clear of the right-hand price scale
      showgrid: false, zeroline: false, showticklabels: false,
      fixedrange: true,
    }
  }


  // The Plotly top margin, in pixels. It holds the range selector and the
  // ZigZag swing headers, and the indicator readout overlay is positioned
  // from it so it starts below both rather than on top of them.
  // 76: three lines of title (Swing + tag, 10 Leg Dev, 3 Leg Dev) above the plot.
  const marginTop = hasSwingHeaders ? 34 + extraHeaderRows * HEADER_ROW_PX : 38

  // Zoomed out, the 3 Leg circles piled on top of each other (2026-11-14). A 3 Leg number
  // that would land on one already drawn is pushed further out (numberOffsets), never
  // dropped: sir found v and ix missing on 6 Jan 2022 1m (2026-12-09).

  // ── Swing numbers: white, in a circle, just outside the candle ──────────
  // Sir, 2026-11-12: one style for every number (white, in a round circle),
  // big swings a little larger than small ones, nothing covering the candle.
  // The circle sits a fixed number of PIXELS above a high / below a low, so
  // it is converted to price through the price row's current scale; the dot
  // on the wick tip (drawn with the swing traces) marks the touch itself.
  // The swing key lives in the Legend menu (user, 2026-11-29: the corner tag cluttered the chart).

  if (swingLabels.length && priceYRange) {
    const hostH = plotHostRef.current?.clientHeight || 700
    const priceRowPx = measuredPriceRowPx ?? Math.max(60, (hostH - marginTop - 18) * (domains[0][1] - domains[0][0]))
    // On a log scale a pixel is a constant RATIO of price, not an amount.
    // The range the price axis really draws: a price axis dragged / zoomed by hand (manualY)
    // used to be ignored here, so every number and tag was spaced for the wrong scale and
    // landed on its wick dot and its neighbour (2026-12-10, "candles not tagged properly").
    const yDrawn = manualY && !logScale ? manualY : priceYRange
    const lo = Math.max(1e-9, yDrawn[0]), hi = Math.max(lo * 1.000001, yDrawn[1])
    const pricePerPx = (hi - lo) / priceRowPx
    const log10PerPx = (Math.log10(hi) - Math.log10(lo)) / priceRowPx
    const shifted = (price: number, px: number) =>
      logScale ? price * Math.pow(10, px * log10PerPx) : price + px * pricePerPx
    // Rings and HH / HL tags in white, no green / red (user, 2026-12-12); above or below the
    // candle says high or low, and the level reads from the circle's size and its tinted fill.
    const edge = (p: (typeof swingLabels)[number]) => drawnCandleAt.has(p.x)
      ? (p.type === "H" ? Math.max(p.price, drawnCandleAt.get(p.x)!.h) : Math.min(p.price, drawnCandleAt.get(p.x)!.l))
      : p.price
    const k = markScale(priceRowPx)
    // A tag's font has a floor (8 px) while the circles shrink with k: its centre sits half
    // its real height plus 3 px beyond the circle, so the two never touch at any size.
    // A tag's real height: its text line (1.3 x font) plus borderpad and border (measured ~19 px at 10.5).
    const tagFont = Math.max(8, 10.5 * k), tagH = tagFont * 1.3 + 6, tagGap = tagH / 2 + 3
    const LEVELS = [
      { name: "10 Leg", pick: (p: (typeof swingLabels)[number]) => p.big && !p.fine, size: 26 * k, font: 13 * k, fill: "#1e2327", ring: 2.2 },
      { name: "3 Leg", pick: (p: (typeof swingLabels)[number]) => !p.big && !p.fine, size: 22 * k, font: 11.5 * k, fill: "#2b250c", ring: 1.8 },
      { name: "1 Leg", pick: (p: (typeof swingLabels)[number]) => !!p.fine, size: 18 * k, font: 10 * k, fill: "#2c1022", ring: 1.4 },
    ]
    // Every circle and HH / HL tag as a box in pixels (0,0 = the price row's top
    // left), so a "Swing B starts" box can be put where it covers none of them.
    const tagWin = xWindowMs(tShown, viewShown, defaultWindow, chartStyle.rightSpace)
    const xPx = (time: string) => (screenFraction(new Date(time).getTime(), tagWin) ?? -9) * plotAreaPx
    const yPx = (price: number) => logScale
      ? (Math.log10(hi) - Math.log10(Math.max(1e-9, price))) / log10PerPx
      : (hi - price) / pricePerPx
    type Box = { x0: number; x1: number; y0: number; y1: number }
    const taken: Box[] = []
    const around = (cx: number, cy: number, halfW: number, halfH: number): Box =>
      ({ x0: cx - halfW, x1: cx + halfW, y0: cy - halfH, y1: cy + halfH })
    // Every other marker on the price row (trade entries and exits) is placed first, so the swing
    // numbers and tags keep clear of it: an exit cross sat under a HH tag (11 Apr 2025 1m,
    // 2026-12-12), and a start box covered an Exit marker on 4h (2026-11-13).
    for (const tr of data as unknown as { meta?: { place?: { anchor: number; up: boolean; n: number }[] }; y?: unknown[] }[]) {
      const place = tr.meta?.place
      if (place && tr.y && place.length === tr.y.length) tr.y = place.map((q) => shifted(q.anchor, (q.up ? 1 : -1) * (9 + q.n * 15)))
    }
    for (const tr of data as unknown as { type?: string; mode?: string; yaxis?: string; x?: unknown[]; y?: unknown[]; marker?: { size?: number | number[] } }[]) {
      if (tr.type !== "scatter" || !String(tr.mode ?? "").includes("markers") || (tr.yaxis ?? "y") !== "y" || !tr.x || !tr.y) continue
      tr.x.forEach((x, n) => {
        const size = Array.isArray(tr.marker?.size) ? tr.marker.size[n] : tr.marker?.size ?? 6
        const y = tr.y![n]
        if (size >= 8 && typeof y === "number" && x != null) taken.push(around(xPx(String(x)), yPx(y), size / 2 + 4, size / 2 + 4))   // + room so nothing touches it
      })
    }

    // Detail by the room on screen (full chart check, 2026-12-12: 60 days of 4h drew hundreds of
    // numbers, tags and start boxes over the candles). The average gap between neighbouring points
    // decides: roomy -- everything; crowded -- no 3 Leg numbers and no tags (their lines stay);
    // very crowded -- no start boxes either, only the 10 Leg numbers. Zooming in brings it all back;
    // the crosshair box still names every point.
    const onScreen = (q: (typeof swingLabels)[number]) => { const x = xPx(q.x); return x >= 0 && x <= plotAreaPx }
    const gapPx = (n: number) => (n ? plotAreaPx / n : Infinity)
    const gap10 = gapPx(swingLabels.filter((q) => q.big && !q.fine && onScreen(q)).length)
    const gap3 = gapPx(swingLabels.filter((q) => !q.big && !q.fine && onScreen(q)).length)
    const gap1 = gapPx(swingLabels.filter((q) => q.fine && onScreen(q)).length)
    // the circle sizes (3 Leg ~22 px, 1 Leg ~18 px): 34 / 30 hid every 3 Leg number on an
    // ordinary 75-minute 1m view once every swing was counted (11 Apr 2025, 2026-12-12)
    const show3 = gap3 >= 22, show1 = gap1 >= 18, showTags = gap10 >= 46 && (show3 || gap10 >= 60), showStarts = gap10 >= 70
    // Swing tags off (or too crowded for them): the numbers are placed and drawn without their HH / HL tag.
    if (!swingTagsOn || !showTags) for (const q of swingLabels) q.structure = undefined
    for (const lv of LEVELS) {
      // Long numerals (xviii) grow their circle instead of spilling out of it -- up to 5 letters. Longer
      // ones (cclxxxvii: 308 3 Leg swings in one 10 Leg leg, 7 Apr 2025 1m) made circles that covered
      // the candles: they get a box sized to the text, as tall as the plain circle (2026-12-13).
      // 3 Leg numerals in a face whose "l" (50) has a tail: in Arial Black "liv" read as "Iiv" (user, 2026-12-13)
      const numeralFont = lv.name === "3 Leg" ? "Trebuchet MS, Consolas, monospace" : "Arial Black, Arial"
      const long = (p: (typeof swingLabels)[number]) => p.label.length > 5
      const sizeOf = (p: (typeof swingLabels)[number]) => long(p) ? lv.size : lv.size + Math.max(0, p.label.length - 2) * 6 * k
      const halfWOf = (p: (typeof swingLabels)[number]) => long(p) ? (p.label.length * lv.font * 0.62 + 8) / 2 : sizeOf(p) / 2
      const dir = (p: (typeof swingLabels)[number]) => (p.type === "H" ? 1 : -1)
      const pts = swingLabels.filter((p) => lv.pick(p) && nearShown(p.x) && (lv.name !== "3 Leg" || show3) && (lv.name !== "1 Leg" || show1))
      if (!pts.length) continue
      // Extra pixels outward per number, every level: the number and its HH / HL tag are placed
      // as ONE block, so neither lands on another point's number or tag. Zoomed out, two 10 Leg
      // numbers on one merged candle overlapped, and a 3 Leg xx sat on a neighbour's LH tag
      // (all 31 dates x 11 timeframes checked in the app, 2026-12-10).
      const offs = numberOffsets(pts.map((p) => {
        const r = sizeOf(p) / 2
        const cx = xPx(p.x), cy = yPx(shifted(edge(p), dir(p) * (r + 5)))
        if (!p.structure) return around(cx, cy, halfWOf(p), r)
        const reach = r + tagGap + tagH / 2          // circle centre to the tag's outer edge
        const halfW = Math.max(halfWOf(p), 6 + p.structure.length * 4.5)
        return p.type === "H"
          ? { x0: cx - halfW, x1: cx + halfW, y0: cy - reach, y1: cy + r }
          : { x0: cx - halfW, x1: cx + halfW, y0: cy - r, y1: cy + reach }
      }), taken, pts.map(dir), lv.size * 0.6, 16, [-80, plotAreaPx + 80])
      const out = new Map(pts.map((p, n) => [p, offs[n]]))
      // A number pushed out of a crowd keeps a thin line to its own candle, so it is never read as
      // another candle's (11 Apr 2025 1m: "ii" 95 px above its candle, 2026-12-12).
      for (const p of pts) {
        const o = out.get(p) ?? 0
        if (o <= 18 || !nearShown(p.x)) continue
        shapes.push({ type: "line", xref: "x", yref: "y", x0: p.x, x1: p.x,
                      y0: shifted(edge(p), dir(p) * 3), y1: shifted(edge(p), dir(p) * (o + 5)),
                      line: { color: INK_DIM, width: 1, dash: "dot" }, layer: "above" })
      }
      for (const p of pts) {
        const r = sizeOf(p) / 2, o = out.get(p) ?? 0
        const px = xPx(p.x)
        if (px < -80 || px > plotAreaPx + 80) continue     // off screen: nothing to keep clear of
        taken.push(around(xPx(p.x), yPx(shifted(edge(p), dir(p) * (r + 5 + o))), halfWOf(p), r))
        if (p.structure) {
          taken.push(around(xPx(p.x), yPx(shifted(edge(p), dir(p) * (sizeOf(p) + 5 + o + tagGap))), 6 + p.structure.length * 4.5, tagH / 2))
        }
      }
      const circles = pts.filter((p) => !long(p))
      data.push({
        type: "scatter", mode: "text+markers",
        x: circles.map((p) => p.x),
        y: circles.map((p) => shifted(edge(p), dir(p) * (sizeOf(p) / 2 + 5 + (out.get(p) ?? 0)))),
        marker: { symbol: "circle", size: circles.map(sizeOf), color: lv.fill,
                  line: { color: INK, width: lv.ring } },   // white ring, no green / red (user, 2026-12-12)
        text: circles.map((p) => p.label), textposition: "middle center",
        textfont: { color: "white", size: lv.font, family: numeralFont },
        // The crosshair's box names every point on the candle; a Plotly tooltip
        // here drew a second box on top of it (2026-11-13).
        showlegend: false, cliponaxis: false, hoverinfo: "skip",
        xaxis: "x", yaxis: "y",
      } as unknown as Data)
      for (const p of pts.filter(long)) {
        annotations.push({
          x: p.x, xref: "x", y: shifted(edge(p), dir(p) * (sizeOf(p) / 2 + 5 + (out.get(p) ?? 0))), yref: "y",
          text: p.label, showarrow: false, yanchor: "middle",
          font: { size: lv.font, color: "white", family: numeralFont },
          bgcolor: lv.fill, bordercolor: INK, borderwidth: lv.ring,
          borderpad: Math.max(1, (lv.size - lv.font * 1.3) / 2 - lv.ring),
        } as Partial<Annotations>)
      }
      // HH / HL / LH / LL as a coloured tag beyond the circle, on every level: the 1 Leg a, b
      // had none and read as untagged candles (2026-12-09). At any row height: under 220 px they
      // were all dropped, and three rows of swing titles crossed that (2026-12-11, "vacant candles").
      for (const p of pts.filter((q) => q.structure)) {
        annotations.push({
          x: p.x, xref: "x", y: shifted(edge(p), dir(p) * (sizeOf(p) + 5 + (out.get(p) ?? 0) + tagGap)), yref: "y",
          text: `<b>${p.structure}</b>`, showarrow: false, yanchor: "middle",
          // white text in a white outline, no green / red fill (user, 2026-12-12)
          font: { size: tagFont, color: INK, family: "Arial" },
          bgcolor: BG, bordercolor: INK, borderwidth: 1, borderpad: 2,
        } as Partial<Annotations>)
      }
    }

    // ── Where each swing starts (2026-11-12) ──────────────────────────────
    // A tag in the swing's own colour -- the colour of its title above the
    // chart -- with the direction: "▲ Swing B starts" / "▼ Swing B starts".
    // It tries spots beside the point first (the new swing moves away from that
    // price, so it is usually empty), then higher and further out, and takes
    // the first that covers no circle, tag or other start box and stays inside
    // the price row -- a fixed spot overlapped titles and points (2026-11-13).
    for (const st of swingLabelsOn && showStarts ? swingStarts(zz10) : []) {
      if (!nearShown(st.t)) continue
      const color = SWING_COLORS[(st.swing - 1) % SWING_COLORS.length]
      const text = `${st.up ? "▲" : "▼"} Swing ${swingName(st.swing)} starts`
      const px = xPx(onDisplayCandle([st.t], candleTimes)[0]), py = yPx(drawnEdge(st))
      const halfW = (text.length * 8.6 + 16) / 2, halfH = 14
      const out = st.type === "H" ? -1 : 1      // screen pixels grow downward
      // Nearest first: beside the point, then further out and higher -- and on the other side of the
      // point too. With only one side to try, a crowded view left it on an HL tag (11 Apr 2025 1m,
      // 2026-12-12). Never straight above or below the point: its arrow ran down through the
      // swing's number (6 Jan 2022 5m, "1" at 09:30).
      const spots: [number, number][] = [out, -out].flatMap((side) =>
        [26, 64, 100, 140, 180].flatMap((dy) =>
          [100, -100, 170, -170, 240, -240, 310, -310, 380, -380].map((dx): [number, number] => [dx, dy * side])))
        .sort((a, b) => Math.hypot(a[0], a[1] * 1.5) - Math.hypot(b[0], b[1] * 1.5))
      const cost = ([dx, dy]: [number, number]) => {
        const bx = around(px + dx, py + dy, halfW + 4, halfH + 4)   // keep a small gap, not just no overlap
        const outside = bx.x0 < 0 || bx.x1 > plotAreaPx || bx.y0 < 0 || bx.y1 > priceRowPx ? 1e9 : 0
        // and its arrow, from the box to the point, crossing a number or tag (6 May 2010 5m: the
        // "Swing C starts" arrow ran over the LH of 2) -- sampled along the line
        let crossed = 0
        for (let k = 1; k < 10; k++) {
          const ax = px + dx * (1 - k / 10), ay = py + dy * (1 - k / 10)
          if (taken.some((o) => ax > o.x0 && ax < o.x1 && ay > o.y0 && ay < o.y1)) crossed++
        }
        return outside + crossed * 400 + taken.reduce((sum, o) =>
          sum + Math.max(0, Math.min(bx.x1, o.x1) - Math.max(bx.x0, o.x0)) * Math.max(0, Math.min(bx.y1, o.y1) - Math.max(bx.y0, o.y0)), 0)
      }
      let best = spots[0], bestCost = cost(best)
      for (const sp of spots.slice(1)) {
        if (bestCost === 0) break
        const c = cost(sp)
        if (c < bestCost) { best = sp; bestCost = c }
      }
      taken.push(around(px + best[0], py + best[1], halfW, halfH))
      annotations.push({
        x: onDisplayCandle([st.t], candleTimes)[0], y: drawnEdge(st), xref: "x", yref: "y", text,
        showarrow: true, arrowhead: 2, arrowsize: 1, arrowwidth: 1.2, arrowcolor: color,
        ax: best[0], ay: best[1], standoff: 29,
        font: { size: 12, color, family: "Arial Black, Arial" }, bgcolor: BG, bordercolor: color, borderwidth: 2, borderpad: 5,
      } as Partial<Annotations>)
    }
  }

  // THE FLOOR GROWS WITH THE STUDIES. It was a flat 420px, which is fine for
  // the price panel and three oscillators and hopeless for four: switching MFI
  // on at an 800px window squeezed every row to about 25px, and the row labels
  // -- "RSI (2) 68.00", "StochRSI 14 14 3 3 16.51 26.82" -- overlapped each
  // other into noise.
  //
  // 58px is the least a 0-100 oscillator can be and still show its three grid
  // labels without them colliding. Below the floor the container stops
  // shrinking and the page scrolls instead, which is the honest trade: a row
  // you have to scroll to is readable, a row crushed to 25px is not.
  const OSC_ROW_MIN = 84
  const PRICE_MIN = 240
  const FOLDED_ROW_PX = 26
  const chartMinHeight = PRICE_MIN + indicatorRows.reduce((n, r) => n + (isFolded(r) ? FOLDED_ROW_PX : OSC_ROW_MIN), 0) + marginTop + 30

  // thinkorswim's value tags: each study's latest reading on its own row's
  // scale, in the line's colour. Pinned inside the row's range so a tag can
  // never float into the row above; the text keeps the true value.
  const drawnSeries = seriesByAxis(data as unknown as Parameters<typeof seriesByAxis>[0], t)
  const tagSide = vpLeftAxis ? "left" : "right"
  const pushTag = (value: number | null | undefined, color: string, yref: string, digits: number,
                   range?: readonly [number, number], signed = false) => {
    if (value == null || !Number.isFinite(value)) return
    const y = range ? Math.min(Math.max(value, range[0]), range[1]) : value
    annotations.push({
      x: tagSide === "left" ? 0 : 1, xref: "paper", xanchor: tagSide === "left" ? "right" : "left",
      y, yref: yref as Annotations["yref"], yanchor: "middle", showarrow: false,
      // Delta's latest value with its sign, so "+152" reads as buyers ahead, "-152" sellers.
      text: (signed && value > 0 ? "+" : "") + formatReadoutNumber(value, digits), font: { size: 10, color: "#0b0c10" },
      bgcolor: color, borderpad: 2,
    } as Partial<Annotations>)
  }
  const lastBar = bars[bars.length - 1]
  if (lastBar && chartStyle.lastLabel) pushTag(lastBar.c, lastBar.c >= lastBar.o ? GREEN : RED, "y", chartStyle.precision < 0 ? 2 : chartStyle.precision, priceYRange)
  for (const name of indicatorRows) {
    const axis = `y${suffixOf(name)}`
    const range = rowRange(name)
    for (const s of drawnSeries.get(axis) ?? []) {
      if (s.label === "Delta %" || s.label === "Delta Avg (20)") continue  // not this row's latest Delta
      const lastDelta = (indicators.delta ?? []).at(-1) ?? 0
      const color = s.color ?? (name === "vol" ? volumeBarColors(bars.map((b) => b.c)).at(-1)!
        : name === "delta" ? (lastDelta >= 0 ? ss.delta.bigUp : ss.delta.bigDown) : "#e5e7eb")
      if (chartStyle.indValues) pushTag(lastReading(s.values as (number | null)[]), color, axis, s.digits, range, name === "delta")
    }
  }

  // Compare: the other symbol's closes on their own scale over the price row,
  // fitted to the bars on screen as the price scale is.
  let compareAxis: Record<string, unknown> | null = null
  if (compareQ.data && chartStyle.compare) {
    const cmp = compareQ.data
    data.push({ type: "scatter", mode: "lines", x: cmp.t, y: cmp.c, name: cmp.symbol, showlegend: false,
                hoverinfo: "skip", line: { color: COMPARE_COLOR, width: 1.3 }, xaxis: "x", yaxis: "y10" } as unknown as Data)
    const shown = cmp.c.filter((_, i) => {
      const ms = new Date(cmp.t[i]).getTime()
      return ms >= axisStartMs && ms <= axisEndMs
    })
    const lo = shown.length ? Math.min(...shown) : undefined
    const hi = shown.length ? Math.max(...shown) : undefined
    compareAxis = {
      overlaying: "y", side: vpLeftAxis ? "right" : "left", showgrid: false, automargin: true, fixedrange: true,
      tickfont: { size: 10, color: COMPARE_COLOR }, title: { text: cmp.symbol, font: { size: 10, color: COMPARE_COLOR } },
      ...(lo != null && hi != null ? { range: [lo - (hi - lo) * 0.03 - 0.01, hi + (hi - lo) * 0.03 + 0.01] } : {}),
    }
  }

  // A folded row draws nothing but its label: its traces, levels and value tags are hidden.
  const foldedAxes = new Set(indicatorRows.filter(isFolded).map((r) => `y${suffixOf(r)}`))
  if (foldedAxes.size) {
    for (const d of data) if (foldedAxes.has((d as { yaxis?: string }).yaxis ?? "")) (d as { visible?: boolean }).visible = false
    for (let k = shapes.length - 1; k >= 0; k--) if (foldedAxes.has(String(shapes[k].yref ?? ""))) shapes.splice(k, 1)
    for (let k = annotations.length - 1; k >= 0; k--) if (foldedAxes.has(String(annotations[k].yref ?? ""))) annotations.splice(k, 1)
    for (const ax of foldedAxes) {
      const key = `yaxis${ax.slice(1)}`
      const cur = dynamicAxes[key] as Record<string, unknown> | undefined
      if (cur) dynamicAxes[key] = { ...cur, showticklabels: false, showgrid: false, zeroline: false, ticks: "" }
    }
  }

  const layout: Partial<Layout> = {
    // Plotly's title defaults to yref:"container" (positioned against the
    // WHOLE figure, margins included) while the range-selector buttons
    // position against the price axis's own "paper" (just that row's
    // domain) -- two different coordinate systems, which is why matching
    // y-numbers didn't land them on the same visual row last time (title
    // ended up higher, buttons lower/colliding with the swing labels).
    // Forcing the title onto yref:"paper" too makes both reference the same
    // anchor point (top of the price row), so the same y now means the same
    // row for both.
    // title's yref:"paper" scales against the whole plotting area (all 4
    // rows combined); the range-selector's y scales against just the price
    // row's own (smaller) domain -- so the same raw y number isn't the same
    // physical offset for both. y:1.02 here vs. rangeSelectorY (1.06) for
    // the buttons is a hand-tuned attempt to land them in the same visual
    // strip; nudge these two numbers together if a screenshot shows they're
    // still offset.
    // "Show input names": the reference platform appends the study's inputs to
    // its on-chart label, e.g. VolumeProfile(AUTOMATIC, 1.0, CHART, 1, ...).
    // NO PLOTLY TITLE. ChartHeader above the plot carries the instrument, the
    // interval and the exchange, and the strategy name and run date are in the
    // status bar -- a second title stacked over the same chart was the
    // reference's one plus one, and it cost the price panel two lines of
    // height. The Volume Profile input string went with it: it is editable in
    // that study's own settings panel, which is where it belongs.
    title: { text: "" },
    paper_bgcolor: chartStyle.background ?? (chartStyle.maroon ? MAROON_BG : BG), plot_bgcolor: chartStyle.background ?? (chartStyle.maroon ? MAROON_BG : BG),
    // The app's own face (2026-12-18): unset, every label without its own fell back to the library's
    // "Open Sans", missing on Windows, and printed in an odd substitute.
    font: { color: INK, family: '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif' },
    // Driven by the drawing rail. "pan" until a tool is picked, which is the
    // behaviour the chart had before the rail existed.
    dragmode: dragMode, hovermode: "closest",
    // Dark, like the Data panel: a point's own colour (white for swing dots) made a glaring white box (2026-12-03).
    hoverlabel: { bgcolor: "#0f1112", bordercolor: "#334155", font: { color: "#e5e7eb", size: 12 } },
    // Style for shapes drawn from here on, so a user's trend line reads as
    // theirs rather than as one of the chart's own study lines.
    //
    // Cast: `newshape` and `activeshape` are real Plotly layout keys and have
    // been since the drawing tools shipped, but they are missing from the
    // plotly.js TypeScript definitions. The cast is for the typings' gap, not
    // for a property Plotly will ignore.
    ...({
      newshape: { line: { color: "#38bdf8", width: 1.5 }, opacity: 0.9 },
      activeshape: { fillcolor: "rgba(56,189,248,0.12)" },
    } as Partial<Layout>),
    // Plotly's own NATIVE legend, on -- matches api/report/charts.py's
    // _base_layout exactly (same bgcolor/borderwidth, default position, no
    // custom overlay component). Custom-built alternatives (a floating
    // ChartLegendCard overlay, a tab-row toggle button) were both tried and
    // didn't work as well as just using what the static HTML report
    // already does successfully.
    showlegend: legendOnChart,
    // ── THE LEGEND, AND WHY IT STOPPED SITTING ON THE PRICE LADDER ────────
    //
    // It was positioned in PAPER coordinates (x: 1.055), which are a fraction
    // of the PLOT's width -- so the gap it left for the price labels grew and
    // shrank with the window. Measured at 1494x832 the y-axis ticks ended at
    // x=1029 and the legend box started at x=1031: two pixels, at that one
    // size, by luck rather than by construction.
    //
    // xref "container" measures from the edge of the FIGURE instead, so the
    // legend always occupies the same strip whatever the width, and the right
    // margin below reserves exactly that strip plus the labels' own. The two
    // numbers are declared together at LEGEND_W / AXIS_W so they cannot drift
    // apart.
    //
    // The box is also slimmer: 10px type instead of the 12px default, a
    // constant marker size so a thick trace cannot widen the column, and a
    // transparent ground now that it no longer overlaps anything it needs to
    // be legible against.
    legend: {
      bgcolor: "rgba(0,0,0,0)", borderwidth: 0,
      xref: "container", x: 1, xanchor: "right",
      yref: "paper", y: 1, yanchor: "top",
      font: { size: 10, color: INK },
      itemsizing: "constant",
      itemwidth: 30,
      tracegroupgap: 3,
    } as unknown as Partial<Plotly.Legend>,
    // t trimmed from 95 -> 88 -- less unnecessary top padding above the
    // range-selector/title strip, closer to the top edge of the chart. b
    // trimmed 32 -> 24 too -- the bottom axis now shows time-only labels
    // (no more redundant date), which need less reserved height.
    // t trimmed 94 -> 74: the range-selector no longer occupies a band of its
    // own between the modebar and the title, so that row's worth of reserved
    // space is returned to the plotting area -- which is where the indicator
    // rows get back most of the height the larger PRICE_WEIGHT took from them.
    // t trimmed again 74 -> 62 (and 23 -> 21 per stacked header row): that
    // strip is reserved space above the plot, so every pixel taken off it is
    // a pixel the candles get. Kept a modest step on purpose -- the title and
    // the swing headers are positioned as PAPER fractions, so a taller paper
    // shrinks the gap between them in real pixels, and cutting too hard here
    // is what re-creates the title-collides-with-header bug this block has
    // already been through twice.
    // SIDES FOLLOW THE AXIS. The price scale sits on the right by default now,
    // and its labels need the 50px there instead of on the left -- at r: 20
    // they were clipped to "45" and drawn on top of the volume profile.
    // THE LEGEND NEEDS ITS OWN STRIP, and only while it is on.
    //
    // This margin used to reserve the axis labels alone, on the reasoning that
    // "Plotly already shrinks the plotting area to make room for a legend
    // anchored outside it". That is true of a PAPER-referenced legend. This
    // one is xref:"container" (see the legend block below, which moved to
    // container coords so its strip stopped scaling with the window), and a
    // container-referenced legend floats over the figure -- Plotly reserves
    // nothing for it. So with the legend on, it sat straight on top of the
    // price ladder: measured -20px, i.e. a 20px overlap, which is what
    // e2e/dashboard.spec.ts catches.
    //
    // Adding LEGEND_W only when legendOnChart is true keeps the old behaviour
    // exactly when the legend is off -- which is the default and the common
    // case -- so the chart does not lose 104px of width to a legend that is
    // not being drawn.
    margin: {
      l: vpLeftAxis ? AXIS_W + (legendOnChart && vpLeftAxis ? LEGEND_W : 0) : 14,
      r: (vpLeftAxis ? 14 : AXIS_W) + (legendOnChart && !vpLeftAxis ? LEGEND_W : 0) + compositeWidth,
      t: marginTop,
      b: 18,
    },
    // No fixed height here on purpose -- the wrapping container stretches to
    // fill the available vertical space (matching the taller right-panel
    // column), and autosize + the Plot's own height:100% style pick that up.
    autosize: true,
    ...(dynamicAxes as Partial<Layout>),
    ...(compareAxis ? { yaxis10: compareAxis } as Partial<Layout> : {}),
    // The chart's own shapes first, the user's drawings on top, so a trend
    // line is never hidden behind a value-area band. The counts are recorded
    // here, at the one place that knows the split, for handleRelayout's slice.
    shapes: ((): Layout["shapes"] => {
      // Alert levels count as the chart's own: the user did not draw them
      // with the rail, and the eraser must not treat them as a drawing.
      const own = [...shapes, ...alertShapes]
      builtInShapeCount.current = own.length
      // While a draw tool is active the user's earlier drawings are not
      // editable: a drag that starts on one would otherwise grab and move it
      // instead of drawing the new shape -- an ellipse started inside a
      // rectangle drew nothing. Pan and the other modes can still move them.
      const drawing = dragMode.startsWith("draw")
      return [...own, ...userShapes.map((sh) => ({ ...sh, editable: !drawing }))] as Layout["shapes"]
    })(),
    annotations: ((): Layout["annotations"] => {
      builtInNoteCount.current = annotations.length
      return [...annotations, ...levelBoxes, ...userNotes] as Layout["annotations"]
    })(),
  }

  /**
   * Everything currently drawn on the price panel, with its colour, the way
   * it is drawn, and its latest reading where it has one.
   *
   * Built from the same state and the same style objects that produced the
   * traces above -- the ZigZag colours, the swing-circle colours and the
   * marker shapes are the literals the traces use. A legend holding its own
   * copy of the palette is a legend that will eventually describe a colour
   * the chart stopped using.
   *
   * Only what is actually ON appears. A key listing a study you switched off
   * is a key you have to second-guess.
   */
  const legendEntries: LegendEntry[] = []
  for (const k of EMA_KEYS) {
    const set = ss[k], last = lastReading(emaLines[k])
    if (!emaShown[k] || !emaLines[k].some((v) => v != null)) continue
    legendEntries.push({ label: `EMA ${k.slice(3)}`, color: set.color, kind: "line",
                         value: !set.statusValue ? "" : set.precision < 0 || last == null ? fmtPrice(last) : last.toFixed(set.precision) })
  }
  if (vwapOn && vwapHasData) {
    legendEntries.push(
      { label: "VWAP", color: vwapStyle.vwap.color, kind: "line",
        note: `session anchored, resets ${vwapTimeframe.toLowerCase()}`,
        value: !vwapSet.statusValue ? "" : vwapSet.precision < 0 ? fmtPrice(lastReading(vw.mid)) : lastReading(vw.mid)?.toFixed(vwapDp) ?? "" },
      ...bandsNow.flatMap((b) => [
        { label: `VWAP Upper +${b.level.toFixed(1)}${vwapUnit}`, color: b.colors.upper,
          kind: "band" as const, value: fmtPrice(b.upper) },
        { label: `VWAP Lower -${b.level.toFixed(1)}${vwapUnit}`, color: b.colors.lower,
          kind: "band" as const, value: fmtPrice(b.lower) },
      ]),
    )
  }
  if (vpHere) {
    legendEntries.push({ label: "Volume Profile", color: "rgb(56,189,248)", kind: "band",
                         note: "value area darker than the rest" })
  }
  if (showZigzag) {
    legendEntries.push(
      { label: "ZigZag (3L)", color: "#f0c040", kind: "dot", note: "3 Leg swings, numbered i, ii, iii" },
      { label: "ZigZag (1L)", color: "#f472b6", kind: "dot", note: "1 Leg swings, lettered a, b, c (zoom in to see)" },
      { label: "ZigZag (10L)", color: "#2196f3", kind: "dot", note: "10 Leg swings, numbered 1, 2, 3" },
      { label: "HH / HL / LH / LL", color: "#e5e7eb", kind: "marker", symbol: "circle",
        note: "higher high, higher low, lower high, lower low; green tag = a high, red = a low; hover any circle for its details" },
      ...(swingLevelsOn ? [
        { label: "Volume Breakeven", color: "#e5e7eb", kind: "line" as const,
          note: "line with a dot: the swing's average price, weighted by volume; green = buyers in control, red = sellers" },
        { label: "50% Equilibrium", color: "#9ca3af", kind: "band" as const,
          note: "light band from the swing's middle to its Volume Breakeven" },
      ] : []),
      { label: "Swing High", color: "#ff6b6b", kind: "marker", symbol: "circle",
        note: "numbered circle at the high" },
      { label: "Swing Low", color: "#69f0ae", kind: "marker", symbol: "circle",
        note: "numbered circle at the low" },
    )
  }
  if (liveSignals.length) {
    legendEntries.push({ label: "Live signal", color: INK, kind: "marker", symbol: "diamond",
                         note: "the strategy on bars after the run; ringed green to buy, red to sell" })
  }
  if (trades.length && !clusterOn) {
    legendEntries.push(
      { label: "Long Entry", color: GREEN, kind: "marker", symbol: "triangle-up" },
      { label: "Exit", color: RED, kind: "marker", symbol: "x",
        note: "green when the trade won, red when it lost" },
    )
  }
  // Every other line on the chart, dotted or dashed, and the order-flow rows (2026-12-02:
  // "each and every line ... whether it is dotted ... in the legend or not?").
  if (nowStatus) {
    legendEntries.push({ label: "Swing ends here", color: "#ef4444", kind: "dash",
                         note: "dashed flat line: a close through it ends the current swing; red in an up swing, green in a down swing" })
  }
  if (showZigzag) {
    legendEntries.push({ label: "Swing box", color: "#a78bfa", kind: "dot", note: "dotted outline around each swing, in its swing's colour" })
  }
  if (alerts.some((a) => !symbol || a.symbol === symbol)) {
    legendEntries.push({ label: "Price alert", color: "#f59e0b", kind: "dash", note: "dashed flat line at an alert's price" })
  }
  if (eventsOn) {
    legendEntries.push({ label: "Economic event", color: "#f59e0b", kind: "dot", note: "dotted upright line; amber = high impact, blue = medium" })
  }
  if (userShapes.some((u) => u.type === "line")) {
    legendEntries.push({ label: "Your drawn line", color: "#38bdf8", kind: "dot", note: "lines drawn with the drawing tools" })
  }
  if (oscillatorRows.length) {
    legendEntries.push({ label: "OverBought / OverSold", color: LEVEL_LINE, kind: "line", note: "flat lines on the RSI(2), StochRSI, RSI(13) and MFI rows" })
  }
  if (deltaRow) {
    legendEntries.push(
      { label: `Volume Delta under ±${ss.delta.filter}%`, color: ss.delta.weakUp, kind: "band", note: "grey bars: neither side strong enough to count" },
      { label: `Volume Delta, buyers past +${ss.delta.filter}%`, color: ss.delta.bigUp, kind: "band", note: "strong buying candle" },
      { label: `Volume Delta, sellers past −${ss.delta.filter}%`, color: ss.delta.bigDown, kind: "band", note: "strong selling candle" },
      ...(ss.delta.extras ? [{ label: "Delta Avg (20)", color: "#e5e7eb", kind: "dot" as const, note: "dotted line: average Delta of the last 20 candles" }] : []),
    )
  }
  if (cvdRow) {
    legendEntries.push(
      ...(cvdStyle === "bars"
        ? [{ label: "CVD above 0", color: ss.cvd.up, kind: "band" as const, note: "buyers ahead since the session began" },
           { label: "CVD below 0", color: ss.cvd.down, kind: "band" as const, note: "sellers ahead since the session began" }]
        : [{ label: "CVD", color: ss.cvd.line, kind: "line" as const, note: "running total of Volume Delta" }]),
      ...(ss.cvd.marks ? [
        { label: "Peak", color: MARK_COLORS.peak, kind: "band" as const, note: "highest CVD on screen" },
        { label: "Low", color: MARK_COLORS.low, kind: "band" as const, note: "lowest CVD on screen" },
        { label: "Buyers took over", color: MARK_COLORS.buyers, kind: "band" as const, note: "CVD crossed above zero and stayed 5 candles" },
        { label: "Sellers took over", color: MARK_COLORS.sellers, kind: "band" as const, note: "CVD crossed below zero and stayed 5 candles" },
      ] : []),
      ...(ss.cvd.extras ? [{ label: "Session start", color: "#64748b", kind: "dot" as const, note: "dotted upright line where CVD starts again (6 PM, 12 AM, 8 AM)" }] : []),
    )
  }
  if (deltaRow || cvdRow) {
    legendEntries.push({ label: "Zero line", color: LEVEL_LINE, kind: "dot", note: "dotted flat line at 0 on the Volume Delta and CVD rows" })
  }
  if (compositeOn) {
    legendEntries.push(
      { label: "Composite Global", color: ss.composite.globalColor, kind: "dot", note: "dotted line at its POC; the box right of the price scale has its price" },
      ...COMPOSITE_TIERS.filter(([k]) => ss.composite[`${k}On`]).map(([k, name]) => (
        { label: name, color: ss.composite[`${k}Color`], kind: "dot" as const, note: `${ss.composite[`${k}Tfs`].split(",").join(" · ")}, averaged` })),
    )
  }
  if (emaClusterOn) {
    legendEntries.push({ label: "EMA Cluster", color: ss.ema.shade, kind: "band",
                         note: "soft band where EMA 9, 20 and 50 are in compression" })
  }
  if (divOn) {
    legendEntries.push(
      { label: "Bullish divergence", color: ss.div.bull, kind: "dot", note: "dotted line joining two swing lows; thicker = strong" },
      { label: "Bearish divergence", color: ss.div.bear, kind: "dot", note: "dotted line joining two swing highs; thicker = strong" },
      ...(cvdRow && cvdStyle === "bars" ? [{ label: "Confluence", color: ss.cvd.confluence, kind: "band" as const, note: "gold CVD bar at a divergence's swing point" }] : []),
    )
  }

  if (clusterOn) {
    legendEntries.push({ label: "CVD Cluster", color: ss.div.bull, kind: "band", note: "filled label, green Buy or red Sell: CVD divergence on 1h or 30m, and 15m, 5m and 1m; the number is its score of 12. The dashed lines join its two points on price and on Cluster CVD; ENTRY, STOP and EXIT are sir's rules; the ribbon is EMA 9 / 20 / 50" })
  }

  // The chart's own controls, handed to ChartHeader so they land on the
  // instrument line instead of on a row of their own. Same buttons, same
  // state, same handlers -- only the parent that draws them changed.
  const chartActions = (
    <>
            {/* "Legend": what the lines and markers MEAN, and what they read right
          now. Next to Indicators, which is what turns them on and off -- two
          different questions, two different menus. */}
      <ChartLegendMenu entries={legendEntries}
                       onChart={legendOnChart}
                       onToggleOnChart={setLegendOnChart} />

      {/* "Style": chart type, colours, background, extended hours, Compare. */}
      <button type="button" aria-haspopup="dialog" aria-expanded={stylePanel}
              onClick={() => { setStylePanel((v) => !v); setSaveMenu(false) }}
              className="flex items-center gap-1 rounded border border-[color:var(--hairline-mid)]
                         bg-[color:var(--raise-3)] px-2 py-0.5 hover:bg-[color:var(--raise-4)]">
        Style <ChevronDown className="h-3 w-3" aria-hidden />
      </button>

      <span ref={menusRef} className="contents">
      {/* Focus (2026-11-27): hide the configuration, the metric cards and the market
          panels so the chart has the whole screen; again to bring them back. The old
          "Indicators" menu repeated the Studies panel and is gone. */}
            <button type="button" aria-pressed={focus} onClick={toggleFocus}
                    title={focus ? "Bring the panels back" : "Hide the panels: the chart gets the whole screen"}
                    className={`flex items-center gap-1 rounded border px-2 py-0.5 ${focus
                      ? "border-sky-400 bg-sky-500/20 text-foreground"
                      : "border-[color:var(--hairline-mid)] bg-[color:var(--raise-3)] hover:bg-[color:var(--raise-4)]"}`}>
              {focus ? <Minimize className="h-3 w-3" aria-hidden /> : <Maximize className="h-3 w-3" aria-hidden />}
              Focus
            </button>

            {/* "Save": the two things there are to save here. Both already
                existed -- the defaults writer and Plotly's own PNG export -- and
                neither had a home outside the Volume Profile dialog. */}
            <span className="relative">
              <button type="button"
                      aria-haspopup="menu" aria-expanded={saveMenu}
                      onClick={() => { setSaveMenu((v) => !v); void loadTemplates() }}
                      className="flex items-center gap-1 rounded border border-[color:var(--hairline-mid)]
                                 bg-[color:var(--raise-3)] px-2 py-0.5 hover:bg-[color:var(--raise-4)]">
                <Save className="h-3 w-3" aria-hidden /> Save <ChevronDown className="h-3 w-3" aria-hidden />
              </button>
              {saveMenu && (
                <div role="menu" aria-label="Save"
                     className="absolute right-0 top-7 z-30 w-72 rounded-lg border border-[color:var(--hairline-mid)]
                                bg-[var(--surface-1)] py-1 shadow-xl">
                  <MenuHeader title="Save" onClose={() => setSaveMenu(false)} />
                  <button type="button" role="menuitem"
                          onClick={() => { setSaveMenu(false); saveVpDefaults() }}
                          className="block w-full px-3 py-1.5 text-left hover:bg-[color:var(--raise-3)]">
                    Save chart settings as default
                  </button>
                  <button type="button" role="menuitem"
                          onClick={() => { setSaveMenu(false); downloadPng() }}
                          className="block w-full px-3 py-1.5 text-left hover:bg-[color:var(--raise-3)]">
                    Download chart as PNG
                  </button>
                  {/* Templates: the whole chart setup (style, VWAP levels, Volume Profile,
                      Volume Avg, colours, which studies are on) under a name, on the server,
                      so it is the same in every browser. The default opens with the app. */}
                  <div className="mt-1 border-t border-[color:var(--hairline-soft)] px-3 pt-2 pb-1"
                       onClick={(e) => e.stopPropagation()}>
                    <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Templates</div>
                    <div className="flex gap-1.5">
                      <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} maxLength={80}
                             onKeyDown={(e) => { if (e.key === "Enter") saveTemplate() }}
                             placeholder="Name this chart setup" aria-label="Template name"
                             className="min-w-0 flex-1 rounded border border-[color:var(--hairline-mid)] bg-[var(--surface-2)] px-2 py-1 text-xs" />
                      <button type="button" onClick={saveTemplate}
                              className="rounded border border-[color:var(--hairline-mid)] bg-[color:var(--raise-3)] px-2 text-xs hover:bg-[color:var(--raise-4)]">
                        Save
                      </button>
                    </div>
                    {templateNote && <div role="status" className="mt-1.5 text-[11px] text-muted-foreground">{templateNote}</div>}
                    <ul className="mt-1.5 max-h-48 overflow-y-auto" aria-label="Saved templates">
                      {templates === null && <li className="py-1 text-xs text-muted-foreground">Loading...</li>}
                      {templates?.length === 0 && <li className="py-1 text-xs text-muted-foreground">No templates yet.</li>}
                      {templates?.map((t) => (
                        <li key={t.name} className="flex items-center gap-1 py-0.5 text-xs">
                          <span className="min-w-0 flex-1 truncate" title={t.name}>
                            {t.name}{t.is_default && <span className="ml-1 text-[10px] text-[#38bdf8]">default</span>}
                          </span>
                          <button type="button" aria-label={`Apply ${t.name}`} title="Put this setup on the chart"
                                  onClick={() => { applyTemplate(t); setSaveMenu(false) }}
                                  className="rounded px-1.5 py-0.5 hover:bg-[color:var(--raise-3)]">Apply</button>
                          <button type="button" aria-label={t.is_default ? `Stop opening with ${t.name}` : `Open with ${t.name}`}
                                  title={t.is_default ? "Stop opening the chart with this setup" : "Open the chart with this setup"}
                                  onClick={() => void templateAction(t.is_default ? "Default cleared." : `"${t.name}" is now the default.`,
                                    () => t.is_default ? api.clearDefaultTemplate() : api.setDefaultTemplate(t.name))}
                                  className={`rounded px-1.5 py-0.5 hover:bg-[color:var(--raise-3)] ${t.is_default ? "text-[#38bdf8]" : ""}`}>
                            {t.is_default ? "\u2605" : "\u2606"}</button>
                          <button type="button" aria-label={`Delete ${t.name}`} title="Delete this template"
                                  onClick={() => void templateAction(`Deleted "${t.name}".`, () => api.deleteTemplate(t.name))}
                                  className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-[color:var(--raise-3)] hover:text-foreground">x</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </span>
      </span>

            {/* Fullscreen. The Fullscreen API on this container, so the chart
                fills the screen with its own toolbar and oscillator rows rather
                than being screenshotted. */}
            <button type="button"
                    onClick={toggleFullscreen}
                    aria-pressed={isFullscreen}
                    title={isFullscreen ? "Exit full screen" : "Full screen"}
                    className="rounded border border-[color:var(--hairline-mid)] bg-[color:var(--raise-3)] px-1.5 py-0.5
                               hover:bg-[color:var(--raise-4)]">
              {isFullscreen ? <Minimize className="h-3.5 w-3.5" aria-hidden />
                            : <Maximize className="h-3.5 w-3.5" aria-hidden />}
              <span className="sr-only">{isFullscreen ? "Exit full screen" : "Full screen"}</span>
            </button>
    </>
  )

  // Every row's box comes from ChartCrosshair; Plotly keeps only the hovers
  // that are about a single mark (a swing, an entry, the profile).
  for (const d of data as unknown as { type?: string; x?: unknown; hoverinfo?: string; hovertemplate?: string }[]) {
    if (d.type === "candlestick" || d.type === "ohlc" || d.x === t || (d as { name?: string }).name === "Price") {
      d.hoverinfo = "skip"
      delete d.hovertemplate
    }
  }
  // Each study's settings, shown INSIDE the Studies panel under the study (user,
  // 2026-11-27: "settings inside settings, step by step"), not in a pop-up of its own.
  // TradingView's Session Volume Profile window (2026-12-20): Inputs -- sessions, volume, value area, rows,
  // extend lines; Style -- the histogram, its colours, the level lines, outputs. Every thinkorswim setting
  // the exported report draws is still here; the TradingView-only ones (ss.vp) draw on the chart only.
  type VpForm = ReturnType<typeof vpPayload> & { tv: StudySettings["vp"] }
  const vpSettings = (
    <StudyTabs<VpForm> name="Volume Profile" visKey="vp" value={{ ...vpPayload(), tv: ss.vp }}
      defaults={{ ...VP_FACTORY, tv: { ...DEFAULT_STUDY_SETTINGS.vp } }}
      onOk={({ tv, ...v }) => { applyVpSettings(v); useStudySettings.getState().update("vp", tv) }}
      inputs={(d, put) => {
        const tv = (p: Partial<StudySettings["vp"]>) => put({ tv: { ...d.tv, ...p } })
        const sel = <T extends string>(label: string, value: T, opts: [T, string][], on: (v: T) => void) => (
          <div className="sf-row">
            <span className="sf-label">{label}</span>
            <select className="sf-input" style={{ width: "11rem" }} aria-label={`Volume Profile ${label.toLowerCase()}`} value={value}
                    onChange={(e) => on(e.target.value as T)}>
              {opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </div>
        )
        return (
          <>
            <FieldGroup title="Profile">
              {sel<TimePerProfile | "visible" | "fixed" | "anchored">("Sessions", d.timePer === "CHART" && d.tv.range !== "all" ? d.tv.range : d.timePer,
                [["CHART", "Whole chart"], ["DAY", "Each day"], ["WEEK", "Each week"], ["visible", "Visible range"], ["fixed", "Fixed range"], ["anchored", "Auto anchored"]],
                (v) => (v === "CHART" || v === "DAY" || v === "WEEK" ? put({ timePer: v, tv: { ...d.tv, range: "all" } }) : put({ timePer: "CHART", tv: { ...d.tv, range: v } })))}
              {d.timePer === "CHART" && d.tv.range === "anchored" && sel<StudySettings["vp"]["anchor"]>("Anchor", d.tv.anchor,
                [["session", "Session"], ["week", "Week"], ["high", "Highest high"], ["low", "Lowest low"], ["volume", "Highest volume"]], (v) => tv({ anchor: v }))}
              {d.timePer === "CHART" && d.tv.range === "fixed" && (["from", "to"] as const).map((k) => (
                <div key={k} className="sf-row">
                  <span className="sf-label">{k === "from" ? "From (ET)" : "To (ET)"}</span>
                  <input type="datetime-local" className="sf-input" style={{ width: "11rem" }} aria-label={`Volume Profile ${k}`} value={d.tv[k]}
                         onChange={(e) => tv({ [k]: e.target.value })} />
                </div>
              ))}
              {d.timePer !== "CHART" && sel<"midnight" | "globex">("Day starts", d.tv.dayStart, [["midnight", "Midnight"], ["globex", "Globex open 18:00 ET"]], (v) => tv({ dayStart: v }))}
              {d.timePer !== "CHART" && <NumberField label="Multiplier" aria="Volume Profile multiplier" value={d.multiplier} min={1} max={30} onChange={(n) => put({ multiplier: Math.round(n) })} />}
              {d.timePer !== "CHART" && <NumberField label="Profiles" aria="Volume Profile profiles" value={d.maxProfiles} min={1} max={1000} onChange={(n) => put({ maxProfiles: Math.round(n) })} />}
              {d.timePer === "CHART" && (d.tv.range === "all" || d.tv.range === "visible") && <ToggleField label="Beside price (whole chart)" aria="on expansion" checked={d.onExpansion} onChange={(on) => put({ onExpansion: on })} />}
            </FieldGroup>
            <FieldGroup title="Volume">
              {sel<"total" | "updown" | "delta">("Volume", d.tv.volume, [["total", "Total"], ["updown", "Up/Down"], ["delta", "Delta"]], (v) => tv({ volume: v }))}
              <NumberField label="Value Area Volume %" aria="value area percent" value={d.valueArea} min={1} max={100} onChange={(n) => put({ valueArea: Math.round(n) })} />
            </FieldGroup>
            <FieldGroup title="Rows">
              {sel<RowHeightMode>("Rows Layout", d.rowMode, [["AUTOMATIC", "Number Of Rows"], ["MANUAL", "Price Per Row"]], (v) => put({ rowMode: v }))}
              {d.rowMode === "AUTOMATIC"
                ? <NumberField label="Row Size" aria="rows (bins)" value={d.bins} min={6} max={240} onChange={(n) => put({ bins: Math.round(n) })} />
                : <NumberField label="Row Size" aria="custom row height" value={d.rowHeight} min={0.05} max={1000} step={0.25} onChange={(n) => put({ rowHeight: n })} />}
            </FieldGroup>
            <FieldGroup title="Lines">
              <ToggleField label="Extend POC Right" aria="Extend POC Right" checked={d.tv.extendPoc} onChange={(on) => tv({ extendPoc: on })} />
              <ToggleField label="Extend VAH Right" aria="Extend VAH Right" checked={d.tv.extendVah} onChange={(on) => tv({ extendVah: on })} />
              <ToggleField label="Extend VAL Right" aria="Extend VAL Right" checked={d.tv.extendVal} onChange={(on) => tv({ extendVal: on })} />
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button type="button" className="st-btn" aria-label="Save as default"
                      onClick={() => { const { tv: t, ...v } = d; applyVpSettings(v); useStudySettings.getState().update("vp", t)
                                       try { localStorage.setItem(VP_STORE_KEY, JSON.stringify(v)); setVpSavedNote("Saved as default.") } catch { setVpSavedNote("Could not save (browser storage unavailable).") }
                                       setTimeout(() => setVpSavedNote(""), 3000) }}>Save as default</button>
              <button type="button" className="st-btn" aria-label="Reset to factory default" onClick={resetVpFactory}>Reset to factory default</button>
              {vpSavedNote && <span className="text-[12px] text-[#7dd3fc]">{vpSavedNote}</span>}
            </div>
          </>
        )
      }}
      style={(d, put) => {
        const tv = (p: Partial<StudySettings["vp"]>) => put({ tv: { ...d.tv, ...p } })
        return (
          <>
            <FieldGroup title="Volume Profile">
              <ToggleField label="Show" aria="Show study" checked={d.showStudy} onChange={(on) => put({ showStudy: on })} />
              <ToggleField label="Values" aria="Volume Profile values" checked={d.tv.values} onChange={(on) => tv({ values: on })} />
              <NumberField label="Width (% of the box)" aria="Volume Profile width" value={d.tv.widthPct} min={1} max={100} onChange={(n) => tv({ widthPct: Math.round(n) })} />
              <div className="sf-row">
                <span className="sf-label">Placement</span>
                <select className="sf-input" style={{ width: "11rem" }} aria-label="Volume Profile placement" value={d.tv.placement}
                        onChange={(e) => tv({ placement: e.target.value as "auto" | "left" | "right" })}>
                  <option value="auto">Default</option><option value="left">Left</option><option value="right">Right</option>
                </select>
              </div>
              <NumberField label="Opacity %" aria="opacity" value={d.opacity} min={5} max={100} onChange={(n) => put({ opacity: Math.round(n) })} />
              {d.tv.volume === "total"
                ? <ColorField label="Volume" aria="Volume Profile colour" value={d.tv.totalColor} onChange={(c) => tv({ totalColor: c })} />
                : (
                  <>
                    <ColorField label="Up Volume" aria="Up Volume colour" value={d.tv.upColor} onChange={(c) => tv({ upColor: c })} />
                    <ColorField label="Down Volume" aria="Down Volume colour" value={d.tv.downColor} onChange={(c) => tv({ downColor: c })} />
                    <ColorField label="Value Area Up" aria="Value Area Up colour" value={d.tv.vaUpColor} onChange={(c) => tv({ vaUpColor: c })} />
                    <ColorField label="Value Area Down" aria="Value Area Down colour" value={d.tv.vaDownColor} onChange={(c) => tv({ vaDownColor: c })} />
                  </>
                )}
            </FieldGroup>
            <FieldGroup title="Lines">
              <ToggleField label="Value area (VAH / VAL)" aria="show value area" checked={showValueArea(d.plots)} onChange={(on) => put({ plots: setShowValueArea(d.plots, on) })} />
              <VolumeProfilePlotTabs styles={d.plots} onChange={(k, patch) => put({ plots: applyPlotPatch(d.plots, k, patch) })} />
            </FieldGroup>
            <FieldGroup title="Developing">
              <ToggleField label="Developing POC" aria="Developing POC" checked={d.tv.devPoc} onChange={(on) => tv({ devPoc: on })} />
              <ColorField label="Developing POC colour" aria="Developing POC colour" value={d.tv.devPocColor} onChange={(c) => tv({ devPocColor: c })} />
              <ToggleField label="Developing VA" aria="Developing VA" checked={d.tv.devVa} onChange={(on) => tv({ devVa: on })} />
              <ColorField label="Developing VA colour" aria="Developing VA colour" value={d.tv.devVaColor} onChange={(c) => tv({ devVaColor: c })} />
              <ToggleField label="Histogram Box" aria="Histogram Box" checked={d.tv.box} onChange={(on) => tv({ box: on })} />
              <ColorField label="Box colour" aria="Histogram Box colour" value={d.tv.boxColor} onChange={(c) => tv({ boxColor: c })} />
            </FieldGroup>
            <FieldGroup title="Outputs">
              <ToggleField label="Labels on price scale" aria="Show plot names" checked={d.showPlotNames} onChange={(on) => put({ showPlotNames: on })} />
              <ToggleField label="Inputs in status line" aria="Show input names" checked={d.showInputNames} onChange={(on) => put({ showInputNames: on })} />
              <ToggleField label="Price scale on the left" aria="Left axis" checked={d.leftAxis} onChange={(on) => put({ leftAxis: on })} />
            </FieldGroup>
          </>
        )
      }} />
  )
  // TradingView's VWAP window (2026-12-18, full set 2026-12-20): VWAP Settings and Bands Settings on
  // Inputs; lines, Background and Outputs on Style. Ok applies. Anchor and source are the engine's own.
  type VwapForm = VwapStyle & { levels: number[]; set: typeof vwapSet }
  const vwapSettings = (
    <StudyTabs<VwapForm> name="VWAP" visKey="vwap" value={{ levels: vwapLevels, ...vwapStyle, set: vwapSet }}
      defaults={{ levels: [...DEFAULT_VWAP_LEVELS], ...VWAP_STYLE, set: { ...DEFAULT_STUDY_SETTINGS.vwap } }}
      onOk={({ levels, set, ...style }) => { setVwapLevels(levels); setVwapStyle(style); useStudySettings.getState().update("vwap", set) }}
      inputs={(d, put) => {
        const set = (p: Partial<typeof vwapSet>) => put({ set: { ...d.set, ...p } })
        return (
          <>
            <FieldGroup title="VWAP Settings">
              <ToggleField label="Hide VWAP on 1D or above" checked={d.set.hideDaily} onChange={(on) => set({ hideDaily: on })} />
              {/* Session is the only anchor the engine computes; Week / Month would need history the chart does not load. */}
              <div className="sf-row"><span className="sf-label">Anchor Period</span><span className="text-[12px]" aria-label="VWAP anchor period">Session</span></div>
              <div className="sf-row"><span className="sf-label">Source</span><span className="text-[12px]" aria-label="VWAP source">HLC3</span></div>
              <NumberField label="Offset" aria="VWAP offset" value={d.set.offset} min={-500} max={500} onChange={(n) => set({ offset: Math.round(n) })} />
            </FieldGroup>
            <FieldGroup title="Bands Settings">
              <div className="sf-row">
                <span className="sf-label">Bands Calculation Mode</span>
                <select className="sf-input" style={{ width: "10rem" }} aria-label="VWAP bands calculation mode" value={d.set.bandMode}
                        onChange={(e) => set({ bandMode: e.target.value as "sd" | "pct" })}>
                  <option value="sd">Standard Deviation</option><option value="pct">Percentage</option>
                </select>
              </div>
              {/* Any number of bands at once, the same levels Market Grid offers; see lib/vwapLevels.ts. */}
              <div className="space-y-1">
                <span className="sf-label">Bands Multiplier ({d.set.bandMode === "pct" ? "±%" : "±σ"})</span>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_VWAP_LEVELS.map((lv) => {
                    const on = d.levels.includes(lv)
                    return (
                      <button key={lv} type="button" aria-pressed={on} aria-label={`deviation bands plus and minus ${lv} sigma`}
                              onClick={() => put({ levels: toggleVwapLevel(d.levels, lv) })}
                              className={`rounded border px-2 py-0.5 ${on
                                ? "border-[color:var(--primary)] bg-[color:var(--primary)]/15 text-foreground"
                                : "border-[color:var(--hairline-mid)] bg-[color:var(--raise-3)] hover:bg-[color:var(--raise-4)]"}`}>
                        {on ? "✓ " : ""}&plusmn;{lv.toFixed(1)}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="sf-row"><span className="sf-label">time frame</span><span className="text-[12px]" aria-label="VWAP timeframe">{vwapTimeframe}</span></div>
            </FieldGroup>
          </>
        )
      }}
      style={(d, put) => {
        const set = (p: Partial<typeof vwapSet>) => put({ set: { ...d.set, ...p } })
        return (
          <>
            {([["VWAP", "vwap"], ["UpperBand", "upper"], ["LowerBand", "lower"]] as const).map(([label, key]) => (
              <FieldGroup key={key} title={label}>
                <ColorField label="colour" value={d[key].color} aria={`${label} colour`} onChange={(c) => put({ [key]: { ...d[key], color: c } })} />
                <LineFields width={d[key].width} dash={d[key].dash} onChange={(p) => put({ [key]: { ...d[key], ...p } })} />
              </FieldGroup>
            ))}
            <FieldGroup title="Background">
              <ToggleField label="Fill between bands" aria="VWAP background" checked={d.set.fill} onChange={(on) => set({ fill: on })} />
              <ColorField label="Colour" aria="VWAP background colour" value={d.set.fillColor} onChange={(c) => set({ fillColor: c })} />
              <NumberField label="Opacity %" aria="VWAP background opacity" value={d.set.fillOpacity} min={0} max={100} onChange={(n) => set({ fillOpacity: Math.round(n) })} />
            </FieldGroup>
            <FieldGroup title="Outputs">
              <div className="sf-row">
                <span className="sf-label">Precision</span>
                <select className="sf-input" style={{ width: "7rem" }} aria-label="VWAP precision" value={d.set.precision}
                        onChange={(e) => set({ precision: Number(e.target.value) })}>
                  {[-1, 0, 1, 2, 3, 4].map((p) => <option key={p} value={p}>{p < 0 ? "Default" : p}</option>)}
                </select>
              </div>
              <ToggleField label="Labels on price scale" aria="VWAP labels on price scale" checked={d.set.priceLabel} onChange={(on) => set({ priceLabel: on })} />
              <ToggleField label="Values in status line" aria="VWAP values in status line" checked={d.set.statusValue} onChange={(on) => set({ statusValue: on })} />
            </FieldGroup>
          </>
        )
      }} />
  )
  // Days per interval (user, 2026-11-27: "1 day for 5 minute, 5 days ..."): its own item,
  // first in the Studies panel; it was at the bottom of Volume Profile's settings.
  const intervalRange = (
          <div>
            {/* INTERVAL DAY RANGE -- and the place to pick one.
                How much history each bar interval loads. It is a property of
                the profile -- how far back the volume being counted goes --
                so it belongs in this dialog rather than inside a timeframe
                menu, which is where it used to be printed as "2 D : 5m".

                SELECTABLE. Each row is an option: clicking it switches the
                chart to that interval and loads its range, the same action as
                the toolbar's interval buttons (useSelectInterval). It was a
                read-only list at first, and a list of intervals you cannot
                pick from read as broken.

                The NUMBERS stay read-only, and deliberately: they were
                specified one by one, and an editable field would make them
                look like preferences. 25m and 35m have no specified range and
                show a dash -- picking one leaves the dates exactly as they
                were. */}
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground mb-1">How much history each bar interval loads. Pick one to switch the chart to it.</div>
              <div className="rounded border border-[color:var(--hairline-soft)]
                              bg-[color:var(--raise-2)] overflow-hidden">
                <div aria-hidden className="flex items-center justify-between px-2 py-1
                                            border-b border-[color:var(--hairline-soft)]
                                            text-[10px] uppercase tracking-wide text-muted-foreground">
                  <span>Interval</span>
                  <span>History</span>
                </div>
                <div role="radiogroup" aria-label="Bar interval and the history it loads"
                     className="max-h-44 overflow-y-auto">
                  {ALL_CHART_TIMEFRAMES.map((tf) => {
                    const label = rangeLabel(tf)
                    const on = selectedTf === tf
                    return (
                      <button key={tf} type="button" role="radio" aria-checked={on}
                              disabled={intervalPending}
                              aria-label={label
                                ? `${tf}, loads ${label === "Max" ? "maximum history" : label.replace(" D", " days")}`
                                : `${tf}, no specified range`}
                              title={label
                                ? `Switch the chart to ${tf} and load ${label === "Max" ? "all history" : label.replace(" D", " days")}`
                                : `Switch the chart to ${tf} — no specified range, so the dates stay as they are`}
                              onClick={() => { if (!on) selectInterval(tf) }}
                              className={`flex w-full items-center justify-between px-2 py-1 text-left
                                          transition-colors disabled:cursor-wait ${
                                on
                                  ? "sel-on"
                                  : "odd:bg-[color:var(--raise-1)] hover:bg-[color:var(--raise-4)]"}`}>
                        <span className="font-mono tabular-nums">{tf}</span>
                        <span className={`font-mono tabular-nums ${
                          on ? "text-white" : label ? "text-foreground" : "text-muted-foreground/60"}`}>
                          {label ?? "—"}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
  )
  // The Studies panel's tree (2026-11-27): groups → studies → a study's own settings.
  const oscItem = (key: OscKey): StudyItem => {
    const info = OSC_STUDIES[key]
    return {
      key, label: info.label, aria: `Show ${info.label}`, checked: osc[key], disabled: !info.available,
      title: info.available ? undefined : info.pending,
      onChange: (on) => setOsc((o) => ({ ...o, [key]: on })),
      summary: key === "stochrsi"
        ? `${ss.stochrsi.rsiLength} · K ${ss.stochrsi.kPeriod} · D ${ss.stochrsi.dPeriod} · ${ss.stochrsi.overbought} / ${ss.stochrsi.oversold}`
        : `length ${ss[key].length} · ${ss[key].overbought} / ${ss[key].oversold}`,
      settings: <OscillatorStudyPanel study={key} />,
    }
  }
  // A study with nothing to set: its window is only to read, and opens from an ⓘ, not a gear.
  const aboutOnly = (key: string, name: string) => ({ settings: <StudyAbout study={key} name={name} />, settingsLabel: `${name} information`, aboutOnly: true })
  const studyGroups: StudyGroup[] = [
    { title: "Chart", items: [
      { key: "range", label: "Days per interval", aria: "Days per interval", checked: true, onChange: () => {},
        noSwitch: true, summary: `${selectedTf}: ${rangeLabel(selectedTf) ?? "dates as set"} · 1m–4h each have their own`,
        settings: intervalRange, settingsLabel: "Days per interval settings" },
    ] },
    { title: "Price", items: [
      { key: "events", label: "Economic events", aria: "Show economic events", checked: eventsOn, onChange: setEventsOn,
        summary: ss.events.medium ? "High + medium impact" : "High impact only", settings: <EventsSettings />,
        title: "FOMC, CPI, NFP and the like, marked on the chart" },
      { key: "vwap", label: "VWAP", aria: "Show VWAP", checked: vwapSwitch, onChange: setVwapOn,
        title: `Deviations ${vwapLevels.map((l) => `±${l.toFixed(1)}`).join(" ") || "none"}`,
        summary: `Bands ${vwapLevels.map((l) => `±${l}`).join(" ") || "none"} · resets each session`,
        settings: vwapSettings, settingsLabel: "VWAP settings" },
      ...(["ema9", "ema20", "ema50"] as const).map((k) => {
        const n = k.slice(3)
        const set = ss[k]
        return { key: k, label: `EMA ${n}`, aria: `Show EMA ${n}`, checked: emaOn[k],
                 onChange: (on: boolean) => setEmaOn((s) => ({ ...s, [k]: on })), title: `${n}-period EMA line on price`,
                 summary: `Length ${set.length} · ${set.source}${set.offset ? ` · offset ${set.offset}` : ""}`, settings: <EmaSettings k={k} />, settingsLabel: `EMA ${n} settings` }
      }),
      { key: "ribbon", label: "EMA ribbon", aria: "Show EMA ribbon", checked: ribbonOn, onChange: setRibbonOn,
        ...aboutOnly("ribbon", "EMA ribbon"), title: "EMA 9, 20 and 50 as one band: green under price, red above it" },
      { key: "smc", label: "Smart Money Concepts", aria: "Show Smart Money Concepts", checked: smcSwitch, onChange: setSmcOn,
        title: "Structure breaks, order blocks, fair value gaps, equal highs / lows, premium and discount, from the swing count",
        summary: `10 Leg swing · 3 Leg internal · gaps ${ss.smc.gaps ? "on" : "off"}`, settings: <SmcSettings />, settingsLabel: "Smart Money Concepts settings",
        note: !smc ? null : [...(["swing", "internal"] as const).map((k) => `${k === "swing" ? "Swing" : "Internal"}: ${smc[k].filter((x) => x.kind === "BOS").length} BOS, ${smc[k].filter((x) => x.kind === "CHoCH").length} CHoCH`),
          `${smc.cisd.length} CISD`, `${smc.liquidity.filter((q) => q.to == null).length} liquidity untaken`].join(" · ") },
      ...(onLevelsShown ? [{ key: "keylevels", label: "Key levels", aria: "Show key levels", checked: levelsOn, onChange: setLevelsOn,
        ...aboutOnly("keylevels", "Key levels"), title: "Previous day high / low, week open, overnight high / low, and when price reached each",
        note: !levelsOn ? null : !keyLevels ? "Loading…" : !keyLevels.length ? "Needs real data with the days before this run." : `${keyLevels.length} levels.` }] : []),
      ...(onTrendShown ? [{ key: "trend", label: "All timeframes", aria: "Show all timeframes", checked: trendOn, onChange: setTrendOn,
        ...aboutOnly("trend", "All timeframes"), title: "EMA, RSI 13, StochRSI, MFI, VWAP and swing on 12 timeframes from 4h to 1m, in Chart Values" }] : []),
      { key: "boxes", label: "Trade boxes", aria: "Show trade boxes", checked: boxesOn, onChange: setBoxesOn,
        ...aboutOnly("boxes", "Trade boxes"), title: "Each trade from entry to exit: green won, red lost, with its points" },
      { key: "emacluster", label: "EMA Cluster", aria: "Show EMA Cluster", checked: emaClusterSwitch, onChange: setEmaClusterOn,
        title: "EMA 9 / 20 / 50 squeezing together",
        summary: `/ES 1m–1h: zones by ${ss.ema.by === "atr" ? "ATR(14)" : "points"} · other timeframes: δ`, settings: <EmaClusterSettings /> },
      { key: "composite", label: "Composite", aria: "Show Composite", checked: compositeOn, onChange: setCompositeOn,
        title: "The POC of Macro, Meso, Micro and Global: a dotted line and a price box each",
        summary: `Global ${ss.composite.global === "tier" ? "50 / 35 / 15" : "all equal"} · c ${ss.composite.c.toFixed(2)}`,
        settings: <CompositeSettings /> },
      { key: "vp", label: "Volume Profile", aria: "Show Volume Profile", checked: vpOn, onChange: setVpOn,
        title: `${vpBins} rows, value area ${vpValueArea}%`,
        summary: `${vpBins} rows · value area ${vpValueArea}% · per ${vpTimePer.toLowerCase()}`,
        settings: vpSettings, settingsLabel: "Volume Profile settings" },
    ] },
    { title: "Swings", items: showZigzagProp ? [
      { key: "count", label: "Swing count", aria: "Show swing count", checked: swingCountOn, onChange: setSwingCountOn,
        summary: `Deviation 10 Leg ${zzDev.d10} · 3 Leg ${zzDev.d3} · 1 Leg ${zzDev.d1}`, settings: <SwingCountSettings />,
        title: "10 Leg / 3 Leg / 1 Leg numbers, HH / HL / LH / LL tags and the zigzag lines" },
      { key: "tags", label: "Swing tags", aria: "Show swing tags", checked: swingTagsOn, onChange: setSwingTagsOn,
        ...aboutOnly("tags", "Swing tags"), title: "HH / HL / LH / LL beside each swing number" },
      { key: "labels", label: "Swing labels", aria: "Show swing labels", checked: swingLabelsOn, onChange: setSwingLabelsOn,
        ...aboutOnly("labels", "Swing labels"), title: "Each swing's title (Swing A, Dominant %) and its \"Swing A starts\" box" },
      { key: "levels", label: "Swing levels", aria: "Show swing levels", checked: swingLevelsOn, onChange: setSwingLevelsOn,
        ...aboutOnly("levels", "Swing levels"), title: "Each swing's band from its 50% Equilibrium to its Volume Breakeven" },
    ] : [] },
    { title: "Oscillators", items: [
      { key: "rsi", label: "RSI", aria: "Show RSI", checked: osc.rsi2 || osc.rsi13,
        onChange: (on) => setOsc((o) => ({ ...o, rsi2: on, rsi13: on })),
        children: [oscItem("rsi2"), oscItem("rsi13")] },
      oscItem("stochrsi"), oscItem("mfi"),
    ] },
    { title: "Volume", items: [
      { key: "vol", label: "VolumeAvg", aria: "Show VolumeAvg", checked: volOn, onChange: setVolOn,
        summary: `Length ${volLength} · buyers / sellers in the hover`,
        settings: (
          <StudyTabs<{ length: number }> name="Volume" visKey="vol" value={{ length: volLength }} defaults={{ length: DEFAULT_VOLUME_AVG_LENGTH }}
            onOk={(v) => setVolLength(clampVolumeAvgLength(v.length))}
            inputs={(d, set) => (
              <FieldGroup title="Inputs">
                <NumberField label="Average length" aria="VolumeAvg length" value={d.length} min={1} max={500} onChange={(n) => set({ length: Math.round(n) })} />
              </FieldGroup>
            )} />
        ),
        settingsLabel: "VolumeAvg settings" },
    ] },
    // Its own named setting (user, 2026-11-30: not everything in one window).
    { title: "Order Flow", items: [
          { key: "delta", label: "Volume Delta", aria: "Show Volume Delta", checked: deltaSwitch, onChange: setDeltaOn,
            title: `Buyers − sellers per candle; strong past ±${ss.delta.filter}%`,
            summary: `Strong past ±${ss.delta.filter}%`, settings: <DeltaSettings /> },
          { key: "cvd", label: "Cumulative Volume Delta", aria: "Show Cumulative Volume Delta", checked: cvdSwitch,
            onChange: setCvdOn, title: "Running total; restarts 6 PM, midnight, 8 AM ET",
            summary: `${{ bars: "Bars", line: "Line", two: "Gold / red" }[cvdStyle]} · restarts 6 PM, 12 AM, 8 AM ET`,
            settings: <CvdSettings style={cvdStyle} onStyle={setCvdStyle} /> },
          { key: "div", label: "CVD Divergence", aria: "Show CVD Divergence", checked: divSwitch, onChange: setDivOn,
            title: `Price vs CVD at consecutive ${ss.div.swings} Leg highs / lows; under ${ss.div.minStrength} not shown, over ${ss.div.strongAbove} strong`,
            summary: `${ss.div.swings} Leg swings · min ${ss.div.minStrength} · strong > ${ss.div.strongAbove}`,
            settings: <DivergenceSettings />,
            note: divOn ? divStatus : null },
          ...(onFootprintShown ? [{ key: "footprint", label: "Footprint", aria: "Show Footprint", checked: fpSwitch, onChange: setFpOn,
            title: "Buyers and sellers at each price inside every candle, from the run's 1-minute bars",
            summary: `${{ bidask: "Buy and sell", delta: "Delta", total: "Total" }[ss.fp.type]} · rows ${ss.fp.rowMode === "auto" ? "auto" : `${ss.fp.rowTicks} ticks`} · imbalance ${ss.fp.imbalancePct}%`,
            settings: <FootprintSettings />, settingsLabel: "Footprint settings",
            note: !fpOn ? null : footprintMinutes === "missing" ? "Needs 1-minute data for this run." : !footprintMinutes ? "Loading the 1-minute bars…"
              : `${fpCandles.length} candles · rows of ${fpRowSize} pts` }] : []),
          ...(onClusterShown ? [{ key: "cluster", label: "CVD Cluster", aria: "Show CVD Cluster", checked: clusterOn, onChange: setClusterOn,
            ...aboutOnly("cluster", "CVD Cluster"), title: "CVD divergence the same way on 1h or 30m, and 15m, 5m and 1m",
            summary: "1h or 30m, and 15m, 5m, 1m · 10 Leg",
            note: !clusterOn ? null : cvdClusters === "missing" ? "Needs 1-minute data for this run." : !cvdClusters ? "Loading the timeframes…"
              : `${cvdClusterList.length} on this chart${cvdClusters.from_day ? ` since ${cvdClusters.from_day}` : ""}${cvdClusterList.length ? `; newest ${cvdClusterList.at(-1)!.side} at ${cursorTimeLabel(cvdClusterList.at(-1)!.t)}` : ""}.` }] : []),
          ...(onClusterShown ? [{ key: "checklist", label: "Parameter checklist", aria: "Show parameter checklist", checked: clusterOn && !checklistOff,
            onChange: (on: boolean) => { setChecklistOff(!on); if (on) setClusterOn(true) },
            ...aboutOnly("checklist", "Parameter checklist"), title: "The nine parameters of the CVD Cluster and its timeframes, as a table in Chart Values" }] : []),
    ] },
  ]

  const readoutRows: ReadoutRow[] = [
    { axis: "y", title: `${symbol}${interval ? ` ${interval}` : ""}`,
      // VWAP, its bands and the profile levels have their own blocks, as on thinkorswim.
      series: (drawnSeries.get("y") ?? []).filter((s) => !BOX_BLOCK_LABELS.has(s.label)),
      fixed: [],
      vwap: vwapOn && vwapHasData
        ? { mid: vw.mid, upper2: vw.upper2, levels: vwapLevels }
        : undefined,
      profile: (["poc", "vah", "val"] as const).map((key) => ({
        label: PLOT_LABEL[key], color: vpPlots[key].color,
        value: vpShown ? formatReadoutNumber(vpValues[key]) : "N/A",
      })) },
    ...indicatorRows.map((name): ReadoutRow => {
      const axis = `y${suffixOf(name)}`
      const levels = freeScale(name) ? null : oscLevels(name as OscKey)
      return {
        axis, title: freeScale(name) ? rowLabel[name].text : oscTitle(name as OscKey),
        series: drawnSeries.get(axis) ?? [],
        // One line: on two, a short row's box runs into the next row's.
        fixed: levels ? [{ label: "OverSold", value: String(levels.oversold) },
                         { label: "OverBought", value: String(levels.overbought) }] : [],
      }
    }),
  ]

  return (
    // Real height comes from ResultsPage's flex-1 min-h-0 chain (hero row ->
    // Tabs -> App.tsx's viewport-bound scroll div). minHeight must stay a
    // true floor, not a target -- raising it to 620 broke RSI(2)/RSI(13)
    // entirely: whenever the real flex-computed height came in under 620px,
    // this div was forced taller than its parent Card's actual box, and
    // since Card clips overflow, everything past the bottom of that box
    // (i.e. the two indicator rows, which render last) got sliced off
    // instead of just being small. 420 is low enough to only kick in on
    // genuinely tiny viewports.
    <div ref={containerRef}
         style={{ width: "100%", height: "100%", minHeight: chartMinHeight,
                  display: "flex", flexDirection: "column" }}>
      {/* The instrument line and the OHLC quote. The controls that used to
          ride here moved down to the toolbar row, where the reference keeps
          every control together -- this line is the quote now, nothing else. */}
      <ChartHeader symbol={symbol} description={description} exchange={exchange}
                   interval={interval} bars={bars} live={live} lastSignal={liveSignals[liveSignals.length - 1]}
                   status={{ title: chartStyle.statusTitle, values: chartStyle.statusValues, change: chartStyle.statusChange, precision: chartStyle.precision }} />
      {/* THE CONTROL ROW: the studies and the chart's own tools on ONE
          line, as the reference draws them. They were two stacked rows,
          which cost the plot a strip of height to say nothing the one row
          does not.

          One bordered chip per study, each holding its own toggle and its
          own gear -- see STUDY_CHIP for why the box is load bearing rather
          than decoration. The `|` separators that used to group them were
          hidden below the `wide` breakpoint, which is where the ambiguity
          was worst.

          The gear is deliberately NOT disabled when its study is off. A
          gear greyed to 40% beside a bright one reads as missing rather
          than as unavailable, and clicking it did nothing at all. Clicking
          now switches the study on and opens its panel. */}
      <ChartToolbar
        symbol={symbol}
        lastPrice={bars.length ? bars[bars.length - 1].c : null}
        canUndo={userShapes.length > 0 || userNotes.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={undoDrawing}
        onRedo={redoDrawing}
        onSnapshot={downloadPng}
        onZoomIn={() => zoomBy(0.6)}
        onZoomOut={() => zoomBy(1 / 0.6)}
        onResetView={() => { setVisibleRange(null); setActiveRange(null); setManualY(null) }}
        actions={chartActions}
        studies={<>
          <button type="button" className="studies-btn" aria-haspopup="dialog" aria-expanded={libraryOpen}
                  onClick={() => { setLibraryOpen(true); setStudiesOpen(false) }}>
            <span aria-hidden className="il-fx">ƒx</span><span>Indicators</span>
          </button>
          <StudiesButton open={studiesOpen} onClick={() => { setStudiesOpen((o) => !o); setStudyGroup(null) }}
                         active={studiesOn(studyGroups)} />
        </>}
      />

      {/* The studies' settings popovers. Their own positioning context,
          directly under the row whose gears open them, and zero height of
          its own -- every child is absolutely positioned, so this costs
          the plot nothing when they are all closed. */}
      <div className="relative">
        {studiesOpen && (
          <StudiesMenu groups={studyGroups} onClose={() => setStudiesOpen(false)}
                       onPick={(g) => { setStudyGroup(g); setStudyExpanded(null); setStudiesOpen(false) }} />
        )}
        {libraryOpen && (
          <IndicatorsLibrary groups={studyGroups} onClose={() => setLibraryOpen(false)}
                             onSettings={(_, k) => { setLibraryOpen(false); setStudyDialog(k) }} />
        )}
        {studyDialog && (() => {
          const all = studyGroups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]))
          const it = all.find((i) => i.key === studyDialog)
          return it?.settings ? <StudyDialog title={it.label} onClose={() => setStudyDialog(null)}>{it.settings}</StudyDialog> : null
        })()}
        {studyGroup && (
          <SettingsWindow title={`Settings · ${studyGroup}`} groups={studyGroups.filter((g) => g.title === studyGroup)}
                          selected={studyExpanded} onSelect={setStudyExpanded}
                          onClose={() => setStudyGroup(null)} descriptions={STUDY_DESCRIPTIONS}
                          onResetAll={() => useStudySettings.getState().resetAll()}
                          exportData={() => ({ app: "AutoTrader", kind: "study settings", saved: new Date().toISOString(), settings: useStudySettings.getState().s })}
                          onImport={(d) => useStudySettings.getState().importAll((d as { settings?: unknown })?.settings ?? d)}
                          fileName="autotrader-study-settings.json" />
        )}
        {stylePanel && (
          <ChartSettingsWindow style={chartStyle} onOk={setChartStyle} onClose={() => setStylePanel(false)}
                               symbols={COMPARE_SYMBOLS} currentSymbol={symbol.toUpperCase().replace(/^\//, "")}
                               events={eventsOn} onEvents={setEventsOn} themeBg={BG} themeGrid={GRID} />
        )}
      </div>

      {/* The rail sits BESIDE the plot, not over it: an overlay would cover
          the candles at the left edge, which is exactly where a trend line
          usually starts. */}
      <div className="flex-1 min-h-0 flex">
        <ChartToolRail active={drawTool} onPick={pickTool}
                       hasDrawings={userShapes.length > 0 || userNotes.length > 0} />
        <div ref={plotWrapRef} className={`relative flex-1 min-w-0 ${activeTool?.place ? "cursor-crosshair" : ""}`}
             onPointerDownCapture={(e) => { pointerDownAt.current = { x: e.clientX, y: e.clientY } }}
             // CLICK, not pointerup: during a press Plotly lays a "dragcover"
             // div over the whole page and the pointerup lands on that, outside
             // this wrapper, so a pointerup listener here never heard it.
             onClickCapture={(e) => {
               const d = pointerDownAt.current
               pointerDownAt.current = null
               if (!activeTool?.place || !d) return
               if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return   // a drag: it panned
               placeAt(e.clientX, e.clientY)
             }}>
      {/* What the armed tool wants next. Without it a picked tool looked
          like it did nothing: the rectangle needs a drag, the level a click,
          and the rail said neither. */}
      {activeTool?.howTo && drawTool !== "pan" && (
        <div role="status"
             className="absolute left-2 top-2 z-10 flex items-center gap-2 rounded-md border border-[color:var(--hairline-mid)]
                        bg-[var(--surface-1)]/90 px-2 py-1 text-xs shadow">
          <span><span className="font-semibold text-[#38bdf8]">{activeTool.label}</span> — {activeTool.howTo}</span>
          <span className="text-muted-foreground">· Esc to stop</span>
          <button type="button" aria-label="Stop drawing" title="Back to Pan"
                  onClick={() => { setDrawTool("pan"); setDragMode("pan") }}
                  className="grid h-4 w-4 place-items-center rounded text-muted-foreground hover:text-foreground">
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      )}
      {/* No overlay any more. The EMA / VWAP readout used to be painted over
          the plot's top-left corner permanently -- about 200x90px of the one
          region on the page where space is worth something, spent covering
          the candles it described. The same numbers are in the Legend menu on
          the header row, beside the key that says what each line is. */}
        <div ref={plotHostRef} className="relative" style={{ width: "100%", height: "100%" }}>
        <Plot
          data={sliceToWindow(data, nearWin)}
          layout={layout}
          config={{
            scrollZoom: false,   // the chart's own wheel handler zooms (see zoomBy)
            // MODEBAR OFF. It floated over the top-right of the plot with a
            // second camera -- the toolbar row above already had one -- and
            // cost a strip of chart to sit in. Its useful buttons moved to
            // that row (zoom in, zoom out, reset) and to the drawing rail
            // (pan, crosshair, box zoom), so nothing it did was lost and the
            // chart gets the space back.
            displayModeBar: false,
            displaylogo: false,
            // NO GLOBAL `edits`. Turning on edits.shapePosition here made
            // EVERY shape draggable, including the chart's own VWAP bands and
            // value-area rectangles -- which span the plot, so a drag anywhere
            // grabbed one of them instead of panning the chart. That is what
            // e2e's "dragging the chart still pans it" caught.
            //
            // Per-shape `editable: true` gives the same result where it is
            // wanted: the drawings the rail creates carry it, the chart's own
            // shapes do not, so a user's trend line can still be dragged and
            // panning is untouched everywhere else.
            editable: false,
          }}
          style={{ width: "100%", height: "100%" }}
          useResizeHandler
          onRelayout={handleRelayout}
          onAfterPlot={() => { const gd = plotHostRef.current?.querySelector<HTMLElement>(".js-plotly-plot"); if (gd) spreadDrawnTags(gd) }}
          onClickAnnotation={(e) => {
            const n = (e as unknown as { annotation?: { name?: string } }).annotation?.name ?? ""
            if (n.startsWith("row:")) toggleFold(n.slice(4))
          }}
        />
        {clusterOn && cvdClusterList.length > 0 && (
          <div className="clt-nav" role="group" aria-label="CVD clusters" style={compositeWidth ? { right: 78 + compositeWidth } : undefined}>
            <button type="button" aria-label="Earlier cluster" disabled={shownCluster === cvdClusterList[0]} onClick={() => stepCluster(-1)}>‹</button>
            <span>{shownCluster ? `Cluster ${cvdClusterList.indexOf(shownCluster) + 1} of ${cvdClusterList.length}` : `${cvdClusterList.length} cluster${cvdClusterList.length === 1 ? "" : "s"}`}</span>
            <button type="button" aria-label="Later cluster" disabled={shownCluster === cvdClusterList.at(-1)} onClick={() => stepCluster(1)}>›</button>
          </div>
        )}
        <RowResizeHandles hostRef={plotHostRef}
                          rows={[{ name: "price", axis: "y", weight: rowWeightList[0], folded: false },
                                 ...indicatorRows.map((r, k) => ({ name: r, axis: `y${suffixOf(r)}`, weight: rowWeightList[k + 1], folded: isFolded(r) }))]}
                          onResize={(w) => setRowWeights((o) => ({ ...o, ...w }))} onReset={() => setRowWeights({})} />
        <ChartCrosshair hostRef={plotHostRef} bars={bars} rows={readoutRows} interval={interval} swingSpans={swingSpans}
                        zone={zoneOffset ? zoneShort(zoneOffset) : undefined}
                        swingPoints={swingPointInfo} candleTimes={candleTimes} divergenceBox={divergenceBox} boxExtras={boxExtras} emaClusterBox={emaClusterBox} compositeBox={compositeBox} cvdClusterBox={cvdClusterBox} trendBox={trendBox} checklistBox={checklistBox}
                        volumeAxis={volRow ? `y${suffixOf("vol")}` : undefined}
                        panel={dataPanelOpen ? dataPanelEl : null} />
        </div>
        </div>
        {dataPanelOpen ? (
          <aside className="chart-data-panel" aria-label="Chart Values">
            <header>
              <span>Chart Values</span>
              <button type="button" onClick={() => setDataPanelOpen(false)} aria-label="Fold the chart values" title="Fold the chart values">
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </header>
            {clusterOn && (
              <label className="chk-switch">
                <span>Parameter checklist</span>
                <input type="checkbox" role="switch" aria-label="Parameter checklist" checked={!checklistOff} onChange={(e) => setChecklistOff(!e.target.checked)} />
              </label>
            )}
            <div ref={setDataPanelEl} className="cdp-scroll" />
          </aside>
        ) : (
          <button type="button" className="chart-data-tab" onClick={() => setDataPanelOpen(true)}
                  aria-label="Open the chart values" title="Open the chart values">
            <ChevronLeft className="h-4 w-4" aria-hidden /><span>Chart Values</span>
          </button>
        )}
      </div>

      <ChartRangeBar
        firstBarMs={bars.length ? new Date(bars[0].t).getTime() : null}
        lastBarMs={bars.length ? new Date(bars[bars.length - 1].t).getTime() : null}
        activeRange={activeRange}
        logScale={logScale}
        onRange={(id, start, end) => { setVisibleRange({ start, end }); setActiveRange(id || null) }}
        onToggleLog={() => setLogScale((v) => !v)}
        onAuto={() => { setVisibleRange(null); setActiveRange(null); setLogScale(false); setManualY(null) }}
      />
    </div>
  )
}
