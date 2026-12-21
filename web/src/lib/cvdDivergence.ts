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
import { cursorTimeLabel, type ReadoutLine } from "./chartReadout"
import { barStepMs } from "./chartWindow"
import { swingName } from "./swingHeaders"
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
 * the chart's "Times in" shift (minutes added to Eastern), undone first. `stepMinutes` is
 * the candle's length: 25m's "17:40" holds the 6 PM open, so it starts the evening count.
 */
export function cvdSession(t: string, zoneOffset = 0, stepMinutes = 1): string {
  const ms = Date.parse(`${t.slice(0, 19)}Z`) - zoneOffset * 60_000
  const d = new Date(ms)
  const h = d.getUTCHours()
  const evening = h >= 18 || (h >= 8 && stepMinutes < 1440 && h * 60 + d.getUTCMinutes() + stepMinutes > 18 * 60)
  return `${d.toISOString().slice(0, 10)} ${evening ? 18 : h < 8 ? 0 : 8}`
}

/** Every candle's CVD session. A 24-hour chart's first candle can be labelled before the
 *  midnight its trades start at (23:40 on 35m): it opens that day's count. */
export function cvdSessions(times: readonly string[], zoneOffset = 0): string[] {
  const step = barStepMs(times) / 60_000 || 1
  const out = times.map((t) => cvdSession(t, zoneOffset, step))
  if (times.length && step < 1440) {
    const at = (m: number) => new Date(Date.parse(`${times[0].slice(0, 19)}Z`) + (m - zoneOffset) * 60_000).toISOString().slice(0, 10)
    if (at(step - 1) > at(0)) out[0] = `${at(step - 1)} 0`
  }
  return out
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
  const at = new Map(times.map((t, i) => [t, i])), sessions = cvdSessions(times, zoneOffset)
  const out: CvdDivergence<P>[] = []
  for (const type of ["L", "H"] as const) {
    const pts = points.filter((p) => p.type === type && at.has(p.t))
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k]
      const ia = at.get(a.t)!, ib = at.get(b.t)!
      if (sessions[ia] !== sessions[ib]) continue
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
  const sessions = cvdSessions(bars.map((b) => b.t), zoneOffset)
  let run = 0, session = ""
  for (const [i, b] of bars.entries()) {
    const s = buyerSellerSplit(b)
    // The server's Delta, added up from the 1-minute candles, when it sent one (2026-12-01).
    const d = typeof b.delta === "number" ? b.delta : s ? s.buyers - s.sellers : 0
    const key = sessions[i]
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
 *  a signal, as the share of the candle's contracts on the winning side -- "Buyers 86%", on one line: two were cut off when several rows are open
 *  (Delta % +72 means buyers 86%, sellers 14%: sir's Buy / Sell share). Plain words, not
 *  "+1.2K / 72%", which the user could not read. Bars under the filter carry nothing. */
export function deltaBarText(delta: number | null, pct: number | null, filter: number): string {
  if (delta == null || pct == null || Math.abs(pct) <= filter) return ""
  const share = Math.round((100 + Math.abs(pct)) / 2)
  return `${pct > 0 ? "Buyers" : "Sellers"} ${share}%`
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

/** "+45.1K", "−18.4K", "+640": a CVD figure short enough for a label. */
export function compactSigned(v: number): string {
  const a = Math.abs(Math.round(v))
  const n = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${(a / 1000).toFixed(1)}K` : `${a}`
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${n.replace(".0", "")}`
}

export interface CvdMark { i: number; kind: "peak" | "low" | "buyers" | "sellers"; text: string }

/** What the CVD row says in words (2026-12-02: "nothing is there, blank"): within
 *  [start, end], the highest and lowest CVD ("Peak +45.1K" / "Low −18.4K", only when
 *  above / below zero), and each place CVD crosses zero and stays across for `hold` bars
 *  -- "Buyers took over" / "Sellers took over" -- none within `minGapMs` of another. */
export function cvdMarks(tMs: readonly number[], cvd: ReadonlyArray<number | null>, start: number, end: number,
                         minGapMs: number, hold = 5, view: [number, number] = [start, end]): CvdMark[] {
  const idx = tMs.flatMap((x, i) => (x >= start && x <= end && cvd[i] != null ? [i] : []))
  if (!idx.length) return []
  const out: CvdMark[] = []
  // Peak / Low over everything on screen (`view`), named only when that bar is inside [start, end]:
  // a bar in the edge margin made the runner-up read as "Peak" (2026-12-03, 1h).
  const all = tMs.flatMap((x, i) => (x >= view[0] && x <= view[1] && cvd[i] != null ? [i] : []))
  const hi = all.reduce((a, b) => (cvd[b]! > cvd[a]! ? b : a))
  const lo = all.reduce((a, b) => (cvd[b]! < cvd[a]! ? b : a))
  const inside = (i: number) => tMs[i] >= start && tMs[i] <= end
  if (cvd[hi]! > 0 && inside(hi)) out.push({ i: hi, kind: "peak", text: `Peak ${compactSigned(cvd[hi]!)}` })
  if (cvd[lo]! < 0 && inside(lo)) out.push({ i: lo, kind: "low", text: `Low ${compactSigned(cvd[lo]!)}` })
  const taken: number[] = []
  for (let k = 1; k < idx.length; k++) {
    const a = cvd[idx[k - 1]]!, b = cvd[idx[k]]!
    if (Math.sign(a) === Math.sign(b) || b === 0) continue
    const stays = idx.slice(k, k + hold)
    if (stays.length < hold || stays.some((j) => Math.sign(cvd[j]!) !== Math.sign(b))) continue
    if (taken.some((j) => Math.abs(tMs[j] - tMs[idx[k]]) < minGapMs)) continue
    taken.push(idx[k])
    out.push({ i: idx[k], kind: b > 0 ? "buyers" : "sellers", text: b > 0 ? "Buyers took over" : "Sellers took over" })
  }
  return out
}

/** The bars on screen in one line (2026-12-02, the Delta row's summary): buyers' and
 *  sellers' share of all their contracts and the net Delta -- buyers = (volume + delta) / 2. */
export function deltaSummary(idx: readonly number[], delta: ReadonlyArray<number | null>, volume: ReadonlyArray<number | null>): string {
  let buy = 0, vol = 0, net = 0
  for (const i of idx) {
    const d = delta[i], v = volume[i]
    if (d == null || v == null || !(v > 0)) continue
    buy += (v + d) / 2; vol += v; net += d
  }
  if (!(vol > 0)) return ""
  const b = Math.round((buy / vol) * 100)
  return `On screen: Buyers ${b}% · Sellers ${100 - b}% · Net ${compactSigned(net)}`
}

/** Where CVD starts again inside [start, end] (2026-12-02): the first bar of each session,
 *  named by its Eastern start -- "6 PM", "12 AM", "8 AM". */
export function cvdSessionStarts(t: readonly string[], tMs: readonly number[], start: number, end: number, zoneOffset = 0): { i: number; name: string }[] {
  const out: { i: number; name: string }[] = [], sessions = cvdSessions(t, zoneOffset)
  for (let i = 1; i < t.length; i++) {
    if (tMs[i] < start || tMs[i] > end) continue
    const k = sessions[i]
    if (k === sessions[i - 1]) continue
    const h = Number(k.slice(11))
    out.push({ i, name: h === 18 ? "6 PM" : h === 0 ? "12 AM" : "8 AM" })
  }
  return out
}

/** The CVD row's summary: where CVD stands now, since its session began. */
export function cvdSummary(t: readonly string[], cvd: ReadonlyArray<number | null>, zoneOffset = 0): string {
  const n = cvd.length - 1
  const v = cvd[n]
  if (n < 0 || v == null) return ""
  const h = Number(cvdSessions(t, zoneOffset)[n].slice(11))
  const since = h === 18 ? "6 PM" : h === 0 ? "12 AM" : "8 AM"
  return `Since ${since}: ${compactSigned(v)} · ${v > 0 ? "buyers in control" : v < 0 ? "sellers in control" : "even"}`
}

/** The divergence for the Data panel's box at bar time `t`: the one whose span holds the bar
 *  (the latest-ending, if several), else the last one finished before it. */
export function divergenceAt<D extends { from: { t: string }; to: { t: string } }>(divs: readonly D[], t: string): { d: D; inside: boolean } | null {
  let inside: D | null = null, before: D | null = null
  for (const d of divs) {
    if (d.from.t <= t && t <= d.to.t) inside = d
    else if (d.to.t < t) before = d
  }
  return inside ? { d: inside, inside: true } : before ? { d: before, inside: false } : null
}

/** The CVD Divergence box (2026-12-02): which swing points, from when to when, what price and
 *  CVD did between them, how strong, and the higher timeframe -- plain words, no shorthand. */
export function divergenceLines(d: CvdDivergence<SwingPt & { label?: string; swing?: number; level?: string }>, level: string,
                                extra: { bars: number; context: string }): ReadoutLine[] {
  const high = d.to.type === "H", side = high ? "high" : "low"
  const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // The small counts restart every swing, so the swing is named too ("ii" then "i" is not a typo).
  const point = (p: typeof d.from) => `${p.swing ? `Swing ${swingName(p.swing)} · ` : ""}${p.level ?? level} ${p.label ?? ""} (${side})`
  const lines: ReadoutLine[] = [
    { label: "From point", value: point(d.from) },
    { label: "From time", value: cursorTimeLabel(d.from.t) },
    { label: "To point", value: point(d.to) },
    { label: "To time", value: cursorTimeLabel(d.to.t) },
    { label: "Price", value: `${fmt(d.from.price)} → ${fmt(d.to.price)} · ${d.dPrice > 0 ? "higher" : "lower"} ${side}` },
    { label: "CVD", value: `${compactSigned(d.cvdFrom)} → ${compactSigned(d.cvdTo)} · ${d.dCvd > 0 ? "higher" : "lower"} ${side}` },
    { label: "Strength", value: `${d.strength.toFixed(1)}${d.strong ? " · strong" : ""}` },
    { label: "Length", value: `${extra.bars} candles` },
  ]
  if (extra.context) lines.push({ label: "Higher timeframe", value: extra.context })
  return lines
}

type LevelPoints = { zigzag_10: ZigZagPoint[]; zigzag_3: ZigZagPoint[]; zigzag_1?: ZigZagPoint[] }
export type DivLevel = "10" | "3" | "1"

/** 1 Leg for divergences: every turn of the 10, 3 and 1 Leg counts in time order, one per
 *  candle (the bigger count wins), each named by its own count. The 1 Leg points alone sit
 *  only between the bigger ones, so they rarely pair up. */
export function everyTurn(zz: LevelPoints): (ZigZagPoint & { level: string })[] {
  return [...zz.zigzag_10.map((p) => ({ ...p, level: "10 Leg" })), ...zz.zigzag_3.map((p) => ({ ...p, level: "3 Leg" })),
          ...(zz.zigzag_1 ?? []).map((p) => ({ ...p, level: "1 Leg" }))]
    .sort((x, y) => x.t.localeCompare(y.t)).filter((p, i, all) => i === 0 || p.t !== all[i - 1].t)
}

export function levelPoints(zz: LevelPoints, level: DivLevel): ZigZagPoint[] {
  return level === "1" ? everyTurn(zz) : level === "3" ? zz.zigzag_3 : zz.zigzag_10
}

/** How many divergences one timeframe has on each count, and the newest (2026-12-02: "in which
 *  timeframe is CVD divergence showing ... for 10 Leg, 3 Leg and 1 Leg"). */
export function divergencesByLevel(bars: ReadonlyArray<Pick<OHLCVRecord, "t" | "v">>, cvd: readonly (number | null)[], zz: LevelPoints,
                                   opts: { weakBelow: number; strongAbove: number; regular: boolean; hidden: boolean }, volLength = 20) {
  const times = bars.map((b) => b.t)
  const volAvg = volumeAverageWithContext(bars, undefined, volLength)
  const one = (level: DivLevel) => {
    const divs = cvdDivergences(levelPoints(zz, level), times, cvd, volAvg, 0, opts)
      .filter((d) => (d.kind.startsWith("Regular") ? opts.regular : opts.hidden))
    return { count: divs.length, newest: divs.at(-1) ?? null, all: divs }
  }
  const ten = one("10"), three = one("3"), fine = one("1")
  // 1 Leg uses every turn, so it finds the 10 / 3 Leg divergences again: listed once, under the bigger count.
  const seen = new Set([...ten.all, ...three.all].map((d) => `${d.from.t}|${d.to.t}`))
  const own = fine.all.filter((d) => !seen.has(`${d.from.t}|${d.to.t}`))
  return { "10": ten, "3": three, "1": { count: own.length, newest: own.at(-1) ?? null, all: own } }
}

/** The other timeframes with a divergence the same way (bullish / bearish) over the same time
 *  (2026-12-03): a lower-timeframe divergence backed by a higher one is the stronger read. A
 *  divergence's last candle runs `minutes` past its start, so touching counts. */
export function alsoOnTimeframes(span: { fromMs: number; toMs: number; bullish: boolean },
                                 rows: ReadonlyArray<{ tf: string; minutes: number; divs: ReadonlyArray<{ kind: DivergenceKind; fromMs: number; toMs: number }> }>,
                                 own: string): string[] {
  return rows.filter((r) => r.tf !== own && r.divs.some((d) =>
    d.kind.endsWith("Bullish") === span.bullish && d.fromMs <= span.toMs && d.toMs + r.minutes * 60_000 >= span.fromMs))
    .map((r) => r.tf)
}

/** A swing point in words (2026-12-03): its swing, count, label, high / low and price, and for a
 *  3 Leg or 1 Leg point the bigger points it sits between -- "inside 10 Leg 4 – 5". */
type NamedPt = SwingPt & { label?: string; swing?: number; level?: string }
const money = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** "Swing B · 3 Leg ii (high)" */
function pointName(p: NamedPt, level: string): string {
  return `${p.swing ? `Swing ${swingName(p.swing)} · ` : ""}${p.level ?? level} ${p.label ?? ""} (${p.type === "H" ? "high" : "low"})`
}

export function pointPlace(p: NamedPt, level: string, zz: LevelPoints): string {
  const inside = insideOf(p, level, zz)
  const name = `${pointName(p, level)} ${money(p.price)}`
  return inside ? `${name}, inside ${inside}` : name
}

/** The bigger points a 3 Leg / 1 Leg point sits between: "10 Leg 4 – 5". */
function insideOf(p: NamedPt, level: string, zz: LevelPoints): string {
  const own = p.level ?? level
  const bigger = own === "1 Leg" ? everyTurn({ zigzag_10: zz.zigzag_10, zigzag_3: zz.zigzag_3 }) as (ZigZagPoint & { level?: string })[]
    : own === "3 Leg" ? zz.zigzag_10.map((q) => ({ ...q, level: "10 Leg" })) : []
  if (!bigger.length) return ""
  const before = bigger.filter((q) => q.t < p.t).at(-1), after = bigger.find((q) => q.t > p.t)
  const nm = (q: { level?: string; label: string }) => `${q.level} ${q.label}`
  return before && after ? (before.level === after.level ? `${before.level} ${before.label} – ${after.label}` : `${nm(before)} – ${nm(after)}`)
    : before ? `after ${nm(before)}` : after ? `before ${nm(after)}` : ""
}

/** "12/1 2:27 PM → 2:38 PM": the date once when both ends share it. */
function timeSpan(a: string, b: string): string {
  const [da, db] = [a.split(" ")[0], b.split(" ")[0]]
  return da === db && a.includes(" ") ? `${a} → ${b.slice(b.indexOf(" ") + 1)}` : `${a} → ${b}`
}

export interface DivergenceRow {
  tf: string; level: string; type: "Bullish" | "Bearish"; kind: string
  from: string; to: string; inside: string; time: string
  price: string; priceMove: string; cvd: string; cvdMove: string; strength: string; strong: boolean; toT: string
}

/** The Divergences tab (2026-12-03): every divergence on every timeframe as one table row,
 *  timeframes in order, newest first within each. `time` puts a bar time in the chart's zone. */
export function divergenceRows(tfs: ReadonlyArray<{ tf: string; zz: LevelPoints;
                                 by: Record<DivLevel, { count?: number; newest?: unknown; all: ReadonlyArray<CvdDivergence<NamedPt>> }> }>,
                               time: (t: string) => string): DivergenceRow[] {
  return tfs.flatMap(({ tf, by, zz }) => (["10", "3", "1"] as const).flatMap((k) => by[k].all.map((d): DivergenceRow => {
    const level = `${k} Leg`, side = d.to.type === "H" ? "high" : "low"
    // One "inside" for the pair: the bigger points around both ends (they share them unless a bigger point falls between).
    const a = insideOf(d.from, level, zz), b = insideOf(d.to, level, zz)
    return {
      tf, level, type: d.kind.endsWith("Bullish") ? "Bullish" : "Bearish", kind: d.kind.split(" ")[0],
      from: pointName(d.from, level), to: pointName(d.to, level), inside: a === b ? a : [a, b].filter(Boolean).join(" / "),
      time: timeSpan(time(d.from.t), time(d.to.t)),
      price: `${money(d.from.price)} → ${money(d.to.price)}`, priceMove: `${d.dPrice > 0 ? "higher" : "lower"} ${side}`,
      cvd: `${compactSigned(d.cvdFrom)} → ${compactSigned(d.cvdTo)}`, cvdMove: `${d.dCvd > 0 ? "higher" : "lower"} ${side}`,
      strength: `${d.strength.toFixed(1)}${d.strong ? " strong" : ""}`, strong: d.strong, toT: d.to.t,
    }
  })).sort((x, y) => y.toT.localeCompare(x.toT)))
}


/** The Volume Delta box in words (2026-12-03): buyers' and sellers' contracts and share of the
 *  candle, and whether it is a signal candle (past the ±filter). */
export function deltaBoxLines(delta: number | null, pct: number | null, volume: number | null, filter: number): ReadoutLine[] {
  if (delta == null || pct == null || !volume) return []
  const buyers = Math.round((volume + delta) / 2), sellers = Math.round(volume - buyers)
  const share = (n: number) => `${n.toLocaleString("en-US")} (${Math.round((n / volume) * 100)}%)`
  return [
    { label: "Buyers", value: share(buyers) },
    { label: "Sellers", value: share(sellers) },
    { label: "Strength", value: Math.abs(pct) > filter ? `strong ${pct > 0 ? "buying (past +" : "selling (past −"}${filter}%)` : `not strong (under ±${filter}%)` },
  ]
}

const SESSION_NAMES: Record<string, string> = { "18": "6 PM", "0": "12 AM", "8": "8 AM" }

/** The CVD box in words (2026-12-03): when this count began, who is ahead, the last 5 candles'
 *  change, and the session's highest and lowest CVD up to this candle. */
export function cvdBoxLines(times: readonly string[], cvd: readonly (number | null)[], i: number, zoneOffset = 0): ReadoutLine[] {
  const v = cvd[i]
  if (v == null) return []
  const sessions = cvdSessions(times, zoneOffset), key = sessions[i]
  let start = i
  while (start > 0 && sessions[start - 1] === key) start--
  const run = cvd.slice(start, i + 1).filter((x): x is number => x != null)
  const back = cvd[Math.max(start, i - 5)] ?? v
  const change = v - back
  return [
    { label: "Counting since", value: SESSION_NAMES[key.split(" ")[1]] ?? "" },
    { label: "In control", value: v > 0 ? "buyers" : v < 0 ? "sellers" : "even" },
    { label: "Last 5 candles", value: change > 0 ? `rising ${compactSigned(change)}` : change < 0 ? `falling ${compactSigned(change)}` : "flat" },
    { label: "Session high / low", value: `${compactSigned(Math.max(...run))} / ${compactSigned(Math.min(...run))}` },
  ]
}
