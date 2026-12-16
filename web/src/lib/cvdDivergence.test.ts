import { describe, expect, it } from "vitest"
import { alsoOnTimeframes, divergenceRows, cvdBoxLines, deltaBoxLines, pointPlace, compactSigned, cvdDivergences, divergencesByLevel, everyTurn, divergenceAt, divergenceLines, cvdMarks, cvdSession, cvdSessions, cvdSessionStarts, cvdSummary, deltaSummary, deltaAndCvd, deltaBarText, higherTimeframeMinutes, higherTrend, orderFlowNow, pickDeltaLabels, trendWords } from "./cvdDivergence"
import type { ZigZagPoint } from "./types"

const pt = (t: string, price: number, type: "H" | "L"): ZigZagPoint =>
  ({ t, price, type, swing: 1, sub: 0, label: "1" })

// Five bars; the swing points sit on bars 1 and 3.
const T = ["2026-11-24T10:10:00", "2026-11-24T10:15:00", "2026-11-24T10:30:00", "2026-11-24T10:45:00", "2026-11-24T10:50:00"]
const AVG = [600, 600, 600, 600, 600]

describe("cvdDivergences — sir's four kinds", () => {
  it("his example: higher low in price, lower low in CVD -> Hidden Bullish, strength 3.75 (strong)", () => {
    // Swing Low 1: 7,210.00, CVD +1,400. Swing Low 2: 7,214.50, CVD -850.
    const cvd = [0, 1400, 0, -850, 0]
    const [d] = cvdDivergences([pt(T[1], 7210, "L"), pt(T[3], 7214.5, "L")], T, cvd, AVG)
    expect(d.kind).toBe("Hidden Bullish")
    expect(d.dPrice).toBe(4.5)
    expect(d.dCvd).toBe(-2250)
    expect(d.strength).toBe(3.75)
    expect(d.strong).toBe(true)
  })

  it.each([
    ["L", 7200, 7190, -900, 0, "Regular Bullish"],
    ["H", 7300, 7290, 0, 1200, "Hidden Bearish"],
    ["H", 7300, 7310, 1200, 0, "Regular Bearish"],
  ] as const)("%s %d -> %d with CVD %d -> %d is %s", (type, p1, p2, c1, c2, kind) => {
    const cvd = [0, c1, 0, c2, 0]
    const out = cvdDivergences([pt(T[1], p1, type), pt(T[3], p2, type)], T, cvd, AVG)
    expect(out.map((d) => d.kind)).toEqual([kind])
  })

  it("price and CVD moving the same way is no divergence", () => {
    expect(cvdDivergences([pt(T[1], 7200, "L"), pt(T[3], 7210, "L")], T, [0, 100, 0, 2000, 0], AVG)).toEqual([])
  })

  it("weak ones (strength under 1.5) are skipped, 1.5 to 3 kept but not strong", () => {
    const pts = [pt(T[1], 7210, "L"), pt(T[3], 7214, "L")]
    expect(cvdDivergences(pts, T, [0, 0, 0, -600, 0], AVG)).toEqual([])            // 1.0
    const [mid] = cvdDivergences(pts, T, [0, 0, 0, -1200, 0], AVG)                 // 2.0
    expect(mid.strength).toBe(2)
    expect(mid.strong).toBe(false)
  })

  it("the thresholds come from the settings: minimum strength and 'strong' level", () => {
    const pts = [pt(T[1], 7210, "L"), pt(T[3], 7214, "L")]
    const cvd = [0, 0, 0, -600, 0]                                                   // strength 1.0
    expect(cvdDivergences(pts, T, cvd, AVG, 0, { weakBelow: 0.5 }).map((d) => d.strength)).toEqual([1])
    expect(cvdDivergences(pts, T, cvd, AVG, 0, { weakBelow: 0.5, strongAbove: 0.8 })[0].strong).toBe(true)
  })

  it("two points in different CVD sessions are not compared", () => {
    const t = ["2026-11-24T07:50:00", "2026-11-24T08:10:00"]
    expect(cvdDivergences([pt(t[0], 7210, "L"), pt(t[1], 7214, "L")], t, [3000, -3000], [600, 600])).toEqual([])
  })
})

