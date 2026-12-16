import { describe, expect, it } from "vitest"
import {
  numberOffsets, sliceToWindow,
  xWindowMs, followLiveEdge, windowIndices,
  DEFAULT_WINDOW_BARS, DEFAULT_WINDOW_MS, barStepMs, chartRunKey, defaultAggregationSpanMs, defaultWindowMs,
} from "./chartWindow"

const pad = (n: number) => String(n).padStart(2, "0")

/**
 * Session bars from 09:30: `perDay` of them, `minutes` apart, on `days`
 * consecutive calendar days from 5 Jan 2026. Real date arithmetic, so a long
 * run crosses month ends as real data does.
 */
function sessionBars(minutes: number, perDay: number, days: number): string[] {
  const out: string[] = []
  for (let d = 0; d < days; d++) {
    const day = new Date(Date.UTC(2026, 0, 5 + d))
    const date = `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`
    for (let i = 0; i < perDay; i++) {
      const m = 9 * 60 + 30 + i * minutes
      out.push(`${date}T${pad(Math.floor(m / 60))}:${pad(m % 60)}:00`)
    }
  }
  return out
}

describe("barStepMs", () => {
  it("reads the bar size, ignoring the overnight gap", () => {
    expect(barStepMs(sessionBars(5, 78, 2))).toBe(5 * 60_000)
    expect(barStepMs(sessionBars(240, 2, 3))).toBe(240 * 60_000)
  })
})

describe("defaultWindowMs", () => {
  it("stays two hours for every bar size up to 1h, as the chart always opened", () => {
    for (const [minutes, perDay] of [[1, 390], [5, 78], [15, 26], [45, 9], [60, 7]] as const) {
      expect(defaultWindowMs(sessionBars(minutes, perDay, 3))).toBe(DEFAULT_WINDOW_MS)
    }
  })

  it("opens 2h and 4h bars on their last forty bars, gaps included", () => {
    for (const [minutes, perDay] of [[120, 4], [240, 2]] as const) {
      const t = sessionBars(minutes, perDay, 30)
      const expected = new Date(t[t.length - 1]).getTime() - new Date(t[t.length - DEFAULT_WINDOW_BARS]).getTime()
      expect(Number.isFinite(expected)).toBe(true)
      expect(defaultWindowMs(t)).toBe(expected)
      expect(expected).toBeGreaterThan(DEFAULT_WINDOW_MS)
    }
  })

  it("shows everything when there are fewer than forty", () => {
    const t = sessionBars(240, 2, 5)
    expect(defaultWindowMs(t)).toBe(new Date(t[t.length - 1]).getTime() - new Date(t[0]).getTime())
  })

  it("falls back to two hours with too few bars to measure", () => {
    expect(defaultWindowMs([])).toBe(DEFAULT_WINDOW_MS)
    expect(defaultWindowMs(["2026-01-05T09:30:00"])).toBe(DEFAULT_WINDOW_MS)
  })
})

describe("defaultAggregationSpanMs", () => {
  it("is the same two hours as before for every bar size up to 1h", () => {
    for (const [minutes, perDay] of [[1, 390], [5, 78], [45, 9], [60, 7]] as const) {
      expect(defaultAggregationSpanMs(sessionBars(minutes, perDay, 3))).toBe(DEFAULT_WINDOW_MS)
    }
  })

  it("is exactly forty bars for 2h and 4h, not the gap-filled clock span", () => {
    for (const [minutes, perDay] of [[120, 4], [240, 2]] as const) {
      const t = sessionBars(minutes, perDay, 30)
      expect(defaultAggregationSpanMs(t)).toBe(DEFAULT_WINDOW_BARS * minutes * 60_000)
      // The clock window is far wider, because it includes every overnight gap.
      expect(defaultWindowMs(t)).toBeGreaterThan(defaultAggregationSpanMs(t))
    }
  })

  it("counts only the bars there are when there are fewer than forty", () => {
    expect(defaultAggregationSpanMs(sessionBars(240, 2, 5))).toBe(10 * 240 * 60_000)
  })
})

describe("chartRunKey", () => {
  const a = { t: "2026-11-09T09:30:00" }, b = { t: "2026-11-09T09:31:00" }

  it("is unchanged when live bars are added", () => {
    expect(chartRunKey([a, b], "1m")).toBe(chartRunKey([a], "1m"))
  })

  it("changes with the timeframe or the start of the data", () => {
    expect(chartRunKey([a], "1m")).not.toBe(chartRunKey([a], "5m"))
    expect(chartRunKey([a], "1m")).not.toBe(chartRunKey([b], "1m"))
  })

  it("copes with no bars", () => expect(chartRunKey([], "1m")).toBe("1m|"))
})

