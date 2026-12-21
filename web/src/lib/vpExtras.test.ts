import { describe, expect, it } from "vitest"
import { computeVolumeProfile, computeVolumeProfiles } from "./volumeProfile"
import { compactVolume, developing, rangeBars, rgba, rowParts, upBuckets, type VpLook, type VpRange } from "./vpExtras"

const b = (t: string, l: number, h: number, v: number, o: number, c: number) => ({ t, l, h, v, o, c })

describe("Up / Down volume per row (TradingView's Volume: Up/Down)", () => {
  const bars = [b("2025-01-02T09:30:00", 100, 104, 40, 100, 103), b("2025-01-02T09:35:00", 102, 106, 60, 105, 102), b("2025-01-02T09:40:00", 101, 103, 20, 101, 101)]
  it("puts a rising (or flat) candle's volume in the up share of the same rows the profile uses", () => {
    const total = computeVolumeProfile(bars, 6).volumes
    const up = upBuckets(bars, 6)
    expect(up.length).toBe(total.length)
    // the up shares are the rising and flat bars only: 40 + 20 of the 120
    expect(up.reduce((a, x) => a + x, 0)).toBeCloseTo(60, 9)
    up.forEach((u, i) => expect(u).toBeLessThanOrEqual(total[i] + 1e-9))
  })
  it("matches a hand count on rows of 1 point", () => {
    // 100-106 in 6 rows; bar 1 (up) covers rows 0-4 (104 sits on row 4's lower edge) at 8 each
    expect(upBuckets([bars[0]], 4)).toEqual([10, 10, 10, 10])
  })
})

describe("days from the Globex open (18:00 ET)", () => {
  const v = (t: string) => b(t, 1, 2, 10, 1, 2)
  const bars = [v("2025-01-02T17:00:00"), v("2025-01-02T18:00:00"), v("2025-01-02T23:55:00"), v("2025-01-03T00:05:00"), v("2025-01-03T09:30:00")]
  it("keeps a whole Globex session together; midnight no longer cuts it", () => {
    const s = computeVolumeProfiles(bars, { timePer: "DAY", dayStart: "globex", etOffsetMin: 0 })
    expect(s.map((x) => [x.startT, x.endT])).toEqual([
      ["2025-01-02T17:00:00", "2025-01-02T17:00:00"],
      ["2025-01-02T18:00:00", "2025-01-03T09:30:00"],
    ])
  })
  it("reads Eastern time when the chart shows another zone (Central: an hour earlier)", () => {
    // 17:00 CT is 18:00 ET: the session starts there.
    const s = computeVolumeProfiles([v("2025-01-02T16:59:00"), v("2025-01-02T17:00:00"), v("2025-01-02T23:30:00")], { timePer: "DAY", dayStart: "globex", etOffsetMin: -60 })
    expect(s.map((x) => x.startT)).toEqual(["2025-01-02T16:59:00", "2025-01-02T17:00:00"])
    expect(s[1].endT).toBe("2025-01-02T23:30:00")
  })
  it("midnight is still the default, as before", () => {
    expect(computeVolumeProfiles(bars, { timePer: "DAY" }).length).toBe(2)
    expect(computeVolumeProfiles(bars, { timePer: "DAY" })[0].endT).toBe("2025-01-02T23:55:00")
  })
  it("asks for the up share only when wanted, so the golden profiles stay byte-identical", () => {
    expect("up" in computeVolumeProfiles(bars, { timePer: "DAY" })[0]).toBe(false)
    expect(computeVolumeProfiles(bars, { timePer: "DAY", withUp: true })[0].up?.length).toBeGreaterThan(0)
  })
})

const LOOK: VpLook = { volume: "total", totalColor: "#38bdf8", upColor: "#00ff00", downColor: "#ff0000", vaUpColor: "#008800", vaDownColor: "#880000",
                       placement: "auto", widthPct: 90, values: false, extend: { poc: false, vah: false, val: false } }