describe("cvdSession", () => {
  it("6 PM, midnight and 8 AM Eastern start sessions; 4-5 PM stays in the day one", () => {
    expect(cvdSession("2026-11-24T17:59:00")).toBe(cvdSession("2026-11-24T08:00:00"))
    expect(cvdSession("2026-11-24T18:00:00")).not.toBe(cvdSession("2026-11-24T17:59:00"))
    expect(cvdSession("2026-11-25T00:00:00")).not.toBe(cvdSession("2026-11-24T23:59:00"))
    expect(cvdSession("2026-11-24T07:59:00")).not.toBe(cvdSession("2026-11-24T08:00:00"))
  })

  it("a candle labelled before 6 PM but holding it starts the evening count (2026-12-15)", () => {
    expect(cvdSession("2022-01-05T17:40:00", 0, 25)).toBe("2022-01-05 18")
    expect(cvdSession("2022-01-05T17:00:00", 0, 240)).toBe("2022-01-05 18")
    expect(cvdSession("2022-01-05T16:35:00", 0, 25)).toBe("2022-01-05 8")
    expect(cvdSession("2022-01-05T00:00:00", 0, 1440)).toBe("2022-01-05 0")
  })
  it("a 24-hour chart's first candle, labelled before midnight, opens that day's count", () => {
    expect(cvdSessions(["2022-01-05T23:45:00", "2022-01-06T00:20:00", "2022-01-06T00:55:00"])[0]).toBe("2022-01-06 0")
    expect(cvdSessions(["2022-01-05T22:45:00", "2022-01-06T00:15:00", "2022-01-06T01:45:00"], -60)[0]).toBe("2022-01-06 0")
  })
  it("undoes the chart's time zone: 7:00 AM Central is 8:00 AM Eastern", () => {
    expect(cvdSession("2026-11-24T07:00:00", -60)).toBe(cvdSession("2026-11-24T08:00:00"))
  })
})

describe("deltaAndCvd / orderFlowNow — the Market Grid's numbers", () => {
  const bar = (t: string, h: number, l: number, c: number, v: number) => ({ t, o: c, h, l, c, v })

  it("match the server (tests/test_volume_delta.py): 640 / -400 / 0, CVD 640, 240, 240", () => {
    const bars = [bar("2026-11-24T09:30:00", 10, 0, 8.2, 1000), bar("2026-11-24T09:31:00", 10, 0, 1, 500),
                  bar("2026-11-24T09:32:00", 10, 0, 5, 200)]
    const { delta, pct, cvd } = deltaAndCvd(bars)
    expect(delta).toEqual([640, -400, 0])
    expect(pct).toEqual([64, -80, 0])
    expect(cvd).toEqual([640, 240, 240])
  })

  it("takes the server's minute-built Delta when a bar carries one (2026-12-01)", () => {
    const bars = [{ ...bar("2026-11-24T09:30:00", 10, 0, 8.2, 1000), delta: -150 }, bar("2026-11-24T09:35:00", 10, 0, 8.2, 1000)]
    const { delta, pct, cvd } = deltaAndCvd(bars)
    expect(delta).toEqual([-150, 640])
    expect(pct).toEqual([-15, 64])
    expect(cvd).toEqual([-150, 490])
  })

  it("CVD starts again at 8 AM Eastern", () => {
    const { cvd } = deltaAndCvd([bar("2026-11-24T07:59:00", 10, 0, 10, 100), bar("2026-11-24T08:00:00", 10, 0, 10, 50)])
    expect(cvd).toEqual([100, 50])
  })

  it("reports the newest bar and the newest divergence", () => {
    // Lows at 10:00 (7210) and 10:20 (7214.5); heavy selling in between drags CVD down.
    const bars = Array.from({ length: 30 }, (_, i) => {
      const t = `2026-11-24T10:${String(i).padStart(2, "0")}:00`
      return i > 0 && i <= 20 ? bar(t, 7220, 7210, 7210, 400) : bar(t, 7220, 7210, 7215, 400)
    })
    const now = orderFlowNow(bars, [{ t: "2026-11-24T10:00:00", price: 7210, type: "L" as const },
                                    { t: "2026-11-24T10:20:00", price: 7214.5, type: "L" as const }])
    expect(now!.delta).toBe(0)
    expect(now!.divergence?.kind).toBe("Hidden Bullish")
    expect(now!.divergence?.dCvd).toBe(-8000)
  })
})


