// The session-anchored Volume Profile rects and level lines are positioned
// with xref "x", so they carry the same timestamp-convention hazard as the
// candlestick trace: a UTC-serialized boundary slides the whole per-session
// profile off the axis by the browser's UTC offset.
//
// Latent in practice because these shapes only draw when time-per-profile is
// DAY or WEEK; the default CHART mode uses the right-hand bar overlay.

import { describe, it, expect } from "vitest"
import { buildSessionProfileShapes, sessionValueLabels } from "@/lib/volumeProfileShapes"
import type { ProfileSlice } from "@/lib/volumeProfile"
import { toNaiveString } from "@/lib/isoTime"
import { defaultPlotStyles } from "@/lib/vpPlotStyles"

const ALL_ON = { poc: true, vah: true, val: true, profileHigh: true, profileLow: true }
const ALL_OFF = { poc: false, vah: false, val: false, profileHigh: false, profileLow: false }

function slice(startT: string, endT: string): ProfileSlice {
  return {
    startT,
    endT,
    profile: {
      prices: [4500, 4510, 4520],
      volumes: [10, 40, 20],
      poc: 4510, val: 4500, vah: 4520, binSize: 10,
    },
  }
}

const naiveSlices = () => [
  slice("2026-08-10T09:30:00", "2026-08-10T16:00:00"),
  slice("2026-08-11T09:30:00", "2026-08-11T16:00:00"),
]

/** Every x coordinate present on the returned shapes. */
function xs(shapes: ReturnType<typeof buildSessionProfileShapes>): string[] {
  return shapes.flatMap((s) => [s.x0, s.x1].filter((v): v is string => typeof v === "string"))
}

describe("buildSessionProfileShapes", () => {
  it("returns nothing without slices", () => {
    expect(buildSessionProfileShapes([], 50, ALL_ON)).toEqual([])
  })

  it("emits a rect per non-empty bin plus the enabled levels", () => {
    const shapes = buildSessionProfileShapes([slice("2026-08-10T09:30:00",
      "2026-08-10T16:00:00")], 50, ALL_ON)
    expect(shapes.filter((s) => s.type === "rect")).toHaveLength(3)
    expect(shapes.filter((s) => s.type === "line")).toHaveLength(5)
  })

  it("omits level lines that are toggled off", () => {
    const shapes = buildSessionProfileShapes([slice("2026-08-10T09:30:00",
      "2026-08-10T16:00:00")], 50, ALL_OFF)
    expect(shapes.filter((s) => s.type === "line")).toHaveLength(0)
  })

  it("THE BUG: naive slice boundaries produce naive shape coordinates", () => {
    for (const x of xs(buildSessionProfileShapes(naiveSlices(), 50, ALL_ON))) {
      expect(x).not.toMatch(/Z$/)
      expect(x).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
    }
  })

  it("THE BUG: every shape stays inside its own session's span", () => {
    // A UTC-shifted boundary drags the profile hours away from the session it
    // describes -- off-axis entirely on a machine with a large UTC offset.
    const slices = naiveSlices()
    const shapes = buildSessionProfileShapes(slices, 50, ALL_ON)
    const lo = Date.parse(slices[0].startT)
    const hi = Date.parse(slices[slices.length - 1].endT)
    for (const x of xs(shapes)) {
      expect(Date.parse(x)).toBeGreaterThanOrEqual(lo)
      expect(Date.parse(x)).toBeLessThanOrEqual(hi)
    }
  })

  it("each profile starts exactly at its own session start", () => {
    const slices = naiveSlices()
    const shapes = buildSessionProfileShapes(slices, 50, ALL_ON)
    const starts = new Set(shapes.map((s) => s.x0 as string))
    expect(starts).toEqual(new Set([slices[0].startT, slices[1].startT]))
  })

  it("level lines span the full session, rects only a fraction of it", () => {
    const s = slice("2026-08-10T09:30:00", "2026-08-10T16:00:00")
    const shapes = buildSessionProfileShapes([s], 50, ALL_ON)
    const span = Date.parse(s.endT) - Date.parse(s.startT)
    for (const line of shapes.filter((x) => x.type === "line")) {
      expect(Date.parse(line.x1 as string) - Date.parse(line.x0 as string)).toBe(span)
    }
    for (const rect of shapes.filter((x) => x.type === "rect")) {
      const w = Date.parse(rect.x1 as string) - Date.parse(rect.x0 as string)
      expect(w).toBeGreaterThan(0)
      expect(w).toBeLessThanOrEqual(span * 0.9)
    }
  })

  it("Z-suffixed slice boundaries keep that convention", () => {
    const zoned = naiveSlices().map((s) => ({
      ...s,
      startT: new Date(Date.parse(s.startT)).toISOString(),
      endT: new Date(Date.parse(s.endT)).toISOString(),
    }))
    for (const x of xs(buildSessionProfileShapes(zoned, 50, ALL_ON))) {
      expect(x).toMatch(/Z$/)
    }
  })

  it("opacity feeds through to the rect fill", () => {
    const s = [slice("2026-08-10T09:30:00", "2026-08-10T16:00:00")]
    const dim = buildSessionProfileShapes(s, 10, ALL_ON).find((x) => x.type === "rect")
    const bright = buildSessionProfileShapes(s, 90, ALL_ON).find((x) => x.type === "rect")
    const alphaOf = (c: unknown) => Number(String(c).match(/,([\d.]+)\)$/)?.[1] ?? 0)
    expect(alphaOf(bright?.fillcolor)).toBeGreaterThan(alphaOf(dim?.fillcolor))
  })

  it("uses toNaiveString's exact format for naive input", () => {
    const s = [slice("2026-08-10T09:30:00", "2026-08-10T16:00:00")]
    const first = buildSessionProfileShapes(s, 50, ALL_ON)[0]
    expect(first.x0).toBe(toNaiveString(Date.parse("2026-08-10T09:30:00")))
  })
})

