import { describe, expect, it } from "vitest"
import { atr, clusterDetails, clusterLines, clusterRuns, ema, emaClusterNow, compressionFlags, emaClusterLines, emaSpread, esZone } from "./emaCluster"

describe("EMA Cluster -- sir's email and his answers, 2026-12-03", () => {
  it("spread = (highest EMA - lowest) / EMA 50: his stock and /ES examples", () => {
    expect(emaSpread(100.12, 100.05, 99.98)).toBeCloseTo(0.0014, 4)
    expect(emaSpread(103.5, 101.8, 99.98)).toBeCloseTo(0.0352, 4)
    expect(emaSpread(7412.25, 7410.75, 7409.5)).toBeCloseTo(0.000371, 6)
    expect(emaSpread(null, 1, 1)).toBeNull()
  })
  it("zones by ATR(14) by default (answer 4): 5m -- under 0.20x, 0.35-0.80x, over 1.10x", () => {
    expect(esZone(2, 5, 20)).toBe("compression")       // 0.10x
    expect(esZone(10, 5, 20)).toBe("trend")            // 0.50x
    expect(esZone(30, 5, 20)).toBe("overextended")     // 1.50x
    expect(esZone(5, 5, 20)).toBe("neutral")           // 0.25x: between zones (answer 3)
  })
  it("zones by points when chosen", () => {
    expect(esZone(2.75, 5, 20, "points")).toBe("compression")   // < 3.00
    expect(esZone(7, 5, 20, "points")).toBe("trend")            // 5.25 - 10.25
    expect(esZone(15, 5, 20, "points")).toBe("overextended")    // > 14.75
    expect(esZone(4, 5, 20, "points")).toBe("neutral")
  })
  it("1h Overextended: > 2.25x ATR (sir, 2026-12-03; 237 ticks = 59.25 pts by points)", () => {
    expect(esZone(230, 60, 100)).toBe("overextended") // 2.30x
    expect(esZone(200, 60, 100)).toBe("neutral")      // 2.00x: past trend (1.75x), short of 2.25x
    expect(esZone(60, 60, 100, "points")).toBe("overextended")
  })
  it("no zones on 3m or above 1h (answer 1); no ATR yet falls back to points", () => {
    expect(esZone(2, 3, 20)).toBeNull()
    expect(esZone(2, 240, 20)).toBeNull()
    expect(esZone(2.75, 5, null)).toBe("compression")
  })
  it("compression: the table decides where it has the timeframe, else that timeframe's delta (answer 2)", () => {
    const e9 = [7412.25, 7420], e20 = [7410.75, 7410], e50 = [7409.5, 7409.5], atrs = [20, 20]
    // 5m: by the table (ATR) -- bar 0: 1.5 pts = 0.075x compression; bar 1: 10 pts = 0.5x trend
    expect(compressionFlags(e9, e20, e50, atrs, 5, true, 0.0005, "atr")).toEqual([true, false])
    // 4h: no table row, delta decides -- bar 0 spread 0.000371 <= 0.0005; bar 1 0.0014 > 0.0005
    expect(compressionFlags(e9, e20, e50, atrs, 240, true, 0.0005, "atr")).toEqual([true, false])
    // not /ES: always delta
    expect(compressionFlags(e9, e20, e50, atrs, 5, false, 0.0005, "atr")).toEqual([true, false])
  })
  it("runs of compression, for the green band", () => {
    expect(clusterRuns([true, true, false, true, false, true])).toEqual([[0, 1], [3, 3], [5, 5]])
  })
  it("ATR(14), Wilder", () => {
    const bars = Array.from({ length: 20 }, () => ({ h: 102, l: 100, c: 101 }))
    expect(atr(bars, 14)[13]).toBeCloseTo(2, 6)
    expect(atr(bars, 14)[12]).toBeNull()
  })
  it("the Data panel box: the table timeframes name the zone and what decided it", () => {
    const text = emaClusterLines({ e9: 7412.25, e20: 7410.75, e50: 7409.5, atr: 15, delta: 0.0005, minutes: 5, es: true, tick: 0.25, by: "atr" })
      .map((l) => `${l.label}|${l.value}`)
    expect(text).toEqual(["EMA spread|0.037%", "EMA 9 − EMA 20|1.50 pts (6 ticks)", "vs ATR(14)|0.10×", "Zone|Compression · by ATR(14)"])
  })
  it("the Data panel box elsewhere: delta decides", () => {
    const text = emaClusterLines({ e9: 7412.25, e20: 7410.75, e50: 7409.5, atr: null, delta: 0.0005, minutes: 240, es: true, tick: 0.25, by: "atr" })
      .map((l) => `${l.label}|${l.value}`)
    expect(text).toEqual(["EMA spread|0.037% · tight cluster (δ 0.05%)", "EMA 9 − EMA 20|1.50 pts (6 ticks)"])
  })
})

