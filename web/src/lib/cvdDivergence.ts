/**
 * CVD divergence, as sir defined it (email, 2026-11-26).
 *
 * Between two consecutive swing lows (or two swing highs), compare the price
 * change with the CVD change over the same two candles. Opposite signs are a
 * divergence:
 *
 *   lows   price higher low,  CVD lower low   -> Hidden Bullish   (absorption)
 *          price lower low,   CVD higher low  -> Regular Bullish  (selling exhaustion)
 *   highs  price lower high,  CVD higher high -> Hidden Bearish   (absorption)
 *          price higher high, CVD lower high  -> Regular Bearish  (buying exhaustion)
 *
 * Strength = |ΔCVD| / VolumeAvg(20) at the second point. Below 1.5 is noise and is
 * skipped; above 3.0 is strong. CVD restarts every session, so two points in
 * different sessions are never compared.
 */
import type { OHLCVRecord, ZigZagPoint } from "./types"
import { buyerSellerSplit, volumeAverageWithContext } from "./volumeAverage"

export type DivergenceKind = "Hidden Bullish" | "Regular Bullish" | "Hidden Bearish" | "Regular Bearish"
/** What a divergence needs of a swing point. */
export type SwingPt = Pick<ZigZagPoint, "t" | "price" | "type">

export interface CvdDivergence<P extends SwingPt = ZigZagPoint> {
  kind: DivergenceKind
  from: P
  to: P
  cvdFrom: number
  cvdTo: number
  dPrice: number
  dCvd: number
  strength: number
  strong: boolean
}

export const WEAK_BELOW = 1.5
export const STRONG_ABOVE = 3.0

/**
 * The CVD session a bar belongs to (Eastern): 6 PM - midnight, midnight - 8 AM,
 * 8 AM to the next 6 PM -- src/analysis/indicators.py calc_cvd. `zoneOffset` is
 * the chart's "Times in" shift (minutes added to Eastern), undone first.
 */
export function cvdSession(t: string, zoneOffset = 0): string {
  const ms = Date.parse(`${t.slice(0, 19)}Z`) - zoneOffset * 60_000
  const d = new Date(ms)
  const h = d.getUTCHours()
  return `${d.toISOString().slice(0, 10)} ${h >= 18 ? 18 : h < 8 ? 0 : 8}`
}

function classify(type: "H" | "L", dPrice: number, dCvd: number): DivergenceKind | null {
  if (dPrice === 0 || dCvd === 0 || Math.sign(dPrice) === Math.sign(dCvd)) return null
  if (type === "L") return dPrice > 0 ? "Hidden Bullish" : "Regular Bullish"
  return dPrice < 0 ? "Hidden Bearish" : "Regular Bearish"
}

export function cvdDivergences<P extends SwingPt>(
  points: readonly P[], times: readonly string[],
  cvd: readonly (number | null)[], volAvg: readonly (number | null)[], zoneOffset = 0,
  opts: { weakBelow?: number; strongAbove?: number } = {},
): CvdDivergence<P>[] {
  const weakBelow = opts.weakBelow ?? WEAK_BELOW, strongAbove = opts.strongAbove ?? STRONG_ABOVE
  const at = new Map(times.map((t, i) => [t, i]))
  const out: CvdDivergence<P>[] = []
  for (const type of ["L", "H"] as const) {
    const pts = points.filter((p) => p.type === type && at.has(p.t))
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k]
      if (cvdSession(a.t, zoneOffset) !== cvdSession(b.t, zoneOffset)) continue
      const ia = at.get(a.t)!, ib = at.get(b.t)!
      const ca = cvd[ia], cb = cvd[ib], avg = volAvg[ib]
      if (ca == null || cb == null || avg == null || !(avg > 0)) continue
      const dPrice = b.price - a.price, dCvd = cb - ca
      const kind = classify(type, dPrice, dCvd)
      if (!kind) continue
      const strength = Math.abs(dCvd) / avg
      if (strength < weakBelow) continue
      out.push({ kind, from: a, to: b, cvdFrom: ca, cvdTo: cb, dPrice, dCvd, strength, strong: strength > strongAbove })
    }
  }
  return out.sort((x, y) => x.to.t.localeCompare(y.to.t))
}

/** Delta per bar (buyers - sellers, sir's split) and CVD, restarting each session --
 *  the same numbers as src/analysis/indicators.py calc_volume_delta / calc_cvd. */
export function deltaAndCvd(bars: ReadonlyArray<Pick<OHLCVRecord, "t" | "h" | "l" | "c" | "v" | "delta">>, zoneOffset = 0) {
  const delta: (number | null)[] = [], pct: (number | null)[] = [], cvd: (number | null)[] = []
  let run = 0, session = ""
  for (const b of bars) {
    const s = buyerSellerSplit(b)
    // The server's Delta, added up from the 1-minute candles, when it sent one (2026-12-01).
    const d = typeof b.delta === "number" ? b.delta : s ? s.buyers - s.sellers : 0
    const key = cvdSession(b.t, zoneOffset)
    if (key !== session) { session = key; run = 0 }
    run += d
    delta.push(s ? d : null)
    pct.push(s && b.v ? (d / b.v) * 100 : s ? 0 : null)
    cvd.push(run)
  }
  return { delta, pct, cvd }
}

/** One Market Grid row: the newest bar's Delta, Delta % and CVD, and the newest
 *  divergence between the timeframe's recent 10 Leg points. */
