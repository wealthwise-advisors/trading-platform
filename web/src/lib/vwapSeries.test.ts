import { describe, expect, it } from "vitest"
import { vwapSeries } from "./vwapSeries"

const mid = [100, 102, null, 104]
const up2 = [104, 108, null, 106]           // sigma 2, 3, -, 1

describe("vwapSeries", () => {
  it("standard deviation with no offset is the server's series unchanged", () => {
    expect(vwapSeries(mid, up2, { bandMode: "sd", offset: 0 })).toEqual({ mid, upper2: up2 })
  })
  it("percentage mode: the +2 line is VWAP + 2% so any level l reads VWAP x (1 + l%)", () => {
    const { upper2 } = vwapSeries(mid, up2, { bandMode: "pct", offset: 0 })
    expect(upper2).toEqual([102, 104.04, null, 106.08])
    // level 1 as the chart builds it: v + 1 * (u - v) / 2
    expect(100 + (upper2[0]! - 100) / 2).toBeCloseTo(101, 10)
  })
  it("offset moves both lines right by whole candles, left when negative, as TradingView", () => {
    expect(vwapSeries(mid, up2, { bandMode: "sd", offset: 1 })).toEqual({ mid: [null, 100, 102, null], upper2: [null, 104, 108, null] })
    expect(vwapSeries(mid, up2, { bandMode: "sd", offset: -1 }).mid).toEqual([102, null, 104, null])
  })
  it("an unknown mode from an imported file is standard deviation", () => {
    expect(vwapSeries(mid, up2, { bandMode: "zzz" as never, offset: 0 }).upper2).toEqual(up2)
  })
})
