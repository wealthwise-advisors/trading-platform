/**
 * How the price chart is drawn, from the Style menu: chart type, candle
 * colours, background, extended-hours shading, space after the last bar and a
 * compared symbol (requested 2026-11-10, after thinkorswim's chart settings).
 *
 * Only presentation. Every indicator, the hover box and the strategy keep
 * reading the real bars; a Heikin Ashi or Renko chart changes what is drawn,
 * not what is measured.
 */

import type { OHLCVRecord } from "./types"

export type ChartType = "candles" | "heikin" | "bars" | "line" | "renko"

export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "bars", label: "OHLC bars" },
  { id: "line", label: "Line" },
  { id: "renko", label: "Renko" },
]

export interface ChartStyle {
  type: ChartType
  up: string
  down: string
  /** thinkorswim's dark maroon instead of the app's background. */
  maroon: boolean
  /** Tint the bars outside 09:30-16:00 ET. */
  shadeExtended: boolean
  /** Empty bars' worth of space after the last bar. */
  rightSpace: number
  /** Renko brick in points; null works one out from the bars. */
  renkoBrick: number | null
  /** A second symbol drawn on its own scale; null for none. */
  compare: string | null
  // Chart settings in TradingView's layout (user, 2026-12-18). Each default is the chart as it was.
  /** Candle borders and wicks; null: the body's colour. */
  borderUp: string | null
  borderDown: string | null
  /** Price decimals in the status line and on the price scale; -1: the chart's own (2). */
  precision: number
  /** Status line: the symbol's name, the O H L C values, the bar's change. */
  statusTitle: boolean
  statusValues: boolean
  statusChange: boolean
  /** Scales and lines: a dotted line at the last close; the highest and lowest on screen. */
  lastLine: boolean
  highLow: boolean
  /** Canvas: background (null: the theme's), grid lines and their colour, crosshair, scale text. */
  background: string | null
  /** Grid lines: both ways, vertical only, horizontal only or none; vertical / horizontal colours. */
  gridMode: GridMode
  gridColor: string | null
  gridColorH: string | null
  crosshair: string
  textColor: string | null
  textSize: number
  // The full TradingView set (user, 2026-12-18: "world-class settings, as TradingView"). Defaults keep the chart as it was.
  // Symbol
  /** Each candle coloured by its close against the previous close, not against its own open. */
  prevClose: boolean
  /** Candle bodies filled; off draws them hollow. */
  body: boolean
  // Status line
  statusLogo: boolean
  titleMode: TitleMode
  /** A dot saying whether CME futures are trading now. */
  marketStatus: boolean
  statusVolume: boolean
  /** Change against the previous trading day's last close. */
  lastDayChange: boolean
  /** Study rows: their name, the lengths in it, their last value. */
  indTitles: boolean
  indInputs: boolean
  indValues: boolean
  // Scales and lines
  /** Time left in the newest candle, beside the last price (live data). */
  countdown: boolean
  /** The last price's tag on the price scale. */
  lastLabel: boolean
  /** A line at the previous trading day's last close. */
  prevDayClose: boolean
  dayOfWeek: boolean
  dateFormat: DateFormat
  hours12: boolean
  // Canvas
  bgMode: "solid" | "gradient"
  /** The gradient's lower colour. */
  background2: string | null
  /** The lines between the chart's rows. */
  separators: string | null
  crosshairStyle: "dash" | "dot" | "solid"
  crosshairWidth: number
  /** The symbol and timeframe faint in the chart's background. */
  watermark: boolean
  watermarkColor: string
  /** The price and time scales' own lines. */
  scaleLines: string | null
  /** The 1D · 5D · 1M … row under the chart. */
  navButtons: boolean
  /** Extra room above and below the candles, % of their range. */
  marginTop: number
  marginBottom: number
  // Trading
  /** The strategy's entry and exit marks on the candles. */
  executions: boolean
  /** Their price beside each mark. */
  execLabels: boolean
  /** The CVD Cluster trade's box with Entry, SL and Exit. */
  positionBox: boolean
  /** A trade's result in points or in dollars. */
  pnlMoney: boolean
  // Alerts
  alertLines: boolean
  alertColor: string | null
  // Events
  /** A dotted line where each trading day starts (6 PM ET). */
  sessionBreaks: boolean
}

export type GridMode = "both" | "vert" | "horz" | "none"
export type TitleMode = "both" | "ticker" | "description"
export type DateFormat = "auto" | "dmy" | "mdy" | "iso"