describe("pickDeltaLabels — the strongest signal bars in view, spaced apart", () => {
  const tMs = [0, 1, 2, 3, 4, 5, 6].map((m) => m * 60_000)
  const delta = [900, 1200, -800, 300, -1500, 1000, 700]
  const pct = [70, 90, -75, 20, -95, 65, 80]
  it("takes the biggest first and skips any too close to one taken", () => {
    // Buying side: 1 (1,200), then 5 (1,000); 0 and 6 are within two minutes of those.
    // Selling side, spaced on its own: 4 (-1,500), then 2 (-800) two minutes away.
    expect([...pickDeltaLabels(tMs, delta, pct, 60, 0, 6 * 60_000, 120_000)].sort()).toEqual([1, 2, 4, 5])
  })
  it("ignores bars under the filter and outside the view", () => {
    expect([...pickDeltaLabels(tMs, delta, pct, 60, 2 * 60_000, 3 * 60_000, 1)]).toEqual([2])
  })
  it("stops at the maximum", () => {
    expect(pickDeltaLabels(tMs, delta, pct, 60, 0, 6 * 60_000, 1, 2).size).toBe(2)
  })
})

describe("deltaBarText — numbers only on bars past the filter", () => {
  it("names the winning side and its share of the candle's contracts past ±60%", () => {
    // Delta % +72 = buyers 86 %, sellers 14 % of the candle's contracts.
    expect(deltaBarText(1240, 72, 60)).toBe("Buyers<br>86%")
    expect(deltaBarText(-980, -100, 60)).toBe("Sellers<br>100%")
    expect(deltaBarText(500, 61, 60)).toBe("Buyers<br>81%")
  })
  it("leaves bars at or under the filter blank", () => {
    expect(deltaBarText(300, 60, 60)).toBe("")
    expect(deltaBarText(-50, -12, 60)).toBe("")
    expect(deltaBarText(null, null, 60)).toBe("")
  })
})

describe("higherTrend / trendWords — the higher timeframe's say on a divergence", () => {
  // 1-minute closes rising for 2 hours, then falling for 2 hours.
  const bars = Array.from({ length: 240 }, (_, i) => ({
    t: new Date(Date.UTC(2026, 10, 24, 14, i)).toISOString().slice(0, 19), c: i < 120 ? 100 + i : 220 - (i - 120),
  }))
  it("picks the next timeframe up", () => {
    expect(higherTimeframeMinutes(1)).toBe(5)
    expect(higherTimeframeMinutes(5)).toBe(15)
    expect(higherTimeframeMinutes(60)).toBe(240)
    expect(higherTimeframeMinutes(7)).toBeNull()
  })
  it("reads up in the rise and down well into the fall, from completed 5m candles only", () => {
    const [early, rise, fall] = higherTrend(bars, 5, [bars[30].t, bars[115].t, bars[235].t])
    expect(early).toBeNull()                               // fewer than 20 completed 5m candles
    expect(rise).toBe("up")
    expect(fall).toBe("down")
  })
  it("says whether the trend agrees", () => {
    expect(trendWords("Regular Bearish", "down", 5)).toBe("5m trend down, agrees")
    expect(trendWords("Regular Bullish", "down", 1440)).toBe("Daily trend down, against it")
    expect(trendWords("Hidden Bullish", null, 15)).toBe("")
  })
})

describe("cvdMarks — the CVD row in words", () => {
  const tMs = Array.from({ length: 14 }, (_, i) => i * 60_000)
  //            0    1     2     3     4    5   6    7    8    9   10   11   12  13
  const cvd = [-50, -900, -1800, -700, -100, 5, -20, 300, 900, 2000, 45100, 3000, 800, 600]
  it("names the peak and the low, and where buyers took over for good", () => {
    expect(cvdMarks(tMs, cvd, 0, 13 * 60_000, 60_000).map((m) => [m.i, m.text])).toEqual([
      [10, "Peak +45.1K"], [2, "Low −1.8K"], [7, "Buyers took over"],
    ])
  })
  it("ignores a cross that does not hold (5 then -20)", () => {
    expect(cvdMarks(tMs, cvd, 0, 13 * 60_000, 60_000).some((m) => m.i === 5)).toBe(false)
  })
  it("no peak while CVD stays below zero, no low while above", () => {
    expect(cvdMarks(tMs, [-5, -10, -3], 0, 2 * 60_000, 1).map((m) => m.kind)).toEqual(["low"])
    expect(cvdMarks(tMs, [5, 10, 3], 0, 2 * 60_000, 1).map((m) => m.kind)).toEqual(["peak"])
  })
  it("short figures", () => {
    expect([compactSigned(45120), compactSigned(-18430), compactSigned(640), compactSigned(2000)]).toEqual(["+45.1K", "−18.4K", "+640", "+2K"])
  })
})

