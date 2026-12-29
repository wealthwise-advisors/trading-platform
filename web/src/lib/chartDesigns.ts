/** The drawings behind the 2026-12-18 upgrade (from the pictures the user chose): shapes worked out
 *  here, drawn by CandlestickChart. Times are the chart's own; x may fall between two candles. */

import type { TradeRecord } from "./types"

const ms = (t: string) => new Date(t).getTime()

export interface CvdBox { from: string; to: string; lo: number; hi: number; last: number }

/** One box per CVD session: how far it went each way and where it ended. `sessions` names each candle's. */
export function cvdBoxes(t: readonly string[], cvd: readonly (number | null)[], sessions: readonly string[]): CvdBox[] {
  const out: (CvdBox & { key: string })[] = []
  t.forEach((x, i) => {
    const v = cvd[i]
    if (v == null) return
    const box = out.at(-1)
    if (box?.key === sessions[i]) { box.to = x; box.last = v; box.lo = Math.min(box.lo, v); box.hi = Math.max(box.hi, v) }
    else out.push({ key: sessions[i], from: x, to: x, lo: Math.min(0, v), hi: Math.max(0, v), last: v })
  })
  return out.map(({ key: _, ...b }) => b)
}

export interface TradeBox { from: string; to: string; lo: number; hi: number; points: number; won: boolean; long: boolean }

/** A finished trade from its entry to its exit, newest last. */
export function tradeBoxes(trades: readonly TradeRecord[], start: number, end: number): TradeBox[] {
  return trades.flatMap((tr) => {
    if (!tr.exit_time || tr.exit_price == null || ms(tr.exit_time) < start || ms(tr.entry_time) > end) return []
    const long = tr.direction === "LONG", points = long ? tr.exit_price - tr.entry_price : tr.entry_price - tr.exit_price
    return [{ from: tr.entry_time, to: tr.exit_time, lo: Math.min(tr.entry_price, tr.exit_price), hi: Math.max(tr.entry_price, tr.exit_price), points, won: points >= 0, long }]
  })
}

export interface TrendSeries { t: string[]; ema: (number | null)[]; rsi13: (number | null)[]; stoch: (number | null)[]; mfi: (number | null)[]; vwap: (number | null)[]; swing: { t: string; s: string }[] }
export type TrendCell = { text: string; way: 1 | 0 | -1 }

/** What each timeframe said when the candle at `until` closed: only candles closed by then. */
export function trendRows(trend: Record<string, TrendSeries>, until: string): { tf: string; cells: TrendCell[] }[] {
  const way = (v: number | null | undefined) => (v == null ? 0 : (Math.sign(v) as 1 | 0 | -1))
  return Object.entries(trend).map(([tf, s]) => {
    const i = s.t.findLastIndex((x) => x <= until), swing = s.swing.findLast((p) => p.t <= until)?.s
    const level = (v: number | null | undefined, high: number): TrendCell =>
      v == null ? { text: "–", way: 0 } : { text: String(Math.round(v)), way: v > high ? 1 : v < 100 - high ? -1 : 0 }
    return { tf, cells: [
      { text: i < 0 || s.ema[i] == null ? "–" : ["down", "mixed", "up"][s.ema[i]! + 1], way: way(i < 0 ? null : s.ema[i]) },
      level(s.rsi13[i], 60), level(s.stoch[i], 80), level(s.mfi[i], 55),
      { text: i < 0 || s.vwap[i] == null ? "–" : s.vwap[i]! > 0 ? "above" : "below", way: way(i < 0 ? null : s.vwap[i]) },
      { text: swing ?? "–", way: swing === "HH" || swing === "HL" ? 1 : swing === "LH" || swing === "LL" ? -1 : 0 },
    ] }
  })
}

const TREND_GROUPS = [["Macro", ["4h", "1h", "45m", "30m"]], ["Meso", ["35m", "25m", "20m", "15m"]], ["Micro", ["10m", "5m", "3m", "1m"]]] as const

/** The rows by group; a timeframe supports a side when its RSI 13, StochRSI and MFI all do (sir's rule). */
export function trendGroups(trend: Record<string, TrendSeries>, until: string) {
  const rows = trendRows(trend, until)
  return TREND_GROUPS.flatMap(([name, tfs]) => {
    const own = rows.filter((r) => (tfs as readonly string[]).includes(r.tf))
    const side = (w: 1 | -1) => own.filter((r) => r.cells.slice(1, 4).every((c) => c.way === w)).length
    return own.length ? [{ name, rows: own, buy: side(1), sell: side(-1) }] : []
  })
}
