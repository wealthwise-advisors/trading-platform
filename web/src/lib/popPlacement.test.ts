import { describe, expect, it } from "vitest"
import { opensUp } from "./popPlacement"

// 2026-12-03: the ⓘ beside Save on the start console opened down past the console's clipped
// bottom edge -- 10 px of a 109 px panel showed, an empty-looking box.
describe("opensUp -- the ⓘ panel flips above its dot when the room below is cut off", () => {
  const clip = { top: 100, bottom: 760 }
  it("the start-console case: cut off below, room above: up", () => {
    expect(opensUp({ dotTop: 705, dotBottom: 725, panelHeight: 109 }, clip)).toBe(true)
  })
  it("room below: stays down", () => {
    expect(opensUp({ dotTop: 300, dotBottom: 320, panelHeight: 109 }, clip)).toBe(false)
  })
  it("cut off both ways: stays down (the page can scroll to it)", () => {
    expect(opensUp({ dotTop: 150, dotBottom: 170, panelHeight: 700 }, clip)).toBe(false)
  })
})
