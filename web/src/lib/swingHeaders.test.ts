import { describe, expect, it } from "vitest"
import { swingName, freeTitleLevel, titleWidthPx, type PlacedTitle } from "./swingHeaders"

describe("titleWidthPx", () => {
  it("measures the longest line, ignoring markup", () => {
    const html = '<b>Swing 5</b>  <span style="color:#0f0">▲ BUYERS 63%</span><br>10 Leg Dev (A to C) | 3 Leg Dev (a to k)'
    expect(titleWidthPx(html)).toBeCloseTo("10 Leg Dev (A to C) | 3 Leg Dev (a to k)".length * 6.4 + 10)
  })
})

describe("freeTitleLevel", () => {
  const W = 230

  it("titles far enough apart share the base row", () => {
    const placed: PlacedTitle[] = [{ xPx: 100, widthPx: W, level: 0 }]
    expect(freeTitleLevel(placed, 100 + W + 20, W)).toBe(0)
  })

  it("a title moves up only when it would really overlap", () => {
    const placed: PlacedTitle[] = [{ xPx: 100, widthPx: W, level: 0 }]
    expect(freeTitleLevel(placed, 100 + W - 30, W)).toBe(1)
  })

  it("narrow titles close together still fit on one row", () => {
    const placed: PlacedTitle[] = [{ xPx: 100, widthPx: 60, level: 0 }]
    expect(freeTitleLevel(placed, 180, 60)).toBe(0)
  })

  it("a third row is used only when both lower rows are taken there (2026-11-14)", () => {
    const placed: PlacedTitle[] = [{ xPx: 100, widthPx: W, level: 0 }, { xPx: 110, widthPx: W, level: 1 }]
    expect(freeTitleLevel(placed, 120, W)).toBe(2)
  })

  it("with every row taken it says so (-1): never written over another title (2026-12-10)", () => {
    const placed: PlacedTitle[] = [0, 1, 2, 3].map((level) => ({ xPx: 100, widthPx: W, level }))
    expect(freeTitleLevel(placed, 120, W)).toBe(-1)
    expect(freeTitleLevel(placed, 120, 40, 5)).toBe(4)
  })

  it("the first title always sits on the base row", () => expect(freeTitleLevel([], 50, W)).toBe(0))
})

describe("swingName", () => {
  it("names swings with capital letters", () => {
    expect([1, 2, 3, 26, 27, 28].map(swingName)).toEqual(["A", "B", "C", "Z", "AA", "AB"])
  })
})
