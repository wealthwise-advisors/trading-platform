/**
 * EMA Cluster (sir's email, 2026-12-03): EMA 9, 20 and 50 pinching together before a breakout.
 *
 *   EMA spread = (max(EMA9, EMA20, EMA50) - min(...)) / EMA50;  tight cluster when spread <= delta
 *   (/ES: delta 0.0003 - 0.0008, his example 0.0005; stocks 0.002).
 *
 * For /ES and /MES on 1m - 1h, |EMA9 - EMA20| against the per-timeframe matrix decides instead:
 * Compression / Healthy trend / Overextended / Neutral, by its multiple of ATR(14) by default.
 * Answers to the open points, 2026-12-03: zones up to 1 hour, none on 3m; the table decides where
 * it has the timeframe, delta per timeframe elsewhere; gaps are Neutral; ATR(14) decides; ES = MES.
 */
import type { ReadoutLine } from "./chartReadout"

export function emaSpread(e9: number | null | undefined, e20: number | null | undefined, e50: number | null | undefined): number | null {
  if (e9 == null || e20 == null || e50 == null || !e50) return null
  return (Math.max(e9, e20, e50) - Math.min(e9, e20, e50)) / e50
}

/** The /ES matrix from the specification, |EMA9 - EMA20|: [minutes, then in points: compression
 *  below, trend from, trend to, overextended above; then the same four as multiples of ATR(14)].
 *  1m to 1h only, no 3m (answer 1, 2026-12-03). 1h's overextended ATR value, cut off in the table,
 *  sent later the same day: > 2.25x (237 ticks). */
const ES_ZONES: readonly (readonly [number, number, number, number, number, number, number, number, number | null])[] = [
  [1, 1.5, 3.0, 6.0, 9.0, 0.15, 0.25, 0.6, 0.85],
  [5, 3.0, 5.25, 10.25, 14.75, 0.2, 0.35, 0.8, 1.1],
  [10, 4.5, 7.5, 14.75, 20.75, 0.25, 0.4, 0.95, 1.3],
  [15, 6.0, 9.5, 19.25, 26.75, 0.3, 0.5, 1.15, 1.5],
  [20, 7.5, 11.75, 23.75, 32.5, 0.35, 0.55, 1.25, 1.65],
  [30, 9.5, 14.75, 29.5, 40.75, 0.4, 0.65, 1.4, 1.85],
  [45, 11.75, 18.5, 37.0, 50.25, 0.45, 0.75, 1.55, 2.0],
  [60, 14.75, 22.25, 44.5, 59.25, 0.5, 0.85, 1.75, 2.25],
]

export type EsZone = "compression" | "trend" | "overextended" | "neutral"
export type ZoneBasis = "atr" | "points"

export function esZoneRow(minutes: number) {
  return ES_ZONES.find((r) => r[0] === minutes) ?? null
}

/** The zone for |EMA9 - EMA20| = `pts` on a `minutes` chart: by its multiple of ATR(14) by default
 *  (answer 4), else by points; points too while ATR has no value yet. null where the table has no row. */
export function esZone(pts: number, minutes: number, atrValue: number | null, by: ZoneBasis = "atr"): EsZone | null {
  const row = esZoneRow(minutes)
  if (!row) return null
  const useAtr = by === "atr" && !!atrValue
  const v = useAtr ? pts / atrValue! : pts
  const [squeeze, lo, hi] = useAtr ? [row[5], row[6], row[7]] : [row[1], row[2], row[3]]
  if (v < squeeze) return "compression"
  if (useAtr && row[8] != null ? v > row[8] : pts > row[4]) return "overextended"
  if (v >= lo && v <= hi) return "trend"
  return "neutral"   // the gaps between zones (answer 3)
}

/** Compression per bar (answer 2): where the table has the timeframe (/ES, /MES) it decides;
 *  elsewhere the EMA spread against that timeframe's delta. */
