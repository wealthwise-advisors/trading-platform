/** Volume Footprint (2026-12-20), after TradingView's (support guide 43000726164): each candle split into
 *  price rows with the buyers and sellers traded at each, from the run's own 1-minute bars -- TradingView's
 *  default intrabar method. Each minute is split by sir's Delta rule (calc_volume_split: where it closed
 *  in its range), so a candle's footprint delta is the Delta study's value for that candle. */

export interface FpMinute { t: string; h: number; l: number; c: number; v: number }
export interface FpRow { price: number; buy: number; sell: number }
export interface FpCandle {
  t: string
  /** Every row from the candle's low to its high, ascending; price is the row's lower edge. */
  rows: FpRow[]
  volume: number; delta: number
  /** Running delta through the session. */
  cvd: number
  poc: number | null
  buyImb: number[]; sellImb: number[]
  stackedBuy: [number, number][]; stackedSell: [number, number][]
  unfinishedHigh: boolean; unfinishedLow: boolean
}
export interface FpSettings { imbalancePct: number; stacked: boolean; stackedLevels: number; minVolume: number; ignoreZeros: boolean }
export const FP_DEFAULTS: FpSettings = { imbalancePct: 300, stacked: false, stackedLevels: 3, minVolume: 0, ignoreZeros: false }

/** Sir's split, as calc_volume_split: floor(v x pct + .5) buyers, the rest sellers; no range = half. */
export function splitMinute(b: FpMinute): { buy: number; sell: number } {
  const rng = b.h - b.l
  const pct = rng > 0 ? Math.min(1, Math.max(0, (b.c - b.l) / rng)) : 0.5
  const buy = Math.floor(b.v * pct + 0.5)
  return { buy, sell: b.v - buy }
}

/** TradingView's Auto row size: 0.2 x ATR(14) of the chart's candles, in whole ticks, at least one tick. */
export function autoRowSize(bars: { h: number; l: number; c: number }[], tick: number): number {
  const tr = bars.map((b, i) => (i ? Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c)) : b.h - b.l))
  const last = tr.slice(-14)
  const atr = last.length ? last.reduce((s, x) => s + x, 0) / last.length : 0
  return Math.max(tick, Math.round((0.2 * atr) / tick) * tick)
}

const EPS = 1e-9
/** The row a price falls in; a price on a row's edge goes into the row above, as the Volume Profile files it. */
const rowOf = (p: number, size: number) => Math.floor(p / size + EPS)

export function footprint(candles: { t: string }[], minutes: FpMinute[], rowSize: number, set: FpSettings,
                          sessionOf: (t: string) => number): FpCandle[] {
  // Each minute belongs to the last candle that started at or before it.
  const byCandle = candles.map(() => [] as FpMinute[])
  let k = 0
  for (const mi of [...minutes].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0))) {
    if (mi.t < candles[0]?.t) continue
    while (k + 1 < candles.length && candles[k + 1].t <= mi.t) k++
    byCandle[k].push(mi)
  }
  let cvd = 0, session: number | null = null
  return candles.map((c, ci) => {
    const cells = new Map<number, { buy: number; sell: number }>()
    let volume = 0, delta = 0
    for (const mi of byCandle[ci]) {
      if (!(mi.v > 0)) continue
      const { buy, sell } = splitMinute(mi)
      volume += mi.v; delta += buy - sell
      const r0 = rowOf(mi.l, rowSize), r1 = Math.max(r0, rowOf(mi.h, rowSize)), n = r1 - r0 + 1
      for (let r = r0; r <= r1; r++) {
        const cell = cells.get(r) ?? { buy: 0, sell: 0 }
        cell.buy += buy / n; cell.sell += sell / n
        cells.set(r, cell)
      }
    }
    const s = sessionOf(c.t)
    if (s !== session) { cvd = 0; session = s }
    cvd += delta
    const keys = [...cells.keys()]
    const lo = keys.length ? Math.min(...keys) : 0, hi = keys.length ? Math.max(...keys) : -1
    const price = (r: number) => Math.round(r * rowSize * 1e6) / 1e6
    const rows: FpRow[] = []
    for (let r = lo; r <= hi; r++) { const x = cells.get(r) ?? { buy: 0, sell: 0 }; rows.push({ price: price(r), buy: x.buy, sell: x.sell }) }
    let poc: number | null = null, best = -1
    for (const row of rows) if (row.buy + row.sell > best) { best = row.buy + row.sell; poc = row.price }
    // Diagonal, as TradingView: buyers at a row against sellers one row below; sellers against buyers one row above.
    const beats = (a: number, b: number) => a > 0 && a >= set.minVolume && (b > 0 ? a * 100 >= set.imbalancePct * b - EPS : !set.ignoreZeros)
    const buyIdx = rows.map((row, i) => i > 0 && beats(row.buy, rows[i - 1].sell))
    const sellIdx = rows.map((row, i) => i < rows.length - 1 && beats(row.sell, rows[i + 1].buy))
    const zones = (flags: boolean[]): [number, number][] => {
      if (!set.stacked) return []
      const out: [number, number][] = []
      for (let i = 0; i < flags.length;) {
        if (!flags[i]) { i++; continue }
        let j = i; while (j + 1 < flags.length && flags[j + 1]) j++
        if (j - i + 1 >= set.stackedLevels) out.push([rows[i].price, price(rowOf(rows[j].price, rowSize) + 1)])
        i = j + 1
      }
      return out
    }
    const top = rows[rows.length - 1], bottom = rows[0]
    return {
      t: c.t, rows, volume, delta, cvd, poc,
      buyImb: rows.filter((_, i) => buyIdx[i]).map((r) => r.price), sellImb: rows.filter((_, i) => sellIdx[i]).map((r) => r.price),
      stackedBuy: zones(buyIdx), stackedSell: zones(sellIdx),
      unfinishedHigh: !!top && top.buy > 0 && top.sell > 0, unfinishedLow: !!bottom && bottom.buy > 0 && bottom.sell > 0,
    }
  })
}

/** Rows joined until one is at least `minPx` tall (Auto only). */
export const readableRowSize = (rowSize: number, pricePerPx: number, minPx = 12) => rowSize * Math.max(1, Math.ceil((minPx * pricePerPx) / rowSize - EPS))

/** Text size at which two columns of `chars` digits fit a cell, 0 when nothing readable does. Grows as you zoom in. */
export function cellFont(cellPx: number, rowPx: number, chars: number): number {
  const size = Math.min(14, rowPx * 0.82, (cellPx / 2 - 7) / (chars * 0.6))
  return size >= 7 ? size : 0
}
/** 1,234 -> 1.2K once the full number would not fit. */
export const compactCount = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(Math.round(v)))