describe("the row summaries and session starts", () => {
  it("Delta: buyers' and sellers' share and the net", () => {
    // 1,000 contracts at +600 (800 buyers), 1,000 at -200 (400 buyers): 1,200 / 2,000 = 60 %.
    expect(deltaSummary([0, 1], [600, -200], [1000, 1000])).toBe("On screen: Buyers 60% · Sellers 40% · Net +400")
    expect(deltaSummary([], [], [])).toBe("")
  })
  it("CVD: where it stands since its session began", () => {
    expect(cvdSummary(["2026-11-24T10:00:00", "2026-11-24T10:01:00"], [100, 27_300])).toBe("Since 8 AM: +27.3K · buyers in control")
    expect(cvdSummary(["2026-11-24T19:00:00"], [-640])).toBe("Since 6 PM: −640 · sellers in control")
  })
  it("finds where CVD starts again", () => {
    const t = ["2026-11-24T07:58:00", "2026-11-24T07:59:00", "2026-11-24T08:00:00", "2026-11-24T08:01:00"]
    const ms = t.map((x) => Date.parse(`${x}Z`))
    expect(cvdSessionStarts(t, ms, ms[0], ms[3])).toEqual([{ i: 2, name: "8 AM" }])
  })
})

describe("divergence box (2026-12-02: which swing, which time, in the Data panel)", () => {
  const mk = (from: string, to: string) => ({
    kind: "Regular Bearish" as const, strength: 3.4, strong: true, dPrice: 12.5, dCvd: -2700,
    from: { t: from, price: 6850, type: "H" as const, label: "2", swing: 1 }, to: { t: to, price: 6862.5, type: "H" as const, label: "3", swing: 2 },
    cvdFrom: 4800, cvdTo: 2100,
  })
  const a = mk("2026-11-24T09:35:00", "2026-11-24T10:20:00")
  const b = mk("2026-11-24T11:00:00", "2026-11-24T11:40:00")

  it("picks the divergence the bar sits in, else the last one before it", () => {
    expect(divergenceAt([a, b], "2026-11-24T10:00:00")).toEqual({ d: a, inside: true })
    expect(divergenceAt([a, b], "2026-11-24T10:40:00")).toEqual({ d: a, inside: false })
    expect(divergenceAt([a, b], "2026-11-24T11:40:00")).toEqual({ d: b, inside: true })
    expect(divergenceAt([a, b], "2026-11-24T09:00:00")).toBeNull()
  })

  it("a point carrying its own count is named by it (1 Leg uses every turn)", () => {
    const d = { ...a, from: { ...a.from, level: "3 Leg", label: "ii" }, to: { ...a.to, level: "1 Leg", label: "b" } }
    const text = divergenceLines(d, "1 Leg", { bars: 9, context: "" }).map((l) => `${l.label}|${l.value}`)
    expect(text).toContain("From point|Swing A · 3 Leg ii (high)")
    expect(text).toContain("To point|Swing B · 1 Leg b (high)")
    expect(text.some((l) => l.startsWith("Higher timeframe"))).toBe(false)
  })

  it("names the swings, the times, price and CVD at both ends, in plain words", () => {
    const lines = divergenceLines(a, "10 Leg", { bars: 9, context: "1h trend down: agrees" })
    const text = lines.map((l) => `${l.label}|${l.value}`)
    expect(text).toContain("From point|Swing A · 10 Leg 2 (high)")
    expect(text).toContain("From time|11/24 9:35 AM")
    expect(text).toContain("To point|Swing B · 10 Leg 3 (high)")
    expect(text).toContain("To time|11/24 10:20 AM")
    expect(text).toContain("Price|6,850.00 → 6,862.50 · higher high")
    expect(text).toContain("CVD|+4.8K → +2.1K · lower high")
    expect(text).toContain("Strength|3.4 · strong")
    expect(text).toContain("Length|9 candles")
    expect(text).toContain("Higher timeframe|1h trend down: agrees")
  })
})

