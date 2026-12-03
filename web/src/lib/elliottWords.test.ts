import { describe, expect, it } from "vitest"
import { ewHover } from "./elliottWords"
import type { EWWave } from "./types"

const wave = (over: Partial<EWWave>): EWWave => ({
  id: "s1:imp:1-6", scale: 1, state: "undecidable", label: null, structure_type: "impulse", direction: "up",
  start_t: "2026-12-01T10:00:00", start_price: 4500, end_t: "2026-12-01T11:30:00", end_price: 4540,
  parent_id: null, child_ids: [], measurements: {}, blocked_by: [], ...over,
} as EWWave)

describe("Elliott Wave hover in plain words (2026-12-03)", () => {
  it("names the pattern, direction, times and prices", () => {
    const text = ewHover(wave({}), (t) => t.slice(11, 16))
    expect(text).toContain("<b>Impulse, 5 waves up</b>")
    expect(text).toContain("10:00 → 11:30")
    expect(text).toContain("4,500.00 → 4,540.00 (+40.00)")
  })
  it("says why it is not fully checked, in words, not rule ids", () => {
    const text = ewHover(wave({ blocked_by: ["IMP-02", "OQ-24"] }), (t) => t)
    expect(text).toContain("Not fully checked")
    expect(text).toContain("waves 1, 3 and 5 are too small to check for 5 waves of their own")
    expect(text).not.toContain("IMP-02")
    expect(ewHover(wave({ state: "gated" }), (t) => t)).toContain("Confirmed: every rule checked")
  })
  it("shows each Fibonacci ratio against the guideline values, nearest one named", () => {
    const text = ewHover(wave({ measurements: { "IMP-F01_wave2_over_wave1": 0.6, "IMP-F03_wave4_over_wave3": 0.25 } }), (t) => t)
    expect(text).toContain("Wave 2 = 60% of wave 1 (guide 50 · 61.8 · 76.4 · 85.4%, nearest 61.8%)")
    expect(text).toContain("Wave 4 = 25% of wave 3 (guide 14.6 · 23.6 · 38.2%, nearest 23.6%)")
  })
  it("zigzag ratios", () => {
    const text = ewHover(wave({ structure_type: "zigzag", direction: "down", measurements: { "ZZ-F02_waveC_over_waveA": 1.02 } }), (t) => t)
    expect(text).toContain("<b>Zigzag, 3 waves down</b>")
    expect(text).toContain("Wave C = 102% of wave A")
  })
})
