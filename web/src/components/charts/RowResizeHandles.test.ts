import { describe, expect, it } from "vitest"
import { resizePair } from "./RowResizeHandles"

describe("resizePair", () => {
  it("moves height from the lower row to the upper one, keeping their weight total", () => {
    const [a, b] = resizePair(0.5, 0.25, 400, 200, 100)
    expect(a + b).toBeCloseTo(0.75)
    expect(a / b).toBeCloseTo(500 / 100)
  })
  it("never squeezes a row under the minimum", () => {
    const [a, b] = resizePair(0.5, 0.25, 400, 200, 500, 40)
    expect(b / (a + b)).toBeCloseTo(40 / 600)
    const [c] = resizePair(0.5, 0.25, 400, 200, -900, 40)
    expect(c / 0.75).toBeCloseTo(40 / 600)
  })
})