describe("divergences on every timeframe, for 10, 3 and 1 Leg (2026-12-02)", () => {
  it("1 Leg is every turn of the three counts, named by its own count, one per candle", () => {
    const zz = {
      zigzag_10: [pt("2026-11-24T09:35:00", 10, "H")],
      zigzag_3: [pt("2026-11-24T09:35:00", 10, "H"), pt("2026-11-24T09:45:00", 8, "L")],
      zigzag_1: [pt("2026-11-24T09:40:00", 9, "L")],
    }
    const all = everyTurn(zz)
    expect(all.map((p) => `${p.t.slice(11, 16)} ${p.level}`)).toEqual(["09:35 10 Leg", "09:40 1 Leg", "09:45 3 Leg"])
  })

  it("counts each level's divergences and keeps the newest", () => {
    const t = ["2026-11-24T09:30:00", "2026-11-24T09:31:00", "2026-11-24T09:32:00", "2026-11-24T09:33:00"]
    const bars = t.map((x) => ({ t: x, o: 1, h: 1, l: 1, c: 1, v: 10 }))
    const cvd = [0, 50, 0, 20]
    const highs = [pt(t[1], 10, "H"), pt(t[3], 12, "H")]   // higher high, lower CVD: Regular Bearish
    const out = divergencesByLevel(bars, cvd, { zigzag_10: highs, zigzag_3: [], zigzag_1: [] },
                                   { weakBelow: 0, strongAbove: 3, regular: true, hidden: true }, 2)
    expect(out["10"].count).toBe(1)
    expect(out["10"].newest?.kind).toBe("Regular Bearish")
    expect(out["3"].count).toBe(0)
    expect(out["1"].count).toBe(0)   // the same one as 10 Leg: listed once, under 10 Leg
    const noRegular = divergencesByLevel(bars, cvd, { zigzag_10: highs, zigzag_3: [], zigzag_1: [] },
                                         { weakBelow: 0, strongAbove: 3, regular: false, hidden: true }, 2)
    expect(noRegular["10"].count).toBe(0)
  })
})

describe("the same divergence on other timeframes (2026-12-03)", () => {
  const ms = (x: string) => Date.parse(`${x}Z`)
  const span = { fromMs: ms("2026-11-24T10:00:00"), toMs: ms("2026-11-24T10:20:00"), bullish: false }
  it("names the timeframes with a same-direction divergence overlapping it", () => {
    const rows = [
      { tf: "1m", minutes: 1, divs: [{ kind: "Regular Bearish" as const, fromMs: ms("2026-11-24T10:00:00"), toMs: ms("2026-11-24T10:20:00") }] },
      // 5m: its last candle opens 09:55 and runs to 10:00 -- touches, counts
      { tf: "5m", minutes: 5, divs: [{ kind: "Hidden Bearish" as const, fromMs: ms("2026-11-24T09:30:00"), toMs: ms("2026-11-24T09:55:00") }] },
      // 15m: bullish -- the other direction, does not count
      { tf: "15m", minutes: 15, divs: [{ kind: "Regular Bullish" as const, fromMs: ms("2026-11-24T10:00:00"), toMs: ms("2026-11-24T10:15:00") }] },
      // 30m: bearish but over by 09:00
      { tf: "30m", minutes: 30, divs: [{ kind: "Regular Bearish" as const, fromMs: ms("2026-11-24T08:00:00"), toMs: ms("2026-11-24T08:30:00") }] },
    ]
    expect(alsoOnTimeframes(span, rows, "1m")).toEqual(["5m"])
    expect(alsoOnTimeframes({ ...span, bullish: true }, rows, "1m")).toEqual(["15m"])
  })
})

describe("every divergence in words: which count, which points, inside what, when (2026-12-03)", () => {
  const P = (t: string, price: number, type: "H" | "L", label: string, swing = 2): ZigZagPoint => ({ t, price, type, swing, sub: 0, label })
  const zz = {
    zigzag_10: [P("2026-12-01T10:00:00", 100, "L", "4"), P("2026-12-01T12:00:00", 120, "H", "5")],
    zigzag_3: [P("2026-12-01T10:30:00", 110, "H", "ii"), P("2026-12-01T11:00:00", 104, "L", "iii")],
    zigzag_1: [P("2026-12-01T10:40:00", 108, "L", "c")],
  }
  it("names a point by its count and the bigger points it sits between", () => {
    expect(pointPlace(zz.zigzag_10[1], "10 Leg", zz)).toBe("Swing B · 10 Leg 5 (high) 120.00")
    expect(pointPlace(zz.zigzag_3[0], "3 Leg", zz)).toBe("Swing B · 3 Leg ii (high) 110.00, inside 10 Leg 4 – 5")
    expect(pointPlace(zz.zigzag_1[0], "1 Leg", zz)).toBe("Swing B · 1 Leg c (low) 108.00, inside 3 Leg ii – iii")
  })
})

