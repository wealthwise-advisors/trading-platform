import { describe, expect, it } from "vitest"
import { atr, clusterRuns, emaClusterLines, emaSpread, esZone } from "./emaCluster"

describe("EMA Cluster -- sir's email, 2026-12-03", () => {
  it("spread = (highest EMA - lowest) / EMA 50: his stock and /ES examples", () => {
    expect(emaSpread(100.12, 100.05, 99.98)).toBeCloseTo(0.0014, 4)          // tight at 0.002
    expect(emaSpread(103.5, 101.8, 99.98)).toBeCloseTo(0.0352, 4)            // trending, too wide
    expect(emaSpread(7412.25, 7410.75, 7409.5)).toBeCloseTo(0.000371, 6)     // /ES 5m, tight at 0.0005
    expect(emaSpread(null, 1, 1)).toBeNull()
  })
  it("/ES zones from |EMA 9 - EMA 20| in points, per timeframe", () => {
    expect(esZone(2.75, 5)).toBe("compression")       // < 3.00
    expect(esZone(7, 5)).toBe("trend")                // 5.25 - 10.25
    expect(esZone(15, 5)).toBe("overextended")        // > 14.75
    expect(esZone(4, 5)).toBe("between")              // in the gap 3.00 - 5.25
    expect(esZone(1, 60)).toBe("compression")
    expect(esZone(60, 60)).toBe("overextended")       // > 59.25
    expect(esZone(2, 3)).toBeNull()                   // 3m: not in sir's table yet
  })
  it("tight-cluster runs, for the green band", () => {
    expect(clusterRuns([0.0001, 0.0002, 0.001, 0.0003, null, 0.0004], 0.0005)).toEqual([[0, 1], [3, 3], [5, 5]])
  })
  it("ATR(14), Wilder", () => {
    const bars = Array.from({ length: 20 }, () => ({ h: 102, l: 100, c: 101 }))
    expect(atr(bars, 14)[13]).toBeCloseTo(2, 6)
    expect(atr(bars, 14)[12]).toBeNull()
  })
  it("the Data panel box in words", () => {
    const lines = emaClusterLines({ e9: 7412.25, e20: 7410.75, e50: 7409.5, atr: 15, delta: 0.0005, minutes: 5, es: true, tick: 0.25 })
    const text = lines.map((l) => `${l.label}|${l.value}`)
    expect(text).toContain("EMA spread|0.037% · tight cluster")
    expect(text).toContain("EMA 9 − EMA 20|1.50 pts (6 ticks)")
    expect(text).toContain("vs ATR(14)|0.10×")
    expect(text).toContain("Zone|Compression")
    expect(emaClusterLines({ e9: 103.5, e20: 101.8, e50: 99.98, atr: null, delta: 0.002, minutes: 5, es: false })
      .map((l) => `${l.label}|${l.value}`)).toEqual(["EMA spread|3.521% · not clustered", "EMA 9 − EMA 20|1.70 pts"])
  })
})
