/**
 * What every chart row reads at the bar under the cursor.
 *
 * thinkorswim shows one vertical line through all its panels and a value box in
 * each of them at once, wherever the mouse is (requested 2026-11-10). Plotly's
 * own hover only speaks for the subplot under the mouse, so the boxes are drawn
 * by ChartCrosshair from what is here.
 *
 * The per-bar series come from the traces the chart actually built, so a box
 * can only list what is drawn: switch a study off and it leaves the box too.
 */

import type { OHLCVRecord } from "./types"
import { buyerSellerSplit } from "./volumeAverage"
import { vwapLevelColors } from "./vwapLevels"

export interface ReadoutLine {
  label: string
  value: string
  /** Colours the whole line. */
  color?: string
  /** Colours only the number, leaving the label plain. */
  valueColor?: string
  /** A section heading, or a dotted rule between sections. */
  kind?: "heading" | "divider"
  /** Drawn as a bullet point under a heading. */
  bullet?: boolean
  /** A table row: these cells in fixed columns instead of label / value; `header` for the column names. */
  cells?: string[]
  /** A colour per cell; without one, zeros are grey, minus red and the rest green. */
  cellColors?: (string | undefined)[]
  header?: boolean
  /** The table's own column widths (CSS grid), when the default ones are too even. */
  columns?: string
}

export interface ReadoutSeries {
  label: string
  color?: string
  values: ReadonlyArray<number | null>
  digits: number
}

export interface ReadoutRow {
  /** Plotly's axis id for the row: y, y2, y3... */
  axis: string
  title: string
  series: ReadoutSeries[]
  /** Lines that do not change bar to bar: overbought, POC... */
  fixed: ReadoutLine[]
  /** Price row only: session VWAP and its shipped +2 sigma band. */
  vwap?: { mid: ReadonlyArray<number | null>; upper2: ReadonlyArray<number | null>; levels: readonly number[] }
  /** Price row only: POC, VAHigh and VALow, for thinkorswim's VolumeProfile block. */
  profile?: ReadoutLine[]
}

const PROFILE_HEAD = "#ff5252"

/** One VWAP study: a heading, then VWAP and its bands at +/- dev sigma. */
export function vwapBlock(
  dev: number, mid: number | null | undefined, upper2: number | null | undefined,
  colors: { head: string; upper: string; lower: string },
): ReadoutLine[] {
  const sigma = mid != null && upper2 != null ? (upper2 - mid) / 2 : null
  const band = (sign: number) => (sigma == null ? null : mid! + sign * dev * sigma)
  return [
    { label: `VWAP (${(-dev).toFixed(1)}, ${dev.toFixed(1)}, DAY)`, value: "", color: colors.head },
    { label: "VWAP", value: formatReadoutNumber(mid), color: colors.head },
    { label: "UpperBand", value: formatReadoutNumber(band(1)), color: colors.upper },
    { label: "LowerBand", value: formatReadoutNumber(band(-1)), color: colors.lower },
  ]
}

interface TraceLike {
  type?: string
  name?: string
  x?: unknown
  y?: unknown
  yaxis?: string
  line?: { color?: unknown }
}