describe("xWindowMs", () => {
  const t = Array.from({ length: 20 }, (_, i) => `2026-11-11T${String(9 + Math.floor((30 + i * 5) / 60)).padStart(2, "0")}:${String((30 + i * 5) % 60).padStart(2, "0")}:00`)
  const ms = (s: string) => new Date(s).getTime()
  const step = 5 * 60_000

  it("adds right space after the last candle when the view reaches it", () => {
    expect(xWindowMs(t, null, 60 * 60_000, 3)).toEqual([ms(t[19]) - 60 * 60_000, ms(t[19]) + 3 * step])
  })

  it("a view panned into the middle ends exactly where it was left", () => {
    const view = { start: ms(t[2]), end: ms(t[8]) }
    expect(xWindowMs(t, view, 60 * 60_000, 3)).toEqual([ms(t[2]), ms(t[8])])
  })

  it("the space is one bar interval each, not the average gap across a break", () => {
    const withBreak = [...t, "2026-11-12T09:30:00", "2026-11-12T09:35:00"]
    const [, end] = xWindowMs(withBreak, null, 60 * 60_000, 2)!
    expect(end).toBe(ms("2026-11-12T09:35:00") + 2 * step)
  })

  it("a view dragged past the first bar stops there and keeps its width", () => {
    const width = 20 * 60_000
    const view = { start: ms(t[0]) - 3 * 3_600_000, end: ms(t[0]) - 3 * 3_600_000 + width }
    expect(xWindowMs(t, view, 60 * 60_000, 3)).toEqual([ms(t[0]), ms(t[0]) + width])
  })
})

// Sir, 2026-11-24: zoomed in on a live 1m chart, no new candle after 8:49 while the
// server had every minute -- the zoomed view kept its old end, new bars landed off-screen.
describe("followLiveEdge", () => {
  const min = 60_000
  const last = Date.parse("2026-11-24T09:49:00"), next = last + 3 * min

  it("a view that reaches the newest candle slides with new candles, keeping its width", () => {
    expect(followLiveEdge({ start: last - 30 * min, end: last + 5 * min }, last, next))
      .toEqual({ start: next - 30 * min, end: next + 5 * min })
    expect(followLiveEdge({ start: last - 30 * min, end: last }, last, next))
      .toEqual({ start: next - 30 * min, end: next })
  })

  it("a view panned back into the past stays where it was left", () => {
    const past = { start: last - 90 * min, end: last - 40 * min }
    expect(followLiveEdge(past, last, next)).toBe(past)
  })

  it("no hand-set view, or no new candle: nothing changes", () => {
    expect(followLiveEdge(null, last, next)).toBeNull()
    const v = { start: last - 30 * min, end: last }
    expect(followLiveEdge(v, last, last)).toBe(v)
  })
})

// User, 2026-11-27: zoomed in between two 1m candles, Delta / CVD scaled to ±1 and drew
// solid blocks -- nothing was "on screen" to fit. The nearest candles are used instead.
describe("windowIndices", () => {
  const ms = [0, 60_000, 120_000, 180_000]
  it("the bars inside the window", () => {
    expect(windowIndices(ms, 50_000, 130_000)).toEqual([1, 2])
  })
  it("none inside: the nearest bar on each side", () => {
    expect(windowIndices(ms, 70_000, 100_000)).toEqual([1, 2])
  })
  it("past either end: the one bar there is", () => {
    expect(windowIndices(ms, 200_000, 300_000)).toEqual([3])
    expect(windowIndices(ms, -100_000, -50_000)).toEqual([0])
    expect(windowIndices([], 0, 1)).toEqual([])
  })
})

describe("xWindowMs keeps the view's width at the ends of the data (2026-11-30)", () => {
  const t = Array.from({ length: 400 }, (_, i) => new Date(Date.UTC(2026, 10, 26, 14, 30) + i * 60_000).toISOString().slice(0, 19))
  const first = new Date(t[0]).getTime(), last = new Date(t[399]).getTime()
  const hour = 3_600_000
  it("a view dragged past the first bar slides to it, still an hour wide", () => {
    const w = xWindowMs(t, { start: first - 50 * 60_000, end: first + 10 * 60_000 }, 2 * hour, 0)!
    expect(w[0]).toBe(first)
    expect(w[1] - w[0]).toBe(hour)
  })
  it("a view dragged past the last bar slides back, still an hour wide", () => {
    const w = xWindowMs(t, { start: last - 10 * 60_000, end: last + 50 * 60_000 }, 2 * hour, 0)!
    expect(w[1]).toBe(last)
    expect(w[1] - w[0]).toBe(hour)
  })
})