describe("EMA Cluster for the Market Grid's newest bar (2026-12-03)", () => {
  it("ema matches pandas ewm(span, adjust=False)", () => {
    // pandas: pd.Series([1, 2, 3, 4]).ewm(span=3, adjust=False).mean() -> 1, 1.5, 2.25, 3.125
    expect(ema([1, 2, 3, 4], 3)).toEqual([1, 1.5, 2.25, 3.125])
  })
  it("a flat market is a tight cluster in Compression; a strong run-up is Overextended", () => {
    const flat = Array.from({ length: 80 }, () => ({ h: 7410.5, l: 7409.5, c: 7410 }))
    expect(emaClusterNow(flat, 5, true, { by: "atr", delta: 0.0005 })).toMatchObject({ zone: "compression", tight: true })
    const run = Array.from({ length: 80 }, (_, i) => ({ h: 7400 + i * 2 + 1, l: 7400 + i * 2 - 1, c: 7400 + i * 2 }))
    expect(emaClusterNow(run, 5, true, { by: "atr", delta: 0.0005 })).toMatchObject({ zone: "overextended", tight: false })
  })
  it("no zone off the table (3m) or off /ES: delta decides tight", () => {
    const flat = Array.from({ length: 80 }, () => ({ h: 7410.5, l: 7409.5, c: 7410 }))
    expect(emaClusterNow(flat, 3, true, { by: "atr", delta: 0.0005 })).toMatchObject({ zone: null, tight: true })
    expect(emaClusterNow([], 5, true, { by: "atr", delta: 0.0005 })).toBeNull()
  })
})

describe("cluster breakout (2026-12-03: the band says where price went after the squeeze)", () => {
  const bar = (h: number, l: number, c: number) => ({ h, l, c })
  // bars 1-3 are the cluster (range 99-101); bar 5 closes above 101, then runs to 106.
  const bars = [bar(100, 99, 100), bar(101, 99, 100), bar(100.5, 99.5, 100), bar(101, 99, 100.5),
                bar(101, 100, 100.8), bar(103, 101, 102.5), bar(106, 102, 105), bar(104, 103, 103.5)]
  it("range of the cluster bars, first close outside it, furthest move past the edge", () => {
    const [c] = clusterDetails([[1, 3]], bars)
    expect(c).toMatchObject({ from: 1, to: 3, high: 101, low: 99, breakout: "up", at: 5, move: 5 })
  })
  it("down, and no breakout while price stays inside", () => {
    const down = [bar(100, 99, 100), bar(100, 99, 99.5), bar(99, 96, 96.5), bar(98, 95, 97)]
    expect(clusterDetails([[0, 1]], down)[0]).toMatchObject({ breakout: "down", at: 2, move: 4 })
    expect(clusterDetails([[0, 1]], down.slice(0, 2))[0]).toMatchObject({ breakout: null, at: null, move: null })
  })
  it("the Data panel lines for a candle inside the cluster", () => {
    const [c] = clusterDetails([[1, 3]], bars)
    const lines = clusterLines(c, (i) => `t${i}`)
    expect(lines.map((l) => l.label)).toEqual(["Cluster", "Time", "Range", "Breakout", "Move after"])
    expect(lines[0].value).toBe("3 bars")
    expect(lines[1].value).toBe("t1 → t3")
    expect(clusterLines(c, (i) => `12/2 ${i}:00 PM`)[1].value).toBe("12/2 1:00 PM → 3:00 PM")
    expect(lines[2].value).toBe("99.00 – 101.00 (2.00 pts)")
    expect(lines[3].value).toBe("Up · t5")
    expect(lines[4].value).toBe("+5.00 pts")
  })
})
