import { describe, expect, it } from "vitest"
import { equalLevels, fairValueGaps, orderBlocks, premiumDiscount, structureBreaks, type SmcBar, type SmcPoint } from "./smc"

const T = (i: number) => `2016-05-10T09:${String(30 + i).padStart(2, "0")}:00`
/** open, high, low, close */
const mk = (rows: [number, number, number, number][]): SmcBar[] => rows.map(([o, h, l, c], i) => ({ t: T(i), o, h, l, c }))
const pt = (i: number, price: number, type: "H" | "L"): SmcPoint => ({ t: T(i), price, type })

// up to 110, back to 104, over 110, to 118, back to 112, under 112
const bars = mk([[100, 110, 99, 109], [109, 109, 105, 106], [106, 107, 104, 105], [105, 109, 105, 108], [108, 111, 107, 109.5], [109, 114, 108, 113], [113, 118, 112, 117], [117, 117, 113, 114], [114, 115, 112, 113], [113, 114, 110, 111]])
const pts = [pt(0, 110, "H"), pt(2, 104, "L"), pt(6, 118, "H"), pt(8, 112, "L")]

describe("structure", () => {
  const k = structureBreaks(bars, pts)
  it("a close beyond the last high is a BOS; a wick is not", () => {
    expect(k[0]).toEqual({ kind: "BOS", up: true, price: 110, from: 0, at: 5 })       // candle 4 only wicked to 111
  })
  it("a close under the last low of an up trend is a CHoCH, and each point breaks once", () => {
    expect(k.slice(1)).toEqual([{ kind: "CHoCH", up: false, price: 112, from: 8, at: 9 }])
  })
  it("the order block is the lowest candle before the break up, until price trades through it", () => {
    const [ob] = orderBlocks(bars, k)
    expect(ob).toEqual({ up: true, top: 107, bottom: 104, from: 2, to: null })
    expect(orderBlocks([...bars, { t: T(10), o: 111, h: 111, l: 103.75, c: 104 }], k)[0].to).toBe(10)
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