describe("numberOffsets -- a crowded number is moved out, never hidden (2026-12-09, v and ix missing)", () => {
  const box = (x: number, y = 0) => ({ x0: x - 11, x1: x + 11, y0: y - 11, y1: y + 11 })
  it("a number with its own space stays where it is", () => {
    expect(numberOffsets([box(0), box(200)], [], [1, -1], 10)).toEqual([0, 0])
  })
  it("a high on top of another number moves up until it is clear", () => {
    // the drawn circle spans y -11..11; a 22 px circle at y 0 must move up past it: 3 steps of 10 px
    expect(numberOffsets([box(5)], [box(0)], [1], 10)).toEqual([30])
  })
  it("a low moves down, and the numbers moved first are avoided too", () => {
    const offs = numberOffsets([box(0), box(5)], [box(0, 0)], [-1, -1], 10)
    expect(offs[0]).toBe(30)
    expect(offs[1]).toBeGreaterThan(offs[0])
  })
  it("with no free space it is still drawn, at the last step", () => {
    const wall = Array.from({ length: 40 }, (_, n) => box(0, -n * 10))
    expect(numberOffsets([box(0)], wall, [1], 10, 3)).toEqual([30])
  })
})

describe("sliceToWindow -- only the data near the screen goes to Plotly (2026-12-10, drag froze)", () => {
  const xs = Array.from({ length: 1000 }, (_, i) => i * 60_000)
  const tr = { type: "scatter", x: xs, y: xs.map((v) => v / 1000), text: xs.map(String), marker: { size: xs.map(() => 4), color: "red" }, name: "a" }
  it("cuts every per-point array, inside marker too, keeping one point past each edge", () => {
    const [out] = sliceToWindow([tr], [100 * 60_000, 199 * 60_000]) as (typeof tr)[]
    expect(out.x[0]).toBe(99 * 60_000)
    expect(out.x[out.x.length - 1]).toBe(200 * 60_000)
    expect(out.y.length).toBe(out.x.length)
    expect(out.text.length).toBe(out.x.length)
    expect(out.marker.size.length).toBe(out.x.length)
    expect(out.marker.color).toBe("red")
    expect(out.name).toBe("a")
  })
  it("leaves short traces, unsorted traces and no window alone", () => {
    const short = { x: [1, 2, 3], y: [1, 2, 3] }
    const back = { x: [...xs].reverse(), y: xs }
    expect(sliceToWindow([short, back], [0, 10])).toEqual([short, back])
    expect(sliceToWindow([tr], null)[0]).toBe(tr)
  })
  it("works on date strings", () => {
    const s = { x: xs.map((v) => new Date(v).toISOString()), y: xs }
    const [out] = sliceToWindow([s], [new Date(xs[500]).getTime(), new Date(xs[510]).getTime()]) as (typeof s)[]
    expect(out.x.length).toBe(13)
  })
})

describe("sliceToWindow with breaks in a line (2026-12-12)", () => {
  it("keeps a line's points around the window when the line has gaps (null x)", () => {
    // the 3 Leg line breaks (null) at every 10 Leg point; the search went wrong on null and
    // left the yellow line with one point
    const x: (string | null)[] = []
    for (let i = 0; i < 300; i++) { x.push(new Date(Date.UTC(2025, 3, 11, 0, i)).toISOString()); if (i % 3 === 1) x.push(null) }   // the real line: 1 1 0 1 1 0 ...
    const tr = { x, y: x.map((v, i) => (v === null ? null : i)) }
    const win: [number, number] = [Date.UTC(2025, 3, 11, 4, 0), Date.UTC(2025, 3, 11, 5, 0)]   // near the end, as on 11 Apr 2025
    const [out] = sliceToWindow([tr], win) as { x: (string | null)[] }[]
    const kept = new Set(out.x.filter((v): v is string => v !== null))
    // every point of the line inside the window is kept
    const inWin = x.filter((v): v is string => v !== null && new Date(v).getTime() >= win[0] && new Date(v).getTime() <= win[1])
    expect(inWin.length).toBeGreaterThan(0)
    expect(inWin.every((v) => kept.has(v))).toBe(true)
  })
})

describe("barStepMs", () => {
  it("is the candle's length, not the short gap where 35m starts again at 1 AM (2026-12-15)", () => {
    const t = ["2022-01-05T22:35:00", "2022-01-05T23:10:00", "2022-01-05T23:45:00", "2022-01-06T00:20:00", "2022-01-06T00:55:00", "2022-01-06T01:00:00", "2022-01-06T01:35:00"]
    expect(barStepMs(t)).toBe(35 * 60_000)
  })
  it("ignores the night between two RTH days", () => {
    expect(barStepMs(["2022-01-05T09:00:00", "2022-01-05T13:00:00", "2022-01-06T09:00:00"])).toBe(240 * 60_000)
  })
})