describe("Volume Delta and CVD boxes in words (2026-12-03)", () => {
  it("Volume Delta: each side's share and contracts, and whether the candle is a signal", () => {
    const text = deltaBoxLines(400, 40, 1000, 60).map((l) => `${l.label}|${l.value}`)
    expect(text).toEqual(["Buyers|700 (70%)", "Sellers|300 (30%)", "Strength|not strong (under ±60%)"])
    expect(deltaBoxLines(-900, -90, 1000, 60).map((l) => `${l.label}|${l.value}`).at(-1)).toBe("Strength|strong selling (past −60%)")
    expect(deltaBoxLines(null, null, 1000, 60)).toEqual([])
  })
  it("CVD: since when, who is in control, the last 5 candles, the session's high and low so far", () => {
    const t = ["07:58", "08:00", "08:01", "08:02", "08:03", "08:04", "08:05"].map((x) => `2026-11-24T${x}:00`)
    const cvd = [500, 100, 300, -200, 50, 400, 900]
    const text = cvdBoxLines(t, cvd, 6).map((l) => `${l.label}|${l.value}`)
    expect(text).toEqual(["Counting since|8 AM", "In control|buyers", "Last 5 candles|rising +800", "Session high / low|+900 / −200"])
  })
})

describe("cvdMarks never calls the runner-up the Peak (2026-12-03)", () => {
  it("skips Peak when the real highest bar is in the edge margin", () => {
    const tMs = [0, 1, 2, 3], cvd = [-100, 513, 300, 921]
    expect(cvdMarks(tMs, cvd, 0, 2, 0, 5, [0, 3]).map((m) => m.text)).toEqual(["Low −100"])
    expect(cvdMarks(tMs, cvd, 0, 3, 0, 5, [0, 3]).map((m) => m.text)).toEqual(["Peak +921", "Low −100"])
  })
})

describe("divergenceRows -- the Divergences tab's table (2026-12-03)", () => {
  const P = (t: string, price: number, type: "H" | "L", label: string, swing = 2): ZigZagPoint => ({ t, price, type, swing, sub: 0, label })
  const zz = { zigzag_10: [P("2026-12-01T10:00:00", 100, "L", "4"), P("2026-12-01T12:00:00", 120, "H", "5")],
               zigzag_3: [P("2026-12-01T10:30:00", 110, "H", "ii"), P("2026-12-01T11:40:00", 115, "H", "iv")], zigzag_1: [] }
  const d = (from: ZigZagPoint, to: ZigZagPoint) => ({ kind: "Regular Bearish" as const, from, to, cvdFrom: 900, cvdTo: 400,
                                                       dPrice: to.price - from.price, dCvd: -500, strength: 3.4, strong: true })
  const none = { count: 0, newest: null, all: [] }
  const rows = divergenceRows([
    { tf: "5m", by: { "10": none, "3": { count: 1, newest: null, all: [d(zz.zigzag_3[0], zz.zigzag_3[1])] }, "1": none }, zz },
    { tf: "15m", by: { "10": none, "3": none, "1": none }, zz },
  ], (t) => t.slice(11, 16))
  it("prints the date once when both ends share it", () => {
    const two = divergenceRows([{ tf: "5m", by: { "10": none, "3": { count: 1, newest: null, all: [d(zz.zigzag_3[0], zz.zigzag_3[1])] }, "1": none }, zz }],
                               (t) => (t.endsWith("10:30:00") ? "12/1 10:30 AM" : "12/1 11:40 AM"))
    expect(two[0].time).toBe("12/1 10:30 AM → 11:40 AM")
  })
  it("one row per divergence, in columns", () => {
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      tf: "5m", level: "3 Leg", type: "Bearish", kind: "Regular",
      from: "Swing B · 3 Leg ii (high)", to: "Swing B · 3 Leg iv (high)", inside: "10 Leg 4 – 5",
      time: "10:30 → 11:40", price: "110.00 → 115.00", priceMove: "higher high",
      cvd: "+900 → +400", cvdMove: "lower high", strength: "3.4 strong",
    })
  })
})
