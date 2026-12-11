import { describe, expect, it } from "vitest"
import { DONE_MS, stagePct } from "./RunGauge"

describe("stagePct", () => {
  it("is 0 before a run", () => {
    expect(stagePct("idle", 99_999)).toBe(0)
  })
  it("climbs while running but never claims done", () => {
    expect(stagePct("running", 0)).toBe(0)
    expect(stagePct("running", 3000)).toBeGreaterThan(50)
    expect(stagePct("running", 600_000)).toBeLessThanOrEqual(90)
  })
  it("carries on from where it was while results load, below 100", () => {
    expect(stagePct("loading", 0, 62)).toBe(62)          // no jump from 62 to 90
    expect(stagePct("loading", 1000, 62)).toBeGreaterThan(62)
    expect(stagePct("loading", 600_000, 62)).toBeLessThan(100)
  })
  it("counts up to 100 when results are in, instead of jumping", () => {
    expect(stagePct("done", 0, 90)).toBe(90)
    const mid = stagePct("done", DONE_MS / 2, 90)
    expect(mid).toBeGreaterThan(90)
    expect(mid).toBeLessThan(100)
    expect(stagePct("done", DONE_MS, 90)).toBe(100)
    expect(stagePct("done", DONE_MS * 3, 90)).toBe(100)
  })
})
