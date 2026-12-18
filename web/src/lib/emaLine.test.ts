import { describe, expect, it } from "vitest"
import { emaLine } from "./emaLine"
import { DEFAULT_STUDY_SETTINGS } from "@/store/studySettingsStore"

const bars = [10, 20, 30, 40].map((c) => ({ o: c - 1, h: c + 2, l: c - 2, c }))
const nine = DEFAULT_STUDY_SETTINGS.ema9

describe("emaLine", () => {
  it("default length on closes: the server's own numbers, unchanged", () => {
    expect(emaLine(bars, nine, [1, 2, 3, 4], 9)).toEqual([1, 2, 3, 4])
  })
  it("a new length is worked out here: EMA 3 on closes", () => {
    expect(emaLine(bars, { ...nine, length: 3 }, [1, 2, 3, 4], 9)).toEqual([10, 15, 22.5, 31.25])
  })
  it("another source: high", () => {
    expect(emaLine(bars, { ...nine, length: 1, source: "high" }, undefined, 9)).toEqual([12, 22, 32, 42])
  })
  it("offset moves it right, or left", () => {
    expect(emaLine(bars, { ...nine, offset: 1 }, [1, 2, 3, 4], 9)).toEqual([null, 1, 2, 3])
    expect(emaLine(bars, { ...nine, offset: -1 }, [1, 2, 3, 4], 9)).toEqual([2, 3, 4, null])
  })
  it("an unknown source from an imported file reads as close", () => {
    expect(emaLine(bars, { ...nine, length: 1, source: "x" as never }, undefined, 9)).toEqual([10, 20, 30, 40])
  })
})
