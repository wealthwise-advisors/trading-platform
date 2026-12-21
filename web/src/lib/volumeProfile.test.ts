import { afterAll, describe, expect, it } from "vitest"
// ?raw rather than node:fs: the app build type-checks tests with browser types only.
import goldenJson from "../../../tests/fixtures/volume_profile_golden.json?raw"
import { computeVolumeProfile, computeVolumeProfiles } from "./volumeProfile"

// Shared with tests/test_report_chart_settings.py: the exported report's port
// must reproduce these numbers exactly, and so must this code.
const GOLDEN = JSON.parse(goldenJson)

describe("the numbers the exported report is pinned to", () => {
  it("whole-chart profiles", () => {
    for (const c of GOLDEN.single) {
      expect(computeVolumeProfile(GOLDEN.bars, c.bins, c.valueArea / 100)).toEqual(c.expected)
    }
  })

  it("session profiles", () => {
    for (const c of GOLDEN.multi) {
      const { valueArea = 70, ...opts } = c.options
      expect(computeVolumeProfiles(GOLDEN.bars, { ...opts, valueAreaPct: valueArea / 100 })).toEqual(c.expected)
    }
  })

  it("a week runs from Sunday's evening open to Friday, not Thursday to Wednesday", () => {
    // 1 Jan 1970 was a Thursday, so plain floor(day / 7) cut every week between Wednesday and Thursday (2026-12-22).
    const at = (t: string) => ({ t, h: 2, l: 1, v: 10 })
    const bars = ["2016-05-06T15:00:00", "2016-05-08T18:00:00", "2016-05-09T10:00:00", "2016-05-11T10:00:00", "2016-05-12T10:00:00", "2016-05-13T16:00:00", "2016-05-15T18:00:00"].map(at)
    for (const dayStart of ["midnight", "globex"] as const) {
      expect(computeVolumeProfiles(bars, { timePer: "WEEK", dayStart }).map((s) => [s.startT.slice(0, 10), s.endT.slice(0, 10)]))
        .toEqual([["2016-05-06", "2016-05-06"], ["2016-05-08", "2016-05-13"], ["2016-05-15", "2016-05-15"]])
    }
  })

  it("rounding to the cent", () => {
    for (const [v, d, text] of GOLDEN.fixed) expect(v.toFixed(d)).toBe(text)
  })
})

// The test runner's process environment, typed locally so the browser-only
// build does not need Node's type definitions.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const bar = (t: string) => ({ t, h: 2, l: 1, v: 10 })
const originalTz = env.TZ

afterAll(() => {
  if (originalTz === undefined) delete env.TZ
  else env.TZ = originalTz
})

describe("time per profile: DAY", () => {
  it("files each bar under the date written on it, whatever the viewer's time zone", () => {
    // West of UTC, local evening is already tomorrow in UTC -- where the old
    // grouping, which went through the browser's clock, put these bars.
    env.TZ = "America/New_York"
    const slices = computeVolumeProfiles(
      [bar("2025-01-02T19:30:00"), bar("2025-01-02T20:30:00"), bar("2025-01-02T23:55:00"), bar("2025-01-03T00:05:00")],
      { timePer: "DAY" },
    )
    expect(slices.map((s) => [s.startT, s.endT])).toEqual([
      ["2025-01-02T19:30:00", "2025-01-02T23:55:00"],
      ["2025-01-03T00:05:00", "2025-01-03T00:05:00"],
    ])
  })
})

it("a price on a row's edge goes into the row above it (2026-12-16)", () => {
  for (let ticks = 48; ticks <= 400; ticks++) {
    for (let t = 0; t <= ticks; t++) {
      if ((t * 48) % ticks) continue
      const p = 4500 + t / 4
      const { volumes } = computeVolumeProfile([{ h: 4500 + ticks / 4, l: 4500, v: 48 }, { h: p, l: p, v: 1000 }])
      expect(volumes.indexOf(Math.max(...volumes))).toBe(Math.min((t * 48) / ticks, 47))
    }
  }
})
