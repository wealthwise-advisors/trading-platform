import { describe, expect, it } from "vitest"
import { compositeBySession, sessionKey } from "./compositeSessions"

const bar = (t: string, h: number, l: number, v = 100) => ({ t, h, l, c: (h + l) / 2, v })

describe("sessionKey", () => {
  it("puts a bar in the session that opened at or before it (Globex 18:00 ET)", () => {
    expect(sessionKey("2024-08-01T18:00:00", "18:00")).toBe("2024-08-01T18:00")
    expect(sessionKey("2024-08-02T10:30:00", "18:00")).toBe("2024-08-01T18:00")
    expect(sessionKey("2024-08-02T09:30:00", "09:30")).toBe("2024-08-02T09:30")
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

  it("returns nothing without bars", () => {
    expect(compositeBySession({}, "18:00", 24, 0.7)).toEqual([])
  })
})
