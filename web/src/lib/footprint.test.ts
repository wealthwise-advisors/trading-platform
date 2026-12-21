import { describe, expect, it } from "vitest"
import { autoRowSize, footprint, splitMinute, FP_DEFAULTS, cellFont, compactCount, readableRowSize } from "./footprint"

const m = (t: string, l: number, h: number, c: number, v: number) => ({ t, l, h, c, v })
const day = () => 0

describe("splitting a minute (sir's Delta rule: where it closed in its range)", () => {
  it("buyers = volume x (close - low) / range, rounded half up; sellers the rest", () => {
    expect(splitMinute(m("t", 100, 104, 103, 10))).toEqual({ buy: 8, sell: 2 })   // 7.5 -> 8
    expect(splitMinute(m("t", 100, 100, 100, 9))).toEqual({ buy: 5, sell: 4 })    // no range: half, 4.5 -> 5
  })
})

describe("footprint of a candle from its minutes", () => {
  const candles = [{ t: "2025-01-02T09:30:00" }, { t: "2025-01-02T09:35:00" }]
  const minutes = [
    m("2025-01-02T09:30:00", 100, 101, 101, 40),   // all buyers, rows 100 and 101 -> 20 each
    m("2025-01-02T09:31:00", 100, 100.75, 100, 8), // all sellers, row 100 only (1-pt rows)
    m("2025-01-02T09:35:00", 102, 102.5, 102.25, 4),
  ]
  const fp = footprint(candles, minutes, 1, FP_DEFAULTS, day)
  it("files each minute under its candle and spreads it over the rows it touched", () => {
    expect(fp[0].rows).toEqual([{ price: 100, buy: 20, sell: 8 }, { price: 101, buy: 20, sell: 0 }])
    expect(fp[1].rows).toEqual([{ price: 102, buy: 2, sell: 2 }])
  })
  it("volume and delta add up to the minutes' (the Delta study's candle value)", () => {
    expect([fp[0].volume, fp[0].delta]).toEqual([48, 32])
    expect(fp.map((c) => c.cvd)).toEqual([32, 32])
  })
  it("POC is the row with the most volume", () => {
    expect(fp[0].poc).toBe(100)
  })
  it("a buy imbalance: buyers at a row against sellers one row below, 300%", () => {
    // row 101 buyers 20 vs row 100 sellers 8: 250% -- not one
    expect(fp[0].buyImb).toEqual([])
    const f2 = footprint(candles.slice(0, 1), [m("2025-01-02T09:30:00", 100, 101, 101, 40), m("2025-01-02T09:31:00", 100, 100.75, 100, 6)], 1, FP_DEFAULTS, day)
    expect(f2[0].buyImb).toEqual([101])   // 20 >= 3 x 6
  })
  it("unfinished auction: both sides traded at the candle's high or low", () => {
    expect(fp[0].unfinishedLow).toBe(true)
    expect(fp[0].unfinishedHigh).toBe(false)
  })
})

describe("stacked imbalances and zeros", () => {
  it("three buy imbalances in a row make a stacked zone", () => {
    // rows 100-103: sellers only at 100, buyers above with nothing selling under them
    const mins = [m("2025-01-02T09:30:00", 100, 100.5, 100, 2), m("2025-01-02T09:31:00", 101, 103.5, 103.5, 30)]   // 10 buyers a row vs 2 sellers under 101
    const fp = footprint([{ t: "2025-01-02T09:30:00" }], mins, 1, { ...FP_DEFAULTS, stacked: true }, day)
    expect(fp[0].buyImb).toEqual([101, 102, 103])
    expect(fp[0].stackedBuy).toEqual([[101, 104]])
    const fz = footprint([{ t: "2025-01-02T09:30:00" }], mins, 1, { ...FP_DEFAULTS, ignoreZeros: true }, day)
    expect(fz[0].buyImb).toEqual([101])    // 102 and 103 sit on rows with no sellers under them
  })
  it("session CVD starts again when the session changes", () => {
    const fp = footprint([{ t: "a1" }, { t: "b1" }], [m("a1", 1, 1, 1, 4), m("b1", 1, 1, 1, 4)], 1, FP_DEFAULTS, (t) => (t.startsWith("a") ? 1 : 2))
    expect(fp.map((c) => c.cvd)).toEqual([0, 0])
  })
})

describe("auto row size (TradingView: 0.2 x ATR 14, in whole ticks)", () => {
  it("rounds to the tick and never goes below one tick", () => {
    const bars = Array.from({ length: 20 }, (_, i) => ({ h: 105 + i, l: 100 + i, c: 103 + i }))
    expect(autoRowSize(bars, 0.25)).toBe(1)        // TR 5 -> 0.2 x 5 = 1.00
    expect(autoRowSize(bars.map((b) => ({ ...b, h: b.h + 1.1 })), 0.25)).toBe(1.25)   // TR 6.1 -> 1.22 -> 1.25
    expect(autoRowSize([{ h: 1, l: 1, c: 1 }], 0.25)).toBe(0.25)
  })
})

describe("numbers you can read (2026-12-21)", () => {
  it("never shrinks when zooming in", () => {
    let last = 0
    for (const px of [10, 30, 50, 80, 150, 400, 900]) { const f = cellFont(px, px / 5, 4); expect(f).toBeGreaterThanOrEqual(last); last = f }
    expect(last).toBe(14)
  })
  it("draws nothing rather than specks", () => { expect(cellFont(26, 7, 4)).toBe(0) })
  it("joins thin rows, keeps tall ones", () => {
    expect(readableRowSize(1, 0.5)).toBe(6)
    expect(readableRowSize(1, 0.05)).toBe(1)
  })
  it("shortens thousands", () => { expect([compactCount(1354), compactCount(2000), compactCount(640)]).toEqual(["1.4K", "2K", "640"]) })
})