describe("row colours", () => {
  const prices = [1, 2, 3], vols = [10, 20, 6], up = [4, 15, 6]
  it("total: one piece, brighter inside the value area -- the colours the chart always used", () => {
    const r = rowParts(prices, vols, 2, 2, undefined, LOOK, 50)
    expect(r[1]).toEqual([{ len: 20, color: "rgba(56,189,248,0.340)" }])
    expect(r[0]).toEqual([{ len: 10, color: "rgba(56,189,248,0.130)" }])
  })
  it("up/down: the up share then the down share, value-area colours inside it", () => {
    const r = rowParts(prices, vols, 2, 2, up, { ...LOOK, volume: "updown" }, 100)
    expect(r[0]).toEqual([{ len: 4, color: rgba("#00ff00", 0.26) }, { len: 6, color: rgba("#ff0000", 0.26) }])
    expect(r[1].map((p) => p.color)).toEqual([rgba("#008800", 0.68), rgba("#880000", 0.68)])
  })
  it("delta: the difference, coloured by who won the row", () => {
    const r = rowParts(prices, vols, null, null, up, { ...LOOK, volume: "delta" }, 100)
    expect(r.map((x) => x[0].len)).toEqual([2, 10, 6])
    expect(r[0][0].color).toBe(rgba("#ff0000", 0.26))
    expect(r[1][0].color).toBe(rgba("#00ff00", 0.26))
  })
  it("prints volumes the TradingView way", () => {
    expect([12, 1234, 2_500_000, -1500].map(compactVolume)).toEqual(["12", "1.2K", "2.50M", "-1.5K"])
  })
})

describe("developing POC / VA", () => {
  const bars = [b("2025-01-02T09:30:00", 100, 101, 50, 100, 101), b("2025-01-02T09:35:00", 101, 104, 10, 101, 104), b("2025-01-02T09:40:00", 103, 104, 200, 104, 103)]
  it("moves as the session builds and ends on the finished profile's levels", () => {
    const d = developing(bars, 8, 0.7, computeVolumeProfile)
    const done = computeVolumeProfile(bars, 8, 0.7)
    expect(d.map((x) => x.t)).toEqual(bars.map((x) => x.t))
    expect(d[2]).toEqual({ t: bars[2].t, poc: done.poc, vah: done.vah, val: done.val })
    expect(d[0].poc).toBeLessThan(d[2].poc!)       // the heavy 103-104 bar pulls the POC up at the end
  })
})

describe("which candles the whole-chart profile is built from", () => {
  const mk = (t: string, h: number, l: number, v = 10) => ({ t, h, l, v })
  const bars = [mk("2016-05-06T15:00:00", 105, 100, 99), mk("2016-05-08T18:00:00", 103, 101), mk("2016-05-09T10:00:00", 109, 104), mk("2016-05-09T18:00:00", 104, 90), mk("2016-05-10T10:00:00", 102, 95)]
  const got = (r: Partial<VpRange>, view: { start: number; end: number } | null = null, off = 0) => rangeBars(bars, { range: "all", from: "", to: "", anchor: "session", ...r }, view, off).map((b) => b.t.slice(5, 13))
  const ms = (t: string) => new Date(t).getTime()
  it("all of them, or only the ones on screen", () => {
    expect(got({})).toHaveLength(5)
    expect(got({ range: "visible" }, { start: ms("2016-05-08T00:00:00"), end: ms("2016-05-09T12:00:00") })).toEqual(["05-08T18", "05-09T10"])
    expect(got({ range: "visible" })).toHaveLength(5)
  })
  it("a fixed range, both ends included and either end left open; typed in Eastern, whatever the chart's zone", () => {
    expect(got({ range: "fixed", from: "2016-05-08T18:00", to: "2016-05-09T18:00" })).toEqual(["05-08T18", "05-09T10", "05-09T18"])
    expect(got({ range: "fixed", from: "2016-05-09T18:00" })).toEqual(["05-09T18", "05-10T10"])
    expect(got({ range: "fixed", from: "2016-05-09T19:00" }, null, -60)).toEqual(["05-09T18", "05-10T10"])
  })
  it("anchored: from the newest session, the newest week, the highest high, the lowest low or the most volume, to the last candle", () => {
    expect(got({ range: "anchored", anchor: "session" })).toEqual(["05-09T18", "05-10T10"])
    expect(got({ range: "anchored", anchor: "week" })).toHaveLength(4)
    expect(got({ range: "anchored", anchor: "high" })).toEqual(["05-09T10", "05-09T18", "05-10T10"])
    expect(got({ range: "anchored", anchor: "low" })).toEqual(["05-09T18", "05-10T10"])
    expect(got({ range: "anchored", anchor: "volume" })).toHaveLength(5)
  })
})
