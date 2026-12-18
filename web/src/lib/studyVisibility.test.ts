import { describe, expect, it } from "vitest"
import { DEFAULT_VISIBILITY, intervalUnit, readVisibility, visibleOn } from "./studyVisibility"

describe("intervalUnit", () => {
  it("reads the chart's intervals", () => {
    expect(["1m", "15m", "1h", "4h", "1d", "1w", "1mo", "1D"].map(intervalUnit)).toEqual(
      [["minutes", 1], ["minutes", 15], ["hours", 1], ["hours", 4], ["days", 1], ["weeks", 1], ["months", 1], ["days", 1]])
  })
  it("anything else is not read", () => expect(intervalUnit("tick")).toBeNull())
})

describe("visibleOn", () => {
  it("everywhere by default", () => expect(["1m", "4h", "1d", "1mo", "?"].every((i) => visibleOn(DEFAULT_VISIBILITY, i))).toBe(true))
  it("only minutes 1 to 15: on 5m, not on 30m or 1h", () => {
    const v = { ...DEFAULT_VISIBILITY, minutes: { on: true, min: 1, max: 15 }, hours: { on: false, min: 1, max: 24 } }
    expect(["5m", "15m", "30m", "1h", "1d"].map((i) => visibleOn(v, i))).toEqual([true, true, false, false, true])
  })
})

describe("readVisibility", () => {
  it("keeps good rows and mends bad ones", () => {
    const v = readVisibility({ minutes: { on: false, min: 5, max: 30 }, hours: { on: true, min: 9, max: 2 }, days: "x" })
    expect(v.minutes).toEqual({ on: false, min: 5, max: 30 })
    expect(v.hours).toEqual(DEFAULT_VISIBILITY.hours)
    expect(v.days).toEqual(DEFAULT_VISIBILITY.days)
  })
})
