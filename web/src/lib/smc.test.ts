import { describe, expect, it } from "vitest"
import { changeInState, equalLevels, fairValueGaps, inverseGaps, liquidity, orderBlocks, pointsOfInterest, powerOfThree, premiumDiscount, sessionBoxes,
         structureBreaks, type SmcBar, type SmcPoint } from "./smc"

const T = (i: number) => `2016-05-10T09:${String(30 + i).padStart(2, "0")}:00`
/** open, high, low, close */
const mk = (rows: [number, number, number, number][]): SmcBar[] => rows.map(([o, h, l, c], i) => ({ t: T(i), o, h, l, c }))
const pt = (i: number, price: number, type: "H" | "L"): SmcPoint => ({ t: T(i), price, type })

// up to 110, back to 104, over 110, to 118, back to 112, under 112
const bars = mk([[100, 110, 99, 109], [109, 109, 106.5, 107], [106, 107, 104, 105], [105, 109, 105, 108], [108, 111, 107, 109.5], [109, 114, 108, 113], [113, 118, 112, 117], [117, 117, 113, 114], [114, 115, 112, 113], [113, 114, 110, 111]])
const pts = [pt(0, 110, "H"), pt(2, 104, "L"), pt(6, 118, "H"), pt(8, 112, "L")]

describe("structure", () => {
  const k = structureBreaks(bars, pts)
  it("a close beyond the last high is a BOS; a wick is not", () => {
    expect(k[0]).toEqual({ kind: "BOS", up: true, price: 110, from: 0, at: 5 })       // candle 4 only wicked to 111
  })
  it("a close under the last low of an up trend is a CHoCH, and each point breaks once", () => {
    expect(k.slice(1)).toEqual([{ kind: "CHoCH", up: false, price: 112, from: 8, at: 9 }])
  })
  it("the order block is the last down candle before the move up, until price trades through it", () => {
    const [ob] = orderBlocks(bars, k)
    expect(ob).toEqual({ up: true, top: 107, bottom: 104, from: 2, to: null })
    expect(orderBlocks([...bars, { t: T(10), o: 111, h: 111, l: 103.75, c: 104 }], k)[0].to).toBe(10)
  })
  it("the last opposite candle, not the lowest one; none when the candle before it is bigger", () => {
    const b = mk([[100, 110, 99, 109], [109, 109.5, 107.5, 108], [108, 108.5, 104, 104.5], [104.5, 106, 103.5, 105.5], [105.5, 111, 105, 110.5]])
    const brk = structureBreaks(b, [pt(0, 110, "H"), pt(3, 103.5, "L")])
    expect(orderBlocks(b, brk)).toEqual([{ up: true, top: 108.5, bottom: 104, from: 2, to: null }])   // candle 3 is lowest but closed up
    const wide = b.map((x, i) => (i === 1 ? { ...x, h: 111, l: 103 } : x))
    expect(orderBlocks(wide, structureBreaks(wide, [pt(0, 110, "H"), pt(3, 103.5, "L")]))).toEqual([])
  })
})

describe("fair value gaps", () => {
  const g = mk([[100, 101, 99, 100.5], [100.5, 108, 100, 107.5], [107.5, 109, 104, 108], [108, 108, 103, 104], [104, 104, 100, 101]])
  it("the space the first and third candles leave, until it is filled", () => {
    expect(fairValueGaps(g, false)).toEqual([{ up: true, top: 104, bottom: 101, from: 1, to: 4 }])
  })
  it("auto leaves out a gap whose middle candle is ordinary", () => {
    const even = mk([[100, 101, 99, 101], [101, 102.5, 101, 102], [102, 103, 101.5, 103]])
    expect(fairValueGaps(even, false)).toHaveLength(1)
    expect(fairValueGaps(even, true)).toHaveLength(0)
  })
})

it("equal highs: two in a row within a tenth of the ATR", () => {
  const p = [pt(0, 110, "H"), pt(2, 104, "L"), pt(4, 110.25, "H"), pt(6, 101, "L")]
  expect(equalLevels(p, () => 3).map((e) => [e.high, e.a.price, e.b.price])).toEqual([[true, 110, 110.25]])
  expect(equalLevels(p, () => 2)).toEqual([])
})

it("premium and discount: the ends and middle of the last swing's range, carried on by a new extreme", () => {
  const z = premiumDiscount(bars, pts)!
  expect(z.from).toBe(T(6))
  expect(z.premium).toEqual([117.6, 118])
  expect(z.discount).toEqual([110, 110.4])
  expect(premiumDiscount(bars, [pts[0]])).toBeNull()
})

describe("liquidity", () => {
  it("equal highs are liquidity too, at the higher of the two", () => {
    const eq = [{ high: true, a: pt(0, 110, "H"), b: pt(3, 109.75, "H") }]
    expect(liquidity(bars, [], eq)).toEqual([{ buy: true, price: 110, from: 3, to: 4, sweep: true }])
  })
  it("buy-side above each 10 Leg high, sell-side below each low, until a candle trades through", () => {
    const l = liquidity(bars, pts)
    expect(l.find((x) => x.from === 0)).toEqual({ buy: true, price: 110, from: 0, to: 4, sweep: true })   // wick to 111, closed 109.5: a sweep
    expect(l.find((x) => x.from === 2)).toEqual({ buy: false, price: 104, from: 2, to: null, sweep: false })
    expect(l.find((x) => x.from === 8)).toEqual({ buy: false, price: 112, from: 8, to: 9, sweep: false })  // closed 111: through, not a sweep
  })
})