export function orderFlowNow<P extends SwingPt>(
  bars: ReadonlyArray<OHLCVRecord>, points: readonly P[],
  volContext?: { t: string[]; v: (number | null)[] }, volLength = 20,
  opts: { weakBelow?: number; strongAbove?: number; regular?: boolean; hidden?: boolean } = {},
) {
  if (!bars.length) return null
  const { delta, pct, cvd } = deltaAndCvd(bars)
  const n = bars.length - 1
  const divs = points.length > 1
    ? cvdDivergences(points, bars.map((b) => b.t), cvd, volumeAverageWithContext(bars, volContext, volLength), 0, opts)
        .filter((d) => (d.kind.startsWith("Regular") ? opts.regular ?? true : opts.hidden ?? true))
    : []
  return { delta: delta[n], pct: pct[n], cvd: cvd[n], divergence: divs.at(-1) ?? null }
}

/** Which Volume Delta bars get words (2026-12-02): signal bars (past the filter) inside
 *  [start, end], biggest first, skipping any within `minGapMs` of one already taken on its side, at
 *  most `max`. So the strongest bars are named on any timeframe and zoom, never piled up. */
export function pickDeltaLabels(tMs: readonly number[], delta: ReadonlyArray<number | null>, pct: ReadonlyArray<number | null>,
                                filter: number, start: number, end: number, minGapMs: number, max = 14): Set<number> {
  const cand = tMs.flatMap((x, i) => (x >= start && x <= end && Math.abs(pct[i] ?? 0) > filter && delta[i] != null ? [i] : []))
    .sort((a, b) => Math.abs(delta[b]!) - Math.abs(delta[a]!))
  const taken: number[] = []
  for (const i of cand) {
    if (taken.length >= max) break
    // Buying words sit over their bars and selling words under theirs, so only the same side can collide.
    if (taken.every((j) => Math.sign(delta[j]!) !== Math.sign(delta[i]!) || Math.abs(tMs[j] - tMs[i]) >= minGapMs)) taken.push(i)
  }
  return new Set(taken)
}

/** The words on a Volume Delta bar (2026-12-02): only past the ±filter, where the bar is
 *  a signal, as the share of the candle's contracts on the winning side -- "Buyers<br>86%"
 *  (Delta % +72 means buyers 86%, sellers 14%: sir's Buy / Sell share). Plain words, not
 *  "+1.2K / 72%", which the user could not read. Bars under the filter carry nothing. */
export function deltaBarText(delta: number | null, pct: number | null, filter: number): string {
  if (delta == null || pct == null || Math.abs(pct) <= filter) return ""
  const share = Math.round((100 + Math.abs(pct)) / 2)
  return `${pct > 0 ? "Buyers" : "Sellers"}<br>${share}%`
}

/** A divergence in plain words: what price did, what order flow did, what it may mean. */
export function divergenceWords(kind: DivergenceKind): string {
  switch (kind) {
    case "Regular Bearish": return "Higher high on weaker buying: rise may end"
    case "Hidden Bearish": return "Lower high though buying grew: fall may continue"
    case "Regular Bullish": return "Lower low on weaker selling: fall may end"
    case "Hidden Bullish": return "Higher low though selling grew: rise may continue"
  }
}

/** The next timeframe up, in minutes, whose trend a divergence is read against (2026-12-02). */
const NEXT_UP: Record<number, number> = { 1: 5, 2: 10, 3: 15, 5: 15, 10: 60, 15: 60, 20: 60, 30: 240, 60: 240, 120: 1440, 240: 1440, 1440: 10080 }

export function higherTimeframeMinutes(stepMinutes: number): number | null {
  return NEXT_UP[Math.round(stepMinutes)] ?? null
}

/** The higher timeframe's trend at each of `times` (2026-12-02, the brief's "higher-timeframe
 *  context"): the chart's own candles grouped into `htfMinutes` candles, and the last
 *  COMPLETED one's close against its 20-candle EMA -- above "up", below "down", null
 *  while fewer than 20 exist. Never the candle still forming, so nothing looks ahead.
 *  shortcut: groups by clock time, not the exchange session, so Daily groups start at
 *  midnight; upgrade to src/data/resample.py's session anchor if Daily context matters. */
export function higherTrend(bars: ReadonlyArray<Pick<OHLCVRecord, "t" | "c">>, htfMinutes: number, times: readonly string[]): ("up" | "down" | null)[] {
  const size = htfMinutes * 60_000
  const keys: number[] = [], closes: number[] = []
  for (const b of bars) {
    const k = Math.floor(new Date(b.t).getTime() / size)
    if (keys.at(-1) === k) closes[closes.length - 1] = b.c
    else { keys.push(k); closes.push(b.c) }
  }
  const ema: number[] = []
  closes.forEach((c, i) => ema.push(i === 0 ? c : ema[i - 1] + (2 / 21) * (c - ema[i - 1])))
  return times.map((x) => {
    const k = Math.floor(new Date(x).getTime() / size)
    let j = keys.length - 1
    while (j >= 0 && keys[j] >= k) j--                       // last completed group before x's own
    if (j < 19) return null
    return closes[j] > ema[j] ? "up" : closes[j] < ema[j] ? "down" : null
  })
}

/** "5m trend down, agrees" -- a bearish divergence agrees with a falling higher timeframe. */
export function trendWords(kind: DivergenceKind, trend: "up" | "down" | null, htfMinutes: number): string {
  if (!trend) return ""
  const name = htfMinutes >= 10080 ? "Weekly" : htfMinutes >= 1440 ? "Daily" : htfMinutes >= 60 ? `${htfMinutes / 60}h` : `${htfMinutes}m`
  const agrees = (kind.endsWith("Bearish") && trend === "down") || (kind.endsWith("Bullish") && trend === "up")
  return `${name} trend ${trend}, ${agrees ? "agrees" : "against it"}`
}
