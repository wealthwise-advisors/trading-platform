import { describe, expect, it } from "vitest"
import { DEFAULT_STUDY_SETTINGS as D } from "@/store/studySettingsStore"
import { studyFormulas } from "./studyFormulas"

const VWAP = { levels: [2, 1], set: D.vwap }
const DRAFTS: Record<string, object> = {
  ema9: D.ema9, ema20: D.ema20, ema50: D.ema50, rsi2: D.rsi2, rsi13: { ...D.rsi13, maType: "sma_bb" }, stochrsi: D.stochrsi, mfi: D.mfi,
  emacluster: D.ema, vwap: VWAP, vp: { valueArea: 70 }, vol: { length: 20 }, delta: D.delta, cvd: D.cvd, div: D.div, footprint: D.fp,
  count: { zigzagDev10: 0.1, zigzagDev3: 0.05, zigzagDev1: 0 },
  tags: {}, labels: {}, levels: {}, ribbon: {}, keylevels: {}, smc: D.smc, trend: {}, boxes: {}, cluster: {}, checklist: {},
}
const of = (key: string, draft: object, name: string) => studyFormulas(key, draft).find(([n]) => n === name)?.[1]

describe("studyFormulas", () => {
  it.each(Object.keys(DRAFTS))("%s: every value named once, every formula complete, every meaning given", (key) => {
    const lines = studyFormulas(key, DRAFTS[key])
    expect(lines.length).toBeGreaterThan(1)
    expect(new Set(lines.map(([n]) => n)).size).toBe(lines.length)
    for (const [name, f, about] of lines) {
      expect(f).not.toMatch(/undefined|NaN|null|object/)
      expect(about, name).toBeTruthy()
    }
  })
  it("follows the settings", () => {
    expect(of("ema9", { ...D.ema9, length: 21, source: "hl2" }, "α")).toBe("2 ÷ (21 + 1)")
    expect(of("vwap", VWAP, "Upper band")).toBe("VWAP + k × σ, k = 1, 2")
    expect(of("vwap", { ...VWAP, set: { ...D.vwap, bandMode: "pct" } }, "σ")).toBeUndefined()
    expect(of("emacluster", D.ema, "Compression")).toContain("1m 0.15   ·   5m 0.2")
    expect(of("emacluster", { ...D.ema, by: "points" }, "Overextended")).toContain("1m 9   ·   5m 14.75")
  })
  it("the cluster's nine parameters are all there, and economic events have none", () => {
    expect(studyFormulas("checklist")).toHaveLength(9)
    expect(studyFormulas("events")).toEqual([])
  })
})