describe("inverse fair value gaps", () => {
  it("a close through the far side flips the gap; a close back through the other side ends it", () => {
    const g = mk([[100, 101, 99, 100.5], [100.5, 108, 100, 107.5], [107.5, 109, 104, 108], [108, 108, 102, 102.5], [102.5, 103, 100.5, 100.75], [100.75, 105, 100.75, 104.5]])
    const gaps = fairValueGaps(g, false)
    expect(gaps[0]).toMatchObject({ up: true, top: 104, bottom: 101 })
    expect(inverseGaps(g, gaps)).toEqual([
      { up: false, top: 104, bottom: 101, from: 4, to: 5 },    // candle 3 closed 102.5: inside, not through
      { up: true, top: 104, bottom: 103, from: 5, to: null }])  // the down gap candles 2-4 left, closed through by candle 5
  })
})

describe("change in state of delivery", () => {
  it("the open of the down run into a low; the first close back above it", () => {
    const b = mk([[110, 111, 109, 110.5], [110.5, 110.5, 107, 107.5], [107.5, 108, 105, 105.5], [105.5, 106, 103, 103.5], [103.5, 106, 103.25, 105.75], [105.75, 111, 105.5, 110.75]])
    expect(changeInState(b, [pt(3, 103, "L")])).toEqual([{ up: true, price: 110.5, from: 1, at: 5 }])
  })
  it("no CISD when price makes a lower low first", () => {
    const b = mk([[110, 111, 109, 110.5], [110.5, 110.5, 107, 107.5], [107.5, 108, 103, 103.5], [103.5, 104, 101, 102], [102, 112, 102, 111]])
    expect(changeInState(b, [pt(2, 103, "L")])).toEqual([])
  })
})

describe("sessions (Eastern time)", () => {
  const at = (iso: string, h: number, l: number): SmcBar => ({ t: iso, o: l, h, l, c: h })
  const day = [at("2024-03-04T19:00:00", 5100, 5095), at("2024-03-04T20:00:00", 5105, 5098), at("2024-03-04T23:00:00", 5110, 5100),
               at("2024-03-05T01:00:00", 5112, 5101), at("2024-03-05T02:00:00", 5115, 5104), at("2024-03-05T04:00:00", 5108, 5096),
               at("2024-03-05T08:00:00", 5100, 5094), at("2024-03-05T09:00:00", 5099, 5090), at("2024-03-05T10:00:00", 5093, 5085), at("2024-03-05T12:00:00", 5090, 5080)]
  it("Asia 8 PM to midnight, London 2 to 5 AM, New York 8:30 to 11 AM: each one's high and low", () => {
    expect(sessionBoxes(day, 0).map((s) => [s.name, s.from, s.to, s.high, s.low])).toEqual([
      ["Asia", 1, 2, 5110, 5098], ["London", 4, 5, 5115, 5096], ["New York", 7, 8, 5099, 5085]])
  })
  it("a chart shown in Central time still finds the Eastern sessions", () => {
    const ct = day.map((b) => ({ ...b, t: b.t.replace(/T(\d\d)/, (_, h) => `T${String((+h + 23) % 24).padStart(2, "0")}`) }))
    expect(sessionBoxes(ct, -60).map((s) => s.name)).toEqual(["Asia", "London", "New York"])
  })
  it("power of 3: the Asia range, the side taken first, then a close through the other side", () => {
    expect(powerOfThree(day, 0)).toEqual([{ asia: expect.objectContaining({ name: "Asia", from: 1, to: 2 }), manipulation: { at: 4, up: true, price: 5115 }, distribution: { at: 8 } }])
  })
})

describe("points of interest", () => {
  it("the nearest open block or gap in discount below price, and in premium above it", () => {
    const zones = { from: T(0), premium: [118, 120], equilibrium: [109.5, 110.5], discount: [100, 102] } as const
    const blocks = [{ up: true, top: 104, bottom: 102, from: 1, to: null }, { up: true, top: 108, bottom: 106, from: 3, to: null }, { up: true, top: 103, bottom: 101, from: 2, to: 5 }]
    const gaps = [{ up: false, top: 116, bottom: 114, from: 4, to: null }, { up: false, top: 109, bottom: 107.5, from: 6, to: null }]
    expect(pointsOfInterest(blocks, gaps, { ...zones, premium: [...zones.premium], equilibrium: [...zones.equilibrium], discount: [...zones.discount] }, 112))
      .toEqual([{ up: true, top: 108, bottom: 106, from: 3, kind: "OB" }, { up: false, top: 116, bottom: 114, from: 4, kind: "FVG" }])
  })
})