export const DEFAULT_CHART_STYLE: ChartStyle = {
  type: "candles", up: "#2dd4bf", down: "#f0576b", maroon: false,
  shadeExtended: true, rightSpace: 3, renkoBrick: null, compare: null,
  borderUp: null, borderDown: null, precision: -1, statusTitle: true, statusValues: true, statusChange: true,
  lastLine: false, highLow: false, background: null, gridMode: "both", gridColor: null, gridColorH: null, crosshair: "#6b6b8a", textColor: null, textSize: 11,
  prevClose: false, body: true,
  statusLogo: true, titleMode: "both", marketStatus: false, statusVolume: false, lastDayChange: false, indTitles: true, indInputs: true, indValues: true,
  countdown: false, lastLabel: true, prevDayClose: false, dayOfWeek: false, dateFormat: "auto", hours12: false,
  bgMode: "solid", background2: null, separators: null, crosshairStyle: "dash", crosshairWidth: 1, watermark: false, watermarkColor: "#ffffff",
  scaleLines: null, navButtons: true, marginTop: 0, marginBottom: 0,
  executions: true, execLabels: false, positionBox: true, pnlMoney: false,
  alertLines: true, alertColor: null,
  sessionBreaks: false,
}

export const MAROON_BG = "#1a0508"
export const CHART_STYLE_STORE_KEY = "autotrader.chartStyle"

const HEX = /^#[0-9a-f]{6}$/i
const hexOrNull = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v : null)
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d)
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d)
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && v >= lo && v <= hi ? v : d)

/** Never throws; anything unrecognised in storage falls back to the default. */
export function loadChartStyle(): ChartStyle {
  try {
    const raw = localStorage.getItem(CHART_STYLE_STORE_KEY)
    if (!raw) return { ...DEFAULT_CHART_STYLE }
    const s = JSON.parse(raw) as Partial<ChartStyle> | null
    if (!s || typeof s !== "object" || Array.isArray(s)) return { ...DEFAULT_CHART_STYLE }
    const d = DEFAULT_CHART_STYLE
    return {
      type: CHART_TYPES.some((c) => c.id === s.type) ? s.type! : d.type,
      up: typeof s.up === "string" && HEX.test(s.up) ? s.up : d.up,
      down: typeof s.down === "string" && HEX.test(s.down) ? s.down : d.down,
      maroon: typeof s.maroon === "boolean" ? s.maroon : d.maroon,
      shadeExtended: typeof s.shadeExtended === "boolean" ? s.shadeExtended : d.shadeExtended,
      rightSpace: typeof s.rightSpace === "number" && s.rightSpace >= 0 && s.rightSpace <= 200
        ? Math.round(s.rightSpace) : d.rightSpace,
      renkoBrick: typeof s.renkoBrick === "number" && s.renkoBrick > 0 ? s.renkoBrick : null,
      compare: typeof s.compare === "string" && /^[A-Z0-9/]{1,8}$/.test(s.compare) ? s.compare : null,
      borderUp: hexOrNull(s.borderUp), borderDown: hexOrNull(s.borderDown),
      precision: Number.isInteger(s.precision) && s.precision! >= -1 && s.precision! <= 6 ? s.precision! : d.precision,
      statusTitle: bool(s.statusTitle, d.statusTitle), statusValues: bool(s.statusValues, d.statusValues), statusChange: bool(s.statusChange, d.statusChange),
      lastLine: bool(s.lastLine, d.lastLine), highLow: bool(s.highLow, d.highLow),
      // gridMode replaced the on / off `grid` of the first version: an old "off" stays off.
      background: hexOrNull(s.background), gridMode: oneOf(s.gridMode, ["both", "vert", "horz", "none"] as const, (s as { grid?: unknown }).grid === false ? "none" : d.gridMode),
      gridColor: hexOrNull(s.gridColor), gridColorH: hexOrNull(s.gridColorH),
      crosshair: typeof s.crosshair === "string" && HEX.test(s.crosshair) ? s.crosshair : d.crosshair,
      textColor: hexOrNull(s.textColor),
      textSize: typeof s.textSize === "number" && s.textSize >= 8 && s.textSize <= 20 ? Math.round(s.textSize) : d.textSize,
      prevClose: bool(s.prevClose, d.prevClose), body: bool(s.body, d.body),
      statusLogo: bool(s.statusLogo, d.statusLogo), titleMode: oneOf(s.titleMode, ["both", "ticker", "description"] as const, d.titleMode),
      marketStatus: bool(s.marketStatus, d.marketStatus), statusVolume: bool(s.statusVolume, d.statusVolume), lastDayChange: bool(s.lastDayChange, d.lastDayChange),
      indTitles: bool(s.indTitles, d.indTitles), indInputs: bool(s.indInputs, d.indInputs), indValues: bool(s.indValues, d.indValues),
      countdown: bool(s.countdown, d.countdown), lastLabel: bool(s.lastLabel, d.lastLabel), prevDayClose: bool(s.prevDayClose, d.prevDayClose),
      dayOfWeek: bool(s.dayOfWeek, d.dayOfWeek), dateFormat: oneOf(s.dateFormat, ["auto", "dmy", "mdy", "iso"] as const, d.dateFormat), hours12: bool(s.hours12, d.hours12),
      bgMode: oneOf(s.bgMode, ["solid", "gradient"] as const, d.bgMode), background2: hexOrNull(s.background2), separators: hexOrNull(s.separators),
      crosshairStyle: oneOf(s.crosshairStyle, ["dash", "dot", "solid"] as const, d.crosshairStyle), crosshairWidth: num(s.crosshairWidth, 1, 4, d.crosshairWidth),
      watermark: bool(s.watermark, d.watermark), watermarkColor: typeof s.watermarkColor === "string" && HEX.test(s.watermarkColor) ? s.watermarkColor : d.watermarkColor,
      scaleLines: hexOrNull(s.scaleLines), navButtons: bool(s.navButtons, d.navButtons),
      marginTop: num(s.marginTop, 0, 50, d.marginTop), marginBottom: num(s.marginBottom, 0, 50, d.marginBottom),
      executions: bool(s.executions, d.executions), execLabels: bool(s.execLabels, d.execLabels), positionBox: bool(s.positionBox, d.positionBox), pnlMoney: bool(s.pnlMoney, d.pnlMoney),
      alertLines: bool(s.alertLines, d.alertLines), alertColor: hexOrNull(s.alertColor),
      sessionBreaks: bool(s.sessionBreaks, d.sessionBreaks),
    }
  } catch {
    return { ...DEFAULT_CHART_STYLE }
  }
}

