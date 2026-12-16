import { describe, expect, it } from "vitest"
import { newWheelGate, passesWheel } from "./wheelGate"

describe("passesWheel", () => {
  it("a light touchpad brush does not zoom", () => {
    const g = newWheelGate()
    expect([0, 60, 120].map((t) => passesWheel(g, t, 0, 4, false))).toEqual([false, false, false])
  })
  it("a mouse wheel notch zooms at once", () => {
    expect(passesWheel(newWheelGate(), 0, 0, 100, false)).toBe(true)
  })
  it("a deliberate touchpad scroll zooms once it adds up, and keeps zooming in that gesture", () => {
    const g = newWheelGate()
    const out = Array.from({ length: 8 }, (_, k) => passesWheel(g, k * 16, 0, 8, false))
    expect(out).toEqual([false, false, false, false, true, true, true, true])
  })
  it("a new gesture starts from zero again", () => {
    const g = newWheelGate()
    passesWheel(g, 0, 0, 100, false)
    expect(passesWheel(g, 1000, 0, 4, false)).toBe(false)
  })
  it("a pinch zooms and a sideways swipe never does", () => {
    expect(passesWheel(newWheelGate(), 0, 0, 2, true)).toBe(true)
    expect(passesWheel(newWheelGate(), 0, 30, 5, false)).toBe(false)
  })
})
