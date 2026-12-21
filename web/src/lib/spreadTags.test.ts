import { describe, expect, it } from "vitest"
import { arrowTo, nameLanes, spaceOut, spreadTags, type TagBox } from "./spreadTags"

const box = (y: number, over: Partial<TagBox> = {}): TagBox => ({ x0: 0, x1: 100, y0: y, y1: y + 18, ...over })
const after = (bs: TagBox[]) => { const d = spreadTags(bs); return bs.map((b, i) => [b.y0 + d[i][1], b.y1 + d[i][1], b.x0 + d[i][0], b.x1 + d[i][0]]) }
const clear = (rs: number[][]) => rs.every((a, i) => rs.every((b, j) => i === j || a[1] <= b[0] || b[1] <= a[0] || a[3] <= b[2] || b[3] <= a[2]))

describe("spreadTags", () => {
  it("leaves tags that do not touch where they are", () => { expect(spreadTags([box(0), box(40), box(0, { x0: 200, x1: 300 })])).toEqual([[0, 0], [0, 0], [0, 0]]) })
  it("separates the Composite's four prices drawn within 6 px, in price order", () => {
    const r = after([box(100), box(102), box(104), box(106)])
    expect(clear(r)).toBe(true)
  })
  it("never moves a fixed tag and keeps clear of it", () => {
    const bs = [box(50, { fixed: true }), box(52)]
    expect(spreadTags(bs)[0]).toEqual([0, 0]); expect(clear(after(bs))).toBe(true)
  })
  it("stays inside its own row", () => {
    const bs = [box(80, { lo: 0, hi: 100 }), box(81, { lo: 0, hi: 100 })]
    for (const [a, b] of after(bs)) { expect(a).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(100) }
    expect(clear(after(bs))).toBe(true)
  })
  it("leaves a tag in place when its row has no room", () => {
    expect(spreadTags([box(0, { lo: 0, hi: 20, kind: "scale" }), box(1, { lo: 0, hi: 20, kind: "scale" })])).toEqual([[0, 0], [0, 0]])
  })
  it("slides a price line's name along the line, not away from its price", () => {
    const [, [dx, dy]] = spreadTags([box(50, { fixed: true }), box(52, { kind: "level", left: 0, right: 900 })])
    expect(dy).toBe(0); expect(dx).toBeGreaterThan(0)
  })
  it("brings a tag that hangs out of the plot back in", () => {
    expect(spreadTags([box(190, { lo: 0, hi: 200 })])[0]).not.toEqual([0, 0])
  })
  it("keeps price-scale tags on the scale", () => {
    const [, [dx, dy]] = spreadTags([box(50, { kind: "scale" }), box(52, { kind: "scale" })])
    expect(Math.abs(dx)).toBe(0); expect(dy).toBeGreaterThan(0)
  })
  it("never leaves the plot's sides", () => {
    const d = spreadTags([box(50, { fixed: true }), box(50, { kind: "level", left: 0, right: 150, lo: 0, hi: 200 })])[1]
    expect(100 + d[0]).toBeLessThanOrEqual(150)
  })
})

describe("spaceOut", () => {
  it("leaves clear names alone, parts a bunch evenly, stays inside", () => {
    expect(spaceOut([50, 100], 20, 300)).toEqual([50, 100])
    expect(spaceOut([100, 100, 100], 20, 300)).toEqual([80, 100, 120])
    expect(spaceOut([2, 3], 20, 300)).toEqual([10, 30])
    expect(spaceOut([299, 300], 20, 300)).toEqual([270, 290])
  })
})

describe("arrowTo", () => {
  const b = { x0: 140, x1: 260, y0: 200, y1: 220 }
  it("goes straight up to a price box", () => { expect(arrowTo(100, 100, { x0: 80, x1: 120, y0: 40, y1: 60 }, false)).toMatch(/^M100,100L100,60M/) })
  it("leaves the bar downwards and bends into the box, on either side", () => {
    expect(arrowTo(100, 100, b, true)).toMatch(/^M100,100L100,196Q100,210 114,210L140,210M/)
    expect(arrowTo(300, 100, b, true)).toMatch(/^M300,100L300,196Q300,210 286,210L260,210M/)
  })
})

describe("nameLanes", () => {
  it("keeps far names on the first line, and puts the earlier of two close ones lower", () => {
    expect(nameLanes([0, 500], 180, 5000)).toEqual([{ left: false, line: 0 }, { left: false, line: 0 }])
    expect(nameLanes([0, 100, 200], 180, 5000).map((p) => p.line)).toEqual([2, 1, 0])
  })
  it("opens to the left at the right edge, the later of two close ones lower", () => {
    expect(nameLanes([800, 900], 180, 1000)).toEqual([{ left: true, line: 0 }, { left: true, line: 1 }])
  })
})
