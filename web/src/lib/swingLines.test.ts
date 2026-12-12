import { describe, expect, it } from "vitest"
import { joinWithin } from "./swingLines"

const p = (t: string) => ({ t })

describe("each swing line joins only its own level's points (user, 2026-12-12)", () => {
  it("the 3 Leg line joins the 3 Leg points of one 10 Leg leg, never across a 10 Leg point", () => {
    const tenLeg = [p("09:50"), p("09:55"), p("10:05")]
    const threeLeg = [p("09:51"), p("09:52"), p("09:53"), p("09:57"), p("09:59")]
    expect(joinWithin(threeLeg, tenLeg).map((q) => q?.t ?? null))
      .toEqual(["09:51", "09:52", "09:53", null, "09:57", "09:59"])
  })

  it("never touches a coarser point: none of them is in the line", () => {
    const coarse = [p("a"), p("d")]
    const line = joinWithin([p("b"), p("c"), p("e")], coarse)
    expect(line.some((q) => q && coarse.some((c) => c.t === q.t))).toBe(false)
    expect(line.map((q) => q?.t ?? null)).toEqual(["b", "c", null, "e"])
  })

  it("keeps a stretch with one point as a single point", () => {
    expect(joinWithin([p("b")], [p("a"), p("c")]).map((q) => q?.t ?? null)).toEqual(["b"])
  })
})
