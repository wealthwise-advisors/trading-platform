import { describe, expect, it } from "vitest"
import { cvdBoxes, tradeBoxes, trendGroups, trendRows } from "./chartDesigns"
import type { TradeRecord } from "./types"

const at = (m: number) => `2024-03-05T10:${String(m).padStart(2, "0")}:00`

describe("cvdBoxes", () => {
  it("a box per session, always holding zero, with where it ended", () => {
    expect(cvdBoxes([at(0), at(1), at(2)], [50, 80, -30], ["a", "a", "b"])).toEqual([
      { from: at(0), to: at(1), lo: 0, hi: 80, last: 80 }, { from: at(2), to: at(2), lo: -30, hi: 0, last: -30 }])
  })
})

describe("tradeBoxes", () => {
  const trade = (direction: string, entry_price: number, exit_price: number | null) =>
    ({ direction, entry_price, exit_price, entry_time: at(0), exit_time: exit_price == null ? null : at(3) }) as unknown as TradeRecord
  it("points the trade's way; an open trade has no box yet", () => {
    const got = tradeBoxes([trade("LONG", 100, 104), trade("SHORT", 100, 104), trade("LONG", 100, null)], 0, Infinity)
    expect(got.map((b) => [b.points, b.won, b.lo, b.hi])).toEqual([[4, true, 100, 104], [-4, false, 100, 104]])
  })
})

describe("trendRows", () => {
  const s = { t: [at(5), at(10)], ema: [1, -1], rsi13: [61.2, 39], stoch: [81, 12], mfi: [56, 44], vwap: [1, -1], swing: [{ t: at(5), s: "HL" }, { t: at(10), s: "LL" }] }
  it("only candles closed by then", () => {
    expect(trendRows({ "5m": s }, at(9))).toEqual([{ tf: "5m", cells: [{ text: "up", way: 1 }, { text: "61", way: 1 }, { text: "81", way: 1 }, { text: "56", way: 1 }, { text: "above", way: 1 }, { text: "HL", way: 1 }] }])
    expect(trendRows({ "5m": s }, at(10))[0].cells.map((c) => c.way)).toEqual([-1, -1, -1, -1, -1, -1])
  })
  it("between the levels is neither side", () => {
    const mid = { ...s, ema: [0, 0], rsi13: [60, 40], stoch: [80, 20], mfi: [55, 45] }
    expect(trendRows({ "5m": mid }, at(9))[0].cells.slice(0, 4).map((c) => c.way)).toEqual([0, 0, 0, 0])
    expect(trendRows({ "5m": mid }, at(10))[0].cells.slice(0, 4).map((c) => c.way)).toEqual([0, 0, 0, 0])
  })
  it("dashes before the first", () => expect(trendRows({ "5m": s }, at(1))[0].cells.map((c) => c.text)).toEqual(["–", "–", "–", "–", "–", "–"]))
})

describe("trendGroups", () => {
  const one = (rsi: number, stoch: number, mfi: number) => ({ t: [at(5)], ema: [1], rsi13: [rsi], stoch: [stoch], mfi: [mfi], vwap: [1], swing: [] })
  it("macro, meso, micro, each with how many timeframes RSI 13, StochRSI and MFI all support", () => {
    const got = trendGroups({ "4h": one(61, 81, 56), "1h": one(39, 19, 44), "45m": one(61, 81, 50), "15m": one(61, 81, 56), "1m": one(50, 50, 50) }, at(9))
    expect(got.map((g) => [g.name, g.rows.map((r) => r.tf), g.buy, g.sell])).toEqual([
      ["Macro", ["4h", "1h", "45m"], 1, 1], ["Meso", ["15m"], 1, 0], ["Micro", ["1m"], 0, 0]])
  })
  it("a timeframe rounds its number, never its side", () => {
    expect(trendGroups({ "1m": one(60.4, 80.4, 55.4) }, at(9))[0].buy).toBe(1)
  })
})
