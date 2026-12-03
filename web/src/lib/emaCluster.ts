/**
 * EMA Cluster (sir's email, 2026-12-03): EMA 9, 20 and 50 pinching together before a breakout.
 *
 *   EMA spread = (max(EMA9, EMA20, EMA50) - min(...)) / EMA50;  tight cluster when spread <= delta
 *   (/ES: delta 0.0003 - 0.0008, his example 0.0005; stocks 0.002).
 *
 * And for /ES, |EMA9 - EMA20| in points against his per-timeframe matrix: Compression /
 * Healthy trend / Overextended. Points decide the zone; the ATR multiple is shown alongside.
 */
import type { ReadoutLine } from "./chartReadout"

export function emaSpread(e9: number | null | undefined, e20: number | null | undefined, e50: number | null | undefined): number | null {
  if (e9 == null || e20 == null || e50 == null || !e50) return null
  return (Math.max(e9, e20, e50) - Math.min(e9, e20, e50)) / e50
}

/** Sir's /ES matrix, |EMA9 - EMA20| in points: [minutes, compression below, trend from, trend to,
 *  overextended above]. Rows he sent: 1m to 1h. shortcut: 3m, 2h, 4h, Daily, Weekly are not in his
 *  table yet (it stops at 1 hour) -- no zone is shown there until he sends them. */
const ES_ZONES: readonly (readonly [number, number, number, number, number])[] = [
  [1, 1.5, 3.0, 6.0, 9.0],
  [5, 3.0, 5.25, 10.25, 14.75],
  [10, 4.5, 7.5, 14.75, 20.75],
  [15, 6.0, 9.5, 19.25, 26.75],
  [20, 7.5, 11.75, 23.75, 32.5],
  [30, 9.5, 14.75, 29.5, 40.75],
  [45, 11.75, 18.5, 37.0, 50.25],
  [60, 14.75, 22.25, 44.5, 59.25],
]

export type EsZone = "compression" | "trend" | "overextended" | "between"

export function esZoneRow(minutes: number) {
  return ES_ZONES.find((r) => r[0] === minutes) ?? null
}

/** The zone for |EMA9 - EMA20| = `pts` on a `minutes` chart; null where sir's table has no row. */
export function esZone(pts: number, minutes: number): EsZone | null {
  const row = esZoneRow(minutes)
  if (!row) return null
  const [, squeeze, lo, hi, over] = row
  if (pts < squeeze) return "compression"
  if (pts > over) return "overextended"
  if (pts >= lo && pts <= hi) return "trend"
  return "between"   // the gaps in his table (e.g. 5m: 3.00 - 5.25); asked what to call them
}

/** Runs of bars [from, to] where the spread is a tight cluster: the green band on the chart. */
export function clusterRuns(spread: readonly (number | null)[], delta: number): [number, number][] {
  const out: [number, number][] = []
  spread.forEach((s, i) => {
    if (s == null || s > delta) return
    const last = out[out.length - 1]
    if (last && last[1] === i - 1) last[1] = i
    else out.push([i, i])
  })
  return out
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
  between: ["Between zones", "#94a3b8"],
}

/** The EMA Cluster box in the Data panel, in words. */
export function emaClusterLines(x: { e9: number | null; e20: number | null; e50: number | null; atr: number | null;
                                     delta: number; minutes: number | null; es: boolean; tick?: number }): ReadoutLine[] {
  const spread = emaSpread(x.e9, x.e20, x.e50)
  if (spread == null || x.e9 == null || x.e20 == null) return []
  const tight = spread <= x.delta
  const pts = Math.abs(x.e9 - x.e20)
  const lines: ReadoutLine[] = [
    { label: "EMA spread", value: `${(spread * 100).toFixed(3)}% · ${tight ? "tight cluster" : "not clustered"}`,
      valueColor: tight ? ZONE_WORDS.compression[1] : undefined },
    { label: "EMA 9 − EMA 20", value: `${pts.toFixed(2)} pts${x.tick ? ` (${Math.round(pts / x.tick)} ticks)` : ""}` },
  ]
  if (x.atr) lines.push({ label: "vs ATR(14)", value: `${(pts / x.atr).toFixed(2)}×` })
  if (x.es && x.minutes != null) {
    const zone = esZone(pts, x.minutes)
    lines.push(zone ? { label: "Zone", value: ZONE_WORDS[zone][0], valueColor: ZONE_WORDS[zone][1] }
                    : { label: "Zone", value: "no thresholds for this timeframe yet", valueColor: "#64748b" })
  }
  return lines
}
