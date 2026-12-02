import { describe, expect, it } from "vitest"
import { stripFit } from "./ResultsTabStrip"

describe("stripFit -- the tab strip fills its space (2026-12-03)", () => {
  it("shows every tab when all fit", () => {
    expect(stripFit([50, 50, 50], 0, 0, 150, 40)).toEqual([true, true, true])
  })
  it("in order while they fit, then a later tab narrow enough for the space left", () => {
    // 300 wide, 40 kept for "...": 260. 50+100+80 = 230; the 110 tab does not fit, the 30 one does.
    expect(stripFit([50, 100, 80, 110, 30, 60], 0, 0, 300, 40)).toEqual([true, true, true, false, true, false])
  })
  it("Chart (the first tab) always shows", () => {
    expect(stripFit([500, 20], 0, 0, 100, 40)).toEqual([true, false])
  })
})
