import { describe, expect, it } from "vitest"
import { stagePct } from "./RunGauge"

describe("stagePct", () => {
  it("is 0 before a run and 100 when results are in", () => {
    expect(stagePct("idle", 99_999)).toBe(0)
    expect(stagePct("done", 0)).toBe(100)
  })
  it("climbs while running but never claims done", () => {
    expect(stagePct("running", 0)).toBe(0)
    expect(stagePct("running", 3000)).toBeGreaterThan(50)
    expect(stagePct("running", 600_000)).toBeLessThanOrEqual(90)
  })
  it("carries on from 90 while results load, below 100", () => {
    expect(stagePct("loading", 0)).toBe(90)
    expect(stagePct("loading", 600_000)).toBeLessThan(100)
  })
})
