/** Smart Money Concepts (2026-12-22), our own: the turning points are sir's swing count, the 10 Leg for the
 *  swing structure and the 3 Leg for the internal one. Everything else is read off the candles. */

export interface SmcBar { t: string; o: number; h: number; l: number; c: number }
export interface SmcPoint { t: string; price: number; type: "H" | "L" }

/** A close beyond the last high (or low): BOS along the trend, CHoCH against it. The first break only sets the trend. */
export interface StructureBreak { kind: "BOS" | "CHoCH"; up: boolean; price: number; from: number; at: number }

export function structureBreaks(bars: readonly SmcBar[], points: readonly SmcPoint[]): StructureBreak[] {
  const at = new Map(bars.map((b, i) => [b.t, i]))
  const byBar = new Map<number, SmcPoint[]>()
  for (const p of points) { const i = at.get(p.t); if (i != null) byBar.set(i, [...(byBar.get(i) ?? []), p]) }
  type Last = { i: number; price: number } | null
  let high = null as Last, low = null as Last, trend = 0
  const out: StructureBreak[] = []
  for (const [i, b] of bars.entries()) {
    // Against the points before this candle; its own point counts from the next one on.
    if (high && b.c > high.price) { out.push({ kind: trend < 0 ? "CHoCH" : "BOS", up: true, price: high.price, from: high.i, at: i }); trend = 1; high = null }
    if (low && b.c < low.price) { out.push({ kind: trend > 0 ? "CHoCH" : "BOS", up: false, price: low.price, from: low.i, at: i }); trend = -1; low = null }
    for (const p of byBar.get(i) ?? []) { if (p.type === "H") high = { i, price: p.price }; else low = { i, price: p.price } }
  }
  return out
}

/** The candle the breaking move started from: the lowest one before a break up, the highest before a break down.
 *  Gone (to != null) once price trades through its far side. */
export interface OrderBlock { up: boolean; top: number; bottom: number; from: number; to: number | null }

export function orderBlocks(bars: readonly SmcBar[], breaks: readonly StructureBreak[]): OrderBlock[] {
  return breaks.map((k) => {
    let i = Math.min(k.from + 1, k.at - 1)                          // after the broken point's own candle
    for (let j = i; j < k.at; j++) if (k.up ? bars[j].l < bars[i].l : bars[j].h > bars[i].h) i = j
    const top = bars[i].h, bottom = bars[i].l
    const gone = bars.findIndex((b, j) => j > k.at && (k.up ? b.l < bottom : b.h > top))
    return { up: k.up, top, bottom, from: i, to: gone < 0 ? null : gone }
  })
}

/** Three candles whose first and third do not meet. `auto` keeps the ones whose middle candle's body, in %, is over
 *  twice the average body so far. to: the candle that closed the gap completely. */
export interface FairValueGap { up: boolean; top: number; bottom: number; from: number; to: number | null }

export function fairValueGaps(bars: readonly SmcBar[], auto = true): FairValueGap[] {
  const out: FairValueGap[] = []
  let sum = 0
  bars.forEach((b, i) => {
    if (i > 1) {
      const a = bars[i - 2], m = bars[i - 1], body = Math.abs(m.c - m.o) / m.o
      sum += body
      const up = b.l > a.h && m.c > a.h, down = b.h < a.l && m.c < a.l
      if ((up || down) && (!auto || body > (2 * sum) / (i - 1))) {
        const [bottom, top] = up ? [a.h, b.l] : [b.h, a.l]
        const gone = bars.findIndex((x, j) => j > i && (up ? x.l <= bottom : x.h >= top))
        out.push({ up, top, bottom, from: i - 1, to: gone < 0 ? null : gone })
      }
    }
  })
  return out
}

/** Two highs (or lows) in a row at the same price: within `tolerance` x ATR(14) of each other. */
export interface EqualLevel { high: boolean; a: SmcPoint; b: SmcPoint }

export function equalLevels(points: readonly SmcPoint[], atrAt: (t: string) => number | null | undefined, tolerance = 0.1): EqualLevel[] {
  const out: EqualLevel[] = []
  for (const type of ["H", "L"] as const) {
    const ps = points.filter((p) => p.type === type)
    for (let i = 1; i < ps.length; i++) {
      const atr = atrAt(ps[i].t)
      if (atr != null && Math.abs(ps[i].price - ps[i - 1].price) <= tolerance * atr) out.push({ high: type === "H", a: ps[i - 1], b: ps[i] })
    }
  }
  return out.sort((x, y) => (x.b.t < y.b.t ? -1 : 1))
}

/** The range of the last 10 Leg high and low, carried on by any candle beyond it: its top 5 %, middle 5 % and bottom 5 %. */
export interface Zones { from: string; premium: [number, number]; equilibrium: [number, number]; discount: [number, number] }

export function premiumDiscount(bars: readonly SmcBar[], points: readonly SmcPoint[]): Zones | null {
  const h = [...points].reverse().find((p) => p.type === "H"), l = [...points].reverse().find((p) => p.type === "L")
  if (!h || !l) return null
  const from = h.t < l.t ? h.t : l.t, since = bars.filter((b) => b.t >= from)
  const top = Math.max(h.price, ...since.map((b) => b.h)), bottom = Math.min(l.price, ...since.map((b) => b.l)), r = top - bottom
  return { from, premium: [top - 0.05 * r, top], equilibrium: [bottom + 0.475 * r, bottom + 0.525 * r], discount: [bottom, bottom + 0.05 * r] }
}