export function compressionFlags(e9: readonly (number | null | undefined)[], e20: readonly (number | null | undefined)[],
                                 e50: readonly (number | null | undefined)[], atrs: readonly (number | null)[],
                                 minutes: number | null, es: boolean, delta: number, by: ZoneBasis): boolean[] {
  const table = es && minutes != null && !!esZoneRow(minutes)
  return e9.map((a, i) => {
    const b = e20[i]
    if (table) return a != null && b != null ? esZone(Math.abs(a - b), minutes!, atrs[i] ?? null, by) === "compression" : false
    const sp = emaSpread(a, b, e50[i])
    return sp != null && sp <= delta
  })
}

/** Runs of compression bars [from, to]: the green band on the chart. */
export function clusterRuns(flags: readonly boolean[]): [number, number][] {
  const out: [number, number][] = []
  flags.forEach((on, i) => {
    if (!on) return
    const last = out[out.length - 1]
    if (last && last[1] === i - 1) last[1] = i
    else out.push([i, i])
  })
  return out
}

export type ClusterInfo = { from: number; to: number; high: number; low: number
                            breakout: "up" | "down" | null; at: number | null; move: number | null }

/** What each cluster led to (2026-12-03, "just a greenish shade, nothing is there"): its price
 *  range, the first close outside that range within `look` bars, and how far price went past the
 *  edge over the next `look` bars. A squeeze is only worth showing for the breakout after it. */
export function clusterDetails(runs: readonly [number, number][], bars: ReadonlyArray<{ h: number; l: number; c: number }>,
                               look = 20): ClusterInfo[] {
  return runs.map(([from, to]) => {
    const inside = bars.slice(from, to + 1)
    const high = Math.max(...inside.map((b) => b.h)), low = Math.min(...inside.map((b) => b.l))
    let breakout: ClusterInfo["breakout"] = null, at: number | null = null
    for (let k = to + 1; k < Math.min(bars.length, to + 1 + look); k++) {
      if (bars[k].c > high) { breakout = "up"; at = k; break }
      if (bars[k].c < low) { breakout = "down"; at = k; break }
    }
    let move: number | null = null
    if (at != null) {
      const after = bars.slice(at, at + look)
      move = breakout === "up" ? Math.max(...after.map((b) => b.h)) - high : low - Math.min(...after.map((b) => b.l))
    }
    return { from, to, high, low, breakout, at, move }
  })
}

export const BREAKOUT_COLORS = { up: "#22c55e", down: "#ef4444", none: "#94a3b8" } as const

const px = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** The cluster's lines in the Data panel; `time` names a bar. */
export function clusterLines(c: ClusterInfo, time: (i: number) => string): ReadoutLine[] {
  const n = c.to - c.from + 1
  const [a, b] = [time(c.from), time(c.to)]
  const sameDay = a.split(" ")[0] === b.split(" ")[0]
  return [
    { label: "Cluster", value: `${n} bar${n === 1 ? "" : "s"}` },
    { label: "Time", value: `${a} → ${sameDay ? b.slice(b.indexOf(" ") + 1) : b}` },
    { label: "Range", value: `${px(c.low)} – ${px(c.high)} (${(c.high - c.low).toFixed(2)} pts)` },
    c.breakout
      ? { label: "Breakout", value: `${c.breakout === "up" ? "Up" : "Down"} · ${time(c.at!)}`, valueColor: BREAKOUT_COLORS[c.breakout] }
      : { label: "Breakout", value: "None yet", valueColor: BREAKOUT_COLORS.none },
    ...(c.move != null ? [{ label: "Move after", value: `${c.breakout === "up" ? "+" : "−"}${c.move.toFixed(2)} pts` }] : []),
  ]
}

/** Average True Range, Wilder's smoothing; null until `length` bars. */
export function atr(bars: ReadonlyArray<{ h: number; l: number; c: number }>, length = 14): (number | null)[] {
  const out: (number | null)[] = []
  let prev: number | null = null, sum = 0
  bars.forEach((b, i) => {
    const tr = i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l
    if (i < length) {
      sum += tr
      prev = i === length - 1 ? sum / length : null
    } else prev = (prev! * (length - 1) + tr) / length
    out.push(prev)
  })
  return out
}