export function saveChartStyle(s: ChartStyle): void {
  try {
    localStorage.setItem(CHART_STYLE_STORE_KEY, JSON.stringify(s))
  } catch {
    // Remembering the choice is a convenience; the chart works without it.
  }
}

/**
 * Heikin Ashi: close = (O+H+L+C)/4, open = midpoint of the previous HA candle
 * (the first one's own (O+C)/2), high and low widened to take both in.
 */
export function heikinAshi(bars: ReadonlyArray<OHLCVRecord>): OHLCVRecord[] {
  const out: OHLCVRecord[] = []
  bars.forEach((b, i) => {
    const c = (b.o + b.h + b.l + b.c) / 4
    const o = i === 0 ? (b.o + b.c) / 2 : (out[i - 1].o + out[i - 1].c) / 2
    out.push({ t: b.t, o, h: Math.max(b.h, o, c), l: Math.min(b.l, o, c), c, v: b.v })
  })
  return out
}

/** A brick size from the data: twice the median bar range, to the tick. */
export function autoRenkoBrick(bars: ReadonlyArray<OHLCVRecord>, tick = 0.25): number {
  const ranges = bars.map((b) => b.h - b.l).filter((r) => r > 0).sort((a, b) => a - b)
  const median = ranges.length ? ranges[Math.floor(ranges.length / 2)] : tick
  return Math.max(tick, Math.round((median * 2) / tick) * tick)
}

/**
 * Renko from closes. A brick forms each time the close moves a full brick
 * beyond the last one; turning round takes two, the usual rule. Each brick is
 * stamped with the bar that completed it, so several can share a time.
 */
export function renkoBricks(bars: ReadonlyArray<OHLCVRecord>, size: number): OHLCVRecord[] {
  if (!bars.length || !(size > 0)) return []
  const out: OHLCVRecord[] = []
  let lo = Math.round(bars[0].c / size) * size
  let hi = lo
  for (const b of bars) {
    while (b.c >= hi + size) {
      out.push({ t: b.t, o: hi, h: hi + size, l: hi, c: hi + size, v: null })
      lo = hi
      hi += size
    }
    while (b.c <= lo - size) {
      out.push({ t: b.t, o: lo, h: lo, l: lo - size, c: lo - size, v: null })
      hi = lo
      lo -= size
    }
  }
  return out
}

const RTH_OPEN = 9 * 60 + 30
const RTH_CLOSE = 16 * 60

function minuteOfDay(t: string): number | null {
  const m = /[T ](\d\d):(\d\d)/.exec(t)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * Runs of bars outside 09:30-16:00 ET, as [first bar, last bar] pairs, for
 * shading. Daily and longer bars have no session, so they return nothing.
 */
/** `offset`: minutes the times are shifted from Eastern (Central -60), so regular hours move with them. */
export function extendedHoursSpans(times: ReadonlyArray<string>, stepMs: number, offset = 0): [string, string][] {
  if (!(stepMs > 0) || stepMs >= 20 * 3_600_000) return []
  const out: [string, string][] = []
  let start: string | null = null
  let prev: string | null = null
  for (const t of times) {
    const m = minuteOfDay(t)
    const outside = m != null && (m < RTH_OPEN + offset || m >= RTH_CLOSE + offset)
    if (outside && start == null) start = t
    if (!outside && start != null) {
      out.push([start, prev!])
      start = null
    }
    prev = t
  }
  if (start != null && prev != null) out.push([start, prev])
  return out
}

/** Three whole-number ticks at 20%, 50% and 80% of an axis range: off its edges, so
 *  stacked rows cannot print over each other. [0, 100] gives 20, 50, 80. */
export function innerTicks(range: [number, number] | number[]): number[] {
  const [a, b] = range
  return [0.2, 0.5, 0.8].map((f) => Math.round(a + (b - a) * f))
}
