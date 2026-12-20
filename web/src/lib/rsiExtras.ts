/** TradingView's RSI extras (2026-12-20): the RSI-based moving average with its Bollinger Bands, the
 *  price source, and "Calculate Divergence". Formulas follow Pine's ta.sma / ema / rma / wma / vwma /
 *  stdev and the built-in RSI script's pivot divergence. */
type Num = number | null
export type MaType = "none" | "sma" | "sma_bb" | "ema" | "smma" | "wma" | "vwma"
export type PriceSource = "close" | "open" | "high" | "low" | "hl2" | "hlc3" | "ohlc4"

type Bar = { o: number; h: number; l: number; c: number }
const SOURCES: Record<PriceSource, (b: Bar) => number> = {
  close: (b) => b.c, open: (b) => b.o, high: (b) => b.h, low: (b) => b.l,
  hl2: (b) => (b.h + b.l) / 2, hlc3: (b) => (b.h + b.l + b.c) / 3, ohlc4: (b) => (b.o + b.h + b.l + b.c) / 4,
}
/** An unknown name (an imported settings file) reads the close. */
export const pick = (s: string) => SOURCES[s as PriceSource] ?? SOURCES.close

/** The last n values, or null when the window is short or has a gap. */
function win(xs: readonly Num[], i: number, n: number): number[] | null {
  if (i + 1 < n) return null
  const w = xs.slice(i + 1 - n, i + 1)
  return w.every((v) => v != null) ? (w as number[]) : null
}
const mean = (w: number[]) => w.reduce((s, v) => s + v, 0) / w.length

/** A recursive average (EMA, RMA) seeded with the first full SMA; a gap starts it again. */
function recursive(xs: readonly Num[], n: number, alpha: number): Num[] {
  let y: number | null = null
  return xs.map((x, i) => {
    if (x == null) { y = null; return null }
    if (y == null) { const w = win(xs, i, n); y = w ? mean(w) : null; return y }
    y = alpha * x + (1 - alpha) * y
    return y
  })
}

export function maOf(xs: readonly Num[], type: MaType, n: number, volume?: readonly number[]): Num[] {
  n = Math.max(1, Math.round(n))
  switch (type) {
    case "sma": case "sma_bb": return xs.map((_, i) => { const w = win(xs, i, n); return w ? mean(w) : null })
    case "ema": return recursive(xs, n, 2 / (n + 1))
    case "smma": return recursive(xs, n, 1 / n)
    case "wma": return xs.map((_, i) => {
      const w = win(xs, i, n); if (!w) return null
      return w.reduce((s, v, k) => s + v * (k + 1), 0) / ((n * (n + 1)) / 2)
    })
    case "vwma": return xs.map((_, i) => {
      const w = win(xs, i, n); if (!w || !volume) return null
      const v = volume.slice(i + 1 - n, i + 1), tv = v.reduce((s, x) => s + x, 0)
      return tv ? w.reduce((s, x, k) => s + x * v[k], 0) / tv : null
    })
    default: return xs.map(() => null)
  }
}

/** SMA plus and minus mult x the population standard deviation (Pine's ta.stdev). */
export function bollinger(xs: readonly Num[], n: number, mult: number): { upper: Num[]; lower: Num[] } {
  const mid = maOf(xs, "sma", n)
  const sd = xs.map((_, i) => { const w = win(xs, i, n); if (!w) return null; const m = mean(w); return Math.sqrt(mean(w.map((v) => (v - m) ** 2))) })
  return { upper: mid.map((m, i) => (m == null || sd[i] == null ? null : m + mult * sd[i]!)),
           lower: mid.map((m, i) => (m == null || sd[i] == null ? null : m - mult * sd[i]!)) }
}

export interface RsiDivergence { kind: "bull" | "bear"; from: number; to: number; at: number }

/** The built-in RSI's divergence: a pivot low (high) of RSI 5 bars each side, compared with the
 *  previous one 5 to 60 bars earlier; bullish when price made a lower low and RSI a higher low,
 *  bearish when price made a higher high and RSI a lower high. `at` is the bar that confirms it.
 *  shortcut: ties count as a pivot on the left side only, as Pine is understood to; regular divergences only. */
export function rsiDivergences(osc: readonly Num[], low: readonly number[], high: readonly number[],
                               L = 5, R = 5, minBars = 5, maxBars = 60): RsiDivergence[] {
  const out: RsiDivergence[] = []
  const isPivot = (c: number, lower: boolean) => {
    const v = osc[c]; if (v == null || c - L < 0 || c + R >= osc.length) return false
    for (let k = c - L; k <= c + R; k++) {
      if (k === c) continue
      const o = osc[k]; if (o == null) return false
      if (lower ? (k < c ? o < v : o <= v) : (k < c ? o > v : o >= v)) return false
    }
    return true
  }
  for (const lower of [true, false]) {
    let prev: number | null = null          // the previous confirmation bar
    for (let i = L + R; i < osc.length; i++) {
      const c = i - R
      if (!isPivot(c, lower)) continue
      if (prev != null) {
        const since = i - 1 - prev, p = prev - R
        if (since >= minBars && since <= maxBars) {
          const div = lower ? low[c] < low[p] && osc[c]! > osc[p]! : high[c] > high[p] && osc[c]! < osc[p]!
          if (div) out.push({ kind: lower ? "bull" : "bear", from: p, to: c, at: i })
        }
      }
      prev = i
    }
  }
  return out
}
