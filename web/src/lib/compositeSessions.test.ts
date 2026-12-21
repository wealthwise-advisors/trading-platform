import { describe, expect, it } from "vitest"
import { compositeBySession, sessionKey, sessionProfiles } from "./compositeSessions"

const bar = (t: string, h: number, l: number, v = 100) => ({ t, h, l, c: (h + l) / 2, v })

describe("sessionKey", () => {
  it("puts a bar in the session that opened at or before it (Globex 18:00 ET)", () => {
    expect(sessionKey("2024-08-01T18:00:00", "18:00")).toBe("2024-08-01T18:00")
    expect(sessionKey("2024-08-02T10:30:00", "18:00")).toBe("2024-08-01T18:00")
    expect(sessionKey("2024-08-02T09:30:00", "09:30")).toBe("2024-08-02T09:30")
  })
  it("a candle labelled before the open but holding it belongs to the session it opens (2026-12-15)", () => {
    expect(sessionKey("2022-01-06T09:00:00", "09:30", 60)).toBe("2022-01-06T09:30")   // 1h RTH
    expect(sessionKey("2022-01-05T17:40:00", "18:00", 25)).toBe("2022-01-05T18:00")   // 25m Globex
    expect(sessionKey("2022-01-05T16:15:00", "18:00", 45)).toBe("2022-01-04T18:00")   // the last one stays
  })
})

describe("compositeBySession", () => {
  // Two sessions; every timeframe trades 100-110 in the first and 200-210 in the second.
  const tfs = ["1m", "3m", "5m", "10m", "15m", "20m", "25m", "30m", "45m", "1h"]
  const day = (d: string, lo: number) => [bar(`${d}T19:00:00`, lo + 10, lo), bar(`${d}T20:00:00`, lo + 10, lo + 5)]
  const byTf = Object.fromEntries(tfs.map((tf) => [tf, [...day("2024-08-01", 100), ...day("2024-08-02", 200)]]))

  it("profiles every timeframe over its own session only", () => {
    const out = compositeBySession(byTf, "18:00", 24, 0.7)
    expect(out.map((s) => s.key)).toEqual(["2024-08-01T18:00", "2024-08-02T18:00"])
    const [a, b] = out
    expect(a.result.global!.poc).toBeGreaterThanOrEqual(100)
    expect(a.result.global!.poc).toBeLessThanOrEqual(110)
    expect(b.result.global!.poc).toBeGreaterThanOrEqual(200)
    expect(a.from).toBe("2024-08-01T19:00:00")
    expect(a.to).toBe("2024-08-01T20:00:00")
  })

  it("is incomplete when a tier has no bars in the session", () => {
    const { "1h": _h, "45m": _m, "30m": _t, ...noMacro } = byTf
    expect(compositeBySession(noMacro, "18:00", 24, 0.7)[0].result.regime).toBe("incomplete")
  })

  it("starts at the open, not at the first candle's earlier label, and keeps that candle", () => {
    const rth = Object.fromEntries(tfs.map((tf) => [tf, [bar(`2022-01-06T09:${{ "1h": "00", "45m": "15", "25m": "20", "20m": "20" }[tf] ?? "30"}:00`, 110, 100, 900), bar("2022-01-06T10:00:00", 130, 120)]]))
    const out = compositeBySession(rth, "09:30", 24, 0.7)
    expect(out).toHaveLength(1)
    expect(out.at(-1)!.key).toBe("2022-01-06T09:30")
    expect(out.at(-1)!.from).toBe("2022-01-06T09:30:00")
    expect(out.at(-1)!.result.tiers.macro!.poc).toBeLessThan(110)
  })

  it("uses the server's ATR, which runs through the candles before the chart (2026-12-15)", () => {
    const warm = { ...byTf, "15m": byTf["15m"].map((b) => ({ ...b, atr: 12.5 })) }
    expect(compositeBySession(byTf, "18:00", 24, 0.7)[0].result.atr15).toBeNull()      // too few candles of its own
    expect(compositeBySession(warm, "18:00", 24, 0.7)[0].result.atr15).toBe(12.5)
  })

  it("returns nothing without bars", () => {
    expect(compositeBySession({}, "18:00", 24, 0.7)).toEqual([])
  })
})

describe("the four profiles", () => {
  it("puts each group's volume on shared price rows, adding up to one, with Global the 50 / 35 / 15 mix", () => {
    const bars = (n: number, step: number) => Array.from({ length: n }, (_, i) => ({ t: `2026-12-17T19:${String(i * step).padStart(2, "0")}:00`, h: 104 + (i % 3), l: 100 + (i % 3), c: 102, v: 10 + i }))
    const by = Object.fromEntries(["1h", "45m", "30m", "25m", "20m", "15m", "10m", "5m", "3m", "1m"].map((tf) => [tf, bars(6, 2)]))
    const p = sessionProfiles(compositeBySession(by, "18:00", 24, 0.7)[0], 24, { globalWeighting: "tier" })
    for (const k of ["macro", "meso", "micro", "global"] as const) {
      expect(p[k]).toHaveLength(24)
      expect(p[k].reduce((a, b) => a + b.v, 0)).toBeCloseTo(1, 1)
    }
    p.global.forEach((g, i) => expect(g.v).toBeCloseTo(0.5 * p.macro[i].v + 0.35 * p.meso[i].v + 0.15 * p.micro[i].v, 9))
  })
})
