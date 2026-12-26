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

/** The last opposite candle before the big move: the last down candle at or before the lowest one ahead of a break up
 *  (up candle, highest, break down). The candle before it must be smaller (High - Low) or it is not an order block.
 *  Gone (to != null) once price trades through its far side. */
export interface OrderBlock { up: boolean; top: number; bottom: number; from: number; to: number | null }

export function orderBlocks(bars: readonly SmcBar[], breaks: readonly StructureBreak[]): OrderBlock[] {
  const out: OrderBlock[] = []
  for (const k of breaks) {
    let i = Math.min(k.from + 1, k.at - 1)                          // after the broken point's own candle
    for (let j = i; j < k.at; j++) if (k.up ? bars[j].l < bars[i].l : bars[j].h > bars[i].h) i = j
    const opposite = (b: SmcBar) => (k.up ? b.c < b.o : b.c > b.o)
    let ob = i
    while (ob > k.from && !opposite(bars[ob])) ob--
    if (!opposite(bars[ob])) ob = i
    const prev = bars[ob - 1], range = (b: SmcBar) => b.h - b.l
    if (prev && range(prev) >= range(bars[ob])) continue
    const top = bars[ob].h, bottom = bars[ob].l
    const gone = bars.findIndex((b, j) => j > k.at && (k.up ? b.l < bottom : b.h > top))
    out.push({ up: k.up, top, bottom, from: ob, to: gone < 0 ? null : gone })
  }
  return out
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

/** Resting orders beyond each 10 Leg point and each equal high / low: buy-side (BSL) above, sell-side (SSL) below.
 *  to: the candle that traded through it (took the liquidity); sweep: that candle closed back on this side (a wick). */
export interface Liquidity { buy: boolean; price: number; from: number; to: number | null; sweep: boolean }

export function liquidity(bars: readonly SmcBar[], points: readonly SmcPoint[], equal: readonly EqualLevel[] = []): Liquidity[] {
  const at = new Map(bars.map((b, i) => [b.t, i]))
  const src = [...points.map((p) => ({ buy: p.type === "H", price: p.price, t: p.t })),
               ...equal.map((e) => ({ buy: e.high, price: e.high ? Math.max(e.a.price, e.b.price) : Math.min(e.a.price, e.b.price), t: e.b.t }))]
  const out: Liquidity[] = []
  for (const q of src) {
    const from = at.get(q.t)
    if (from == null || out.some((x) => x.from === from && x.price === q.price)) continue
    const taken = bars.findIndex((b, j) => j > from && (q.buy ? b.h > q.price : b.l < q.price))
    out.push({ buy: q.buy, price: q.price, from, to: taken < 0 ? null : taken,
               sweep: taken >= 0 && (q.buy ? bars[taken].c < q.price : bars[taken].c > q.price) })
  }
  return out.sort((a, b) => a.from - b.from)
}

/** A gap that a candle CLOSED through flips: an up gap becomes a down (resistance) zone, and the other way.
 *  from: that candle. to: the first close back through its other side. */
export function inverseGaps(bars: readonly SmcBar[], gaps: readonly FairValueGap[]): FairValueGap[] {
  const out: FairValueGap[] = []
  for (const g of gaps) {
    const from = bars.findIndex((b, j) => j > g.from + 1 && (g.up ? b.c < g.bottom : b.c > g.top))
    if (from < 0) continue
    const end = bars.findIndex((b, j) => j > from && (g.up ? b.c > g.top : b.c < g.bottom))
    out.push({ up: !g.up, top: g.top, bottom: g.bottom, from, to: end < 0 ? null : end })
  }
  return out.sort((a, b) => a.from - b.from)
}

/** CISD: the open of the run of down candles into a swing low (up candles into a high), and the first close back
 *  beyond it, before price goes past the point itself. */
export interface Cisd { up: boolean; price: number; from: number; at: number }

export function changeInState(bars: readonly SmcBar[], points: readonly SmcPoint[]): Cisd[] {
  const idx = new Map(bars.map((b, i) => [b.t, i]))
  const out: Cisd[] = []
  for (const p of points) {
    const i = idx.get(p.t)
    if (i == null) continue
    const up = p.type === "L", against = (b: SmcBar) => (up ? b.c < b.o : b.c > b.o)
    let k = against(bars[i]) ? i : i - 1, s = -1
    while (k >= 0 && against(bars[k])) s = k--
    if (s < 0) continue
    const level = bars[s].o
    for (let j = i + 1; j < bars.length; j++) {
      if (up ? bars[j].l < p.price : bars[j].h > p.price) break
      if (up ? bars[j].c > level : bars[j].c < level) { out.push({ up, price: level, from: s, at: j }); break }
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/** The kill zones in Eastern time, minutes after midnight: Asia 8 PM - midnight, London 2 - 5 AM, New York 8:30 - 11 AM. */
export const SESSION_WINDOWS = [{ name: "Asia", from: 20 * 60, to: 24 * 60 }, { name: "London", from: 2 * 60, to: 5 * 60 }, { name: "New York", from: 8 * 60 + 30, to: 11 * 60 }] as const
export interface SessionBox { name: (typeof SESSION_WINDOWS)[number]["name"]; from: number; to: number; high: number; low: number }

/** One box per session per day over the candles that START inside it. `offset`: minutes the chart's clock is ahead of
 *  Eastern (Central = -60), so the windows stay on New York time whichever zone the chart shows. */
export function sessionBoxes(bars: readonly SmcBar[], offset = 0): SessionBox[] {
  const out: SessionBox[] = []
  let cur: SessionBox | null = null
  bars.forEach((b, i) => {
    const m = (((+b.t.slice(11, 13) * 60 + +b.t.slice(14, 16) - offset) % 1440) + 1440) % 1440
    const w = SESSION_WINDOWS.find((x) => m >= x.from && m < x.to)
    if (cur && (!w || w.name !== cur.name || i !== cur.to + 1)) { out.push(cur); cur = null }
    if (!w) return
    if (cur) { cur.to = i; cur.high = Math.max(cur.high, b.h); cur.low = Math.min(cur.low, b.l) }
    else cur = { name: w.name, from: i, to: i, high: b.h, low: b.l }
  })
  if (cur) out.push(cur)
  return out
}

/** Power of 3 (AMD): Accumulation = the Asia range; Manipulation = the first side of it taken, at that move's extreme;
 *  Distribution = the first close through the OTHER side, before the next Asia session. */
export interface PowerOfThree { asia: SessionBox; manipulation?: { at: number; up: boolean; price: number }; distribution?: { at: number } }

export function powerOfThree(bars: readonly SmcBar[], offset = 0): PowerOfThree[] {
  const asias = sessionBoxes(bars, offset).filter((s) => s.name === "Asia")
  return asias.map((a, n) => {
    const end = n + 1 < asias.length ? asias[n + 1].from : bars.length
    const first = bars.findIndex((b, j) => j > a.to && j < end && (b.h > a.high || b.l < a.low))
    if (first < 0) return { asia: a }
    const up = bars[first].h > a.high
    let ext = first
    for (let j = first; j < end; j++) {
      if (up ? bars[j].c < a.low : bars[j].c > a.high) return { asia: a, manipulation: { at: ext, up, price: up ? bars[ext].h : bars[ext].l }, distribution: { at: j } }
      if (up ? bars[j].h > bars[ext].h : bars[j].l < bars[ext].l) ext = j
    }
    return { asia: a, manipulation: { at: ext, up, price: up ? bars[ext].h : bars[ext].l } }
  })
}

/** POI: the open order block or gap nearest price on each side -- below price in the discount half for a buy,
 *  above it in the premium half for a sell (halves of the 10 Leg range, split at its equilibrium). */
export interface PointOfInterest { up: boolean; top: number; bottom: number; from: number; kind: "OB" | "FVG" }

export function pointsOfInterest(blocks: readonly OrderBlock[], gaps: readonly FairValueGap[], zones: Zones | null, close: number): PointOfInterest[] {
  if (!zones) return []
  const mid = (zones.equilibrium[0] + zones.equilibrium[1]) / 2
  const all = [...blocks.map((o) => ({ ...o, kind: "OB" as const })), ...gaps.map((g) => ({ ...g, kind: "FVG" as const }))].filter((z) => z.to == null)
  const buy = all.filter((z) => z.up && z.top <= mid && z.top < close).sort((a, b) => b.top - a.top)[0]
  const sell = all.filter((z) => !z.up && z.bottom >= mid && z.bottom > close).sort((a, b) => a.bottom - b.bottom)[0]
  return [buy, sell].filter((z) => z != null).map(({ up, top, bottom, from, kind }) => ({ up, top, bottom, from, kind }))
}