export function formatReadoutNumber(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "N/A"
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** "2026-11-09T11:33:00" -> "11/9/26 11:33 AM", as thinkorswim's box prints it. */
export function formatReadoutDate(t: string): string {
  const m = /^\d\d(\d\d)-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(t)
  if (!m) return t
  const hour = Number(m[4])
  return `${Number(m[2])}/${Number(m[3])}/${m[1]} ${hour % 12 || 12}:${m[5]} ${hour < 12 ? "AM" : "PM"}`
}

/**
 * The traces plotted one point per bar, grouped by row. Identity on `times` is
 * the test: swing lines and trade markers have their own x arrays and are not
 * readings of the bar.
 */
export function seriesByAxis(traces: ReadonlyArray<TraceLike>, times: ReadonlyArray<string>): Map<string, ReadoutSeries[]> {
  const out = new Map<string, ReadoutSeries[]>()
  for (const d of traces) {
    if (d.x !== times || !Array.isArray(d.y) || !d.name) continue
    const axis = d.yaxis ?? "y"
    const list = out.get(axis) ?? []
    list.push({
      label: d.name, values: d.y as (number | null)[],
      digits: d.name === "Vol" || d.name === "Delta" || d.name === "CVD" ? 0 : 2,
      color: typeof d.line?.color === "string" ? d.line.color : undefined,
    })
    out.set(axis, list)
  }
  return out
}

/** Index of the bar nearest `value`; `sorted` ascending. -1 when empty. */
export function nearestBarIndex(sorted: ReadonlyArray<number>, value: number): number {
  if (!sorted.length) return -1
  let lo = 0, hi = sorted.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && value - sorted[lo - 1] <= sorted[lo] - value ? lo - 1 : lo
}

export function priceLines(bar: OHLCVRecord): ReadoutLine[] {
  return [
    { label: "Date", value: formatReadoutDate(bar.t) },
    { label: "Open", value: formatReadoutNumber(bar.o) },
    { label: "High", value: formatReadoutNumber(bar.h) },
    { label: "Low", value: formatReadoutNumber(bar.l) },
    { label: "Close", value: formatReadoutNumber(bar.c) },
    { label: "Range", value: formatReadoutNumber(bar.h - bar.l) },
  ]
}

export function volumeSplitLines(bar: OHLCVRecord): ReadoutLine[] {
  const s = buyerSellerSplit(bar)
  if (!s) return [{ label: "Buyers", value: "N/A" }, { label: "Sellers", value: "N/A" }]
  return [
    { label: "Buyers", value: `${formatReadoutNumber(s.buyers, 0)} (${(s.buyerPct * 100).toFixed(2)}%)`, color: "#26a69a" },
    { label: "Sellers", value: `${formatReadoutNumber(s.sellers, 0)} (${(s.sellerPct * 100).toFixed(2)}%)`, color: "#ef5350" },
  ]
}

/** One row's box at bar `i`. The price and volume rows add their bar lines. */
export function readoutLines(row: ReadoutRow, bar: OHLCVRecord, i: number, volumeAxis?: string): ReadoutLine[] {
  const series = row.series.map((s) => ({ label: s.label, color: s.color, value: formatReadoutNumber(s.values[i], s.digits) }))
  const blocks = (row.vwap?.levels ?? []).map((dev) =>
    vwapBlock(dev, row.vwap!.mid[i], row.vwap!.upper2[i], vwapLevelColors(dev)))
  const profile = row.profile
    ? [{ label: "VolumeProfile", value: "", color: PROFILE_HEAD }, ...row.profile]
    : []
  return [
    ...(row.axis === "y" ? priceLines(bar) : []),
    // The profile sits after the first VWAP study, where thinkorswim lists it.
    ...(blocks[0] ?? []),
    ...profile,
    ...blocks.slice(1).flat(),
    ...series,
    ...(row.axis === volumeAxis ? volumeSplitLines(bar) : []),
    ...row.fixed,
  ]
}

/** One line per row for when the data panel is folded (2026-11-29): the values that move bar
 *  to bar, never the fixed levels. Price gives the bar's OHLC (its many overlays are the panel's). */
export function compactReadout(row: ReadoutRow, bar: OHLCVRecord, i: number): { label: string; value: string; color?: string }[] {
  if (row.axis === "y") {
    return [["O", bar.o], ["H", bar.h], ["L", bar.l], ["C", bar.c]].map(([label, v]) =>
      ({ label: label as string, value: formatReadoutNumber(v as number) }))
  }
  return row.series.map((s) => ({ label: s.label, value: formatReadoutNumber(s.values[i], s.digits), color: s.color }))
}

/** The crosshair's time tag on the bottom axis: "11/27 1:45 PM", or "11/27/26" for a daily bar. */
export function cursorTimeLabel(t: string, daily = false): string {
  const m = /^\d\d(\d\d)-(\d\d)-(\d\d)[T ](\d\d):(\d\d)/.exec(t)
  if (!m) return t
  if (daily) return `${Number(m[2])}/${Number(m[3])}/${m[1]}`
  const hour = Number(m[4])
  return `${Number(m[2])}/${Number(m[3])} ${hour % 12 || 12}:${m[5]} ${hour < 12 ? "AM" : "PM"}`
}

/** The measure tool's two lines (2026-11-30): "+12.50 (+0.21%)" and "14 bars · 1h 10m".
 *  `pct` only on the price row: a % of an oscillator's value means nothing. */
export function measureLabel({ from, to, bars, fromT, toT, pct }:
  { from: number; to: number; bars: number; fromT: string; toT: string; pct: boolean }): [string, string] {
  const d = to - from
  const sign = d > 0 ? "+" : d < 0 ? "-" : ""
  const num = (v: number) => Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const move = `${sign}${num(d)}${pct && from ? ` (${sign}${num((d / from) * 100)}%)` : ""}`
  let min = Math.round(Math.abs(Date.parse(toT) - Date.parse(fromT)) / 60000)
  const days = Math.floor(min / 1440); min -= days * 1440
  const hours = Math.floor(min / 60); min -= hours * 60
  const span = [days && `${days}d`, hours && `${hours}h`, (min || (!days && !hours)) && `${min}m`].filter(Boolean).join(" ")
  const n = Math.abs(bars)
  return [move, `${n} bar${n === 1 ? "" : "s"} · ${span}`]
}
