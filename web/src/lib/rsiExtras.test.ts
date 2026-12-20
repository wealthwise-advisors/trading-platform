import { describe, expect, it } from "vitest"
import { maOf, bollinger, rsiDivergences, pick } from "./rsiExtras"

describe("RSI smoothing line (TradingView's RSI-based MA)", () => {
  const x = [1, 2, 3, 4, 5, null, 7]
  it("SMA: the plain average, empty until the window is full or across a gap", () => {
    expect(maOf(x, "sma", 3)).toEqual([null, null, 2, 3, 4, null, null])
  })
  it("EMA seeds with the first SMA, then 2/(n+1)", () => {
    const e = maOf([1, 2, 3, 4], "ema", 3)
    expect(e.slice(0, 2)).toEqual([null, null])
    expect(e[2]).toBe(2)
    expect(e[3]).toBeCloseTo(2 + 0.5 * (4 - 2), 12)
  })
  it("SMMA (RMA) seeds with the SMA, then 1/n", () => {
    const e = maOf([1, 2, 3, 6], "smma", 3)
    expect(e[2]).toBe(2)
    expect(e[3]).toBeCloseTo(2 + (6 - 2) / 3, 12)
  })
  it("WMA weights the newest most", () => {
    expect(maOf([1, 2, 3], "wma", 3)[2]).toBeCloseTo((1 * 1 + 2 * 2 + 3 * 3) / 6, 12)
  })
  it("VWMA weights by volume", () => {
    expect(maOf([1, 3], "vwma", 2, [3, 1])[1]).toBeCloseTo((1 * 3 + 3 * 1) / 4, 12)
  })
  it("None draws nothing", () => {
    expect(maOf(x, "none", 3).every((v) => v == null)).toBe(true)
  })
  it("Bollinger: SMA plus and minus the population standard deviation times the multiplier", () => {
    const { upper, lower } = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2)
    expect(upper[7]).toBeCloseTo(5 + 2 * 2, 12)
    expect(lower[7]).toBeCloseTo(5 - 2 * 2, 12)
  })
})

describe("source", () => {
  it("reads the bar's own price for each TradingView source", () => {
    const b = { o: 1, h: 4, l: 0, c: 2 }
    expect(["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"].map((s) => pick(s)(b))).toEqual([2, 1, 4, 0, 2, 2, 7 / 4])
  })
})

describe("RSI divergence (TradingView's: pivots 5 left / 5 right, the one before 5 to 60 bars back)", () => {
  // Two price lows, the second lower; RSI's second low higher: a regular bullish divergence.
  const n = 40
  const low = Array.from({ length: n }, () => 100), high = low.map((v) => v + 2), osc = low.map(() => 50)
  low[10] = 90; osc[10] = 20
  low[25] = 85; osc[25] = 30
  it("finds the bullish one, drawn from the first pivot to the second, confirmed 5 bars later", () => {
    expect(rsiDivergences(osc, low, high)).toEqual([{ kind: "bull", from: 10, to: 25, at: 30 }])
  })
  it("no divergence when RSI agrees with price", () => {
    const o2 = [...osc]; o2[25] = 10
    expect(rsiDivergences(o2, low, high)).toEqual([])
  })
  it("too far apart (over 60 bars) is not one", () => {
    const L = Array.from({ length: 90 }, () => 100), H = L.map((v) => v + 2), O = L.map(() => 50)
    L[5] = 90; O[5] = 20; L[75] = 85; O[75] = 30
    expect(rsiDivergences(O, L, H)).toEqual([])
  })
  it("finds the bearish one on highs", () => {
    const H = Array.from({ length: n }, () => 100), L = H.map((v) => v - 2), O = H.map(() => 50)
    H[10] = 110; O[10] = 80; H[25] = 115; O[25] = 70
    expect(rsiDivergences(O, L, H)).toEqual([{ kind: "bear", from: 10, to: 25, at: 30 }])
  })
})