describe("per-plot styles on session profiles", () => {
  const one = () => [slice("2026-08-10T09:30:00", "2026-08-10T16:00:00")]
  const lines = (shapes: ReturnType<typeof buildSessionProfileShapes>) => shapes.filter((s) => s.type === "line")

  it("without styles, every level keeps its original colour, dash and 1.1px", () => {
    const got = lines(buildSessionProfileShapes(one(), 50, ALL_ON)).map((l) => l.line)
    expect(got).toEqual([
      { color: "#ffffff", width: 1.1, dash: "solid" },
      { color: "#ff3b30", width: 1.1, dash: "dash" },
      { color: "#2f80ff", width: 1.1, dash: "dash" },
      { color: "#94a3b8", width: 1.1, dash: "dot" },
      { color: "#94a3b8", width: 1.1, dash: "dot" },
    ])
  })

  it("the default styles draw exactly the same lines", () => {
    expect(lines(buildSessionProfileShapes(one(), 50, ALL_ON, defaultPlotStyles())))
      .toEqual(lines(buildSessionProfileShapes(one(), 50, ALL_ON)))
  })

  it("a plot's colour, style and width reach its level", () => {
    const styles = defaultPlotStyles()
    styles.poc = { ...styles.poc, color: "#ff8800", style: "longdash", width: 3 }
    const poc = lines(buildSessionProfileShapes(one(), 50, ALL_ON, styles)).find((l) => l.y0 === 4510)
    expect(poc?.line).toEqual({ color: "#ff8800", width: 3, dash: "longdash" })
  })
})

describe("TradingView look (2026-12-20)", () => {
  const slice = { startT: "2025-01-02T09:30:00", endT: "2025-01-02T10:30:00", up: [3, 10],
                  profile: { prices: [100, 101], volumes: [4, 10], poc: 101, val: 100.5, vah: 101.5, binSize: 1 } }
  const look = { volume: "updown" as const, totalColor: "#38bdf8", upColor: "#00ff00", downColor: "#ff0000", vaUpColor: "#00ff00", vaDownColor: "#ff0000",
                 placement: "right" as const, widthPct: 50, values: true, extend: { poc: true, vah: false, val: false }, extendTo: "2025-01-02T16:00:00" }
  const none = { poc: true, vah: true, val: false, profileHigh: false, profileLow: false }
  it("up/down rows from the right edge, the longest taking half the session", () => {
    const rects = buildSessionProfileShapes([slice], 100, none, undefined, look).filter((s) => s.type === "rect")
    // row 1: 10 up, 0 down -> one piece; row 0: 3 up + 1 down -> two
    expect(rects.length).toBe(3)
    const long = rects.find((r) => r.y0 === 100.5)!
    expect([long.x0, long.x1]).toEqual(["2025-01-02T10:00:00", "2025-01-02T10:30:00"])
  })
  it("Extend POC Right runs the POC to the last candle; VAH keeps to its session", () => {
    const lines = buildSessionProfileShapes([slice], 100, none, undefined, look).filter((s) => s.type === "line")
    expect(lines.find((l) => l.y0 === 101)!.x1).toBe("2025-01-02T16:00:00")
    expect(lines.find((l) => l.y0 === 101.5)!.x1).toBe("2025-01-02T10:30:00")
  })
  it("Values print each row's volume", () => {
    expect(sessionValueLabels([slice], look).map((a) => a.text)).toEqual(["4", "10"])
    expect(sessionValueLabels([slice], { ...look, volume: "delta" }).map((a) => a.text)).toEqual(["2", "10"])
  })
})