export const ZONE_WORDS: Record<EsZone, [string, string]> = {
  compression: ["Compression", "#22c55e"],
  trend: ["Healthy trend", "#3b82f6"],
  overextended: ["Overextended", "#f97316"],
  neutral: ["Neutral", "#94a3b8"],
}

/** The EMA Cluster box in the Data panel, in words. Where the table has the timeframe the zone
 *  decides; elsewhere the spread against delta does. */
export function emaClusterLines(x: { e9: number | null; e20: number | null; e50: number | null; atr: number | null;
                                     delta: number; minutes: number | null; es: boolean; tick?: number; by?: ZoneBasis }): ReadoutLine[] {
  const spread = emaSpread(x.e9, x.e20, x.e50)
  if (spread == null || x.e9 == null || x.e20 == null) return []
  const pts = Math.abs(x.e9 - x.e20)
  const table = x.es && x.minutes != null && !!esZoneRow(x.minutes)
  const tight = spread <= x.delta
  const lines: ReadoutLine[] = [
    table ? { label: "EMA spread", value: `${(spread * 100).toFixed(3)}%` }
          : { label: "EMA spread", value: `${(spread * 100).toFixed(3)}% · ${tight ? "tight cluster" : "not clustered"} (δ ${(x.delta * 100).toFixed(2)}%)`,
              valueColor: tight ? ZONE_WORDS.compression[1] : undefined },
    { label: "EMA 9 − EMA 20", value: `${pts.toFixed(2)} pts${x.tick ? ` (${Math.round(pts / x.tick)} ticks)` : ""}` },
  ]
  if (x.atr) lines.push({ label: "vs ATR(14)", value: `${(pts / x.atr).toFixed(2)}×` })
  if (table) {
    const by = x.by ?? "atr"
    const zone = esZone(pts, x.minutes!, x.atr, by)!
    lines.push({ label: "Zone", value: `${ZONE_WORDS[zone][0]} · by ${by === "atr" && x.atr ? "ATR(14)" : "points"}`, valueColor: ZONE_WORDS[zone][1] })
  }
  return lines
}

/** EMA of `values`, as pandas ewm(span, adjust=False): seeded with the first value. */
export function ema(values: readonly number[], span: number): number[] {
  const a = 2 / (span + 1)
  const out: number[] = []
  values.forEach((v, i) => out.push(i ? a * v + (1 - a) * out[i - 1] : v))
  return out
}

/** The Market Grid's EMA Cluster cell (2026-12-03): the newest bar's zone and whether it is in
 *  compression, from that timeframe's candles. shortcut: EMAs start at the first candle the grid
 *  holds, so EMA 50 needs ~50 candles before it matches the chart's to the tick. */
export function emaClusterNow(bars: ReadonlyArray<{ h: number; l: number; c: number }>, minutes: number | null, es: boolean,
                              opts: { by: ZoneBasis; delta: number }) {
  if (!bars.length) return null
  const closes = bars.map((b) => b.c), n = bars.length - 1
  const e9 = ema(closes, 9)[n], e20 = ema(closes, 20)[n], e50 = ema(closes, 50)[n]
  const atrNow = atr(bars, 14)[n]
  const pts = Math.abs(e9 - e20)
  const table = es && minutes != null && !!esZoneRow(minutes)
  const zone = table ? esZone(pts, minutes!, atrNow, opts.by) : null
  const spread = emaSpread(e9, e20, e50)!
  return { zone, tight: table ? zone === "compression" : spread <= opts.delta, spread, pts,
           atrX: atrNow ? pts / atrNow : null, by: table && opts.by === "atr" && atrNow ? "ATR(14)" : "points" }
}

/** The delta for a timeframe where the zone table has no row: 3m, 2h, 4h, Daily, Weekly each have
 *  their own (answer 2, 2026-12-03); any other the general one. */
export function emaDeltaFor(minutes: number | null, set: { d3m: number; d2h: number; d4h: number; d1d: number; d1w: number; delta: number }): number {
  return ({ 3: set.d3m, 120: set.d2h, 240: set.d4h, 1440: set.d1d, 10080: set.d1w } as Record<number, number>)[minutes ?? 0] ?? set.delta
}
