import { describe, expect, it, vi } from "vitest"
import { applySet, BUILT_IN_SETS, keysOn, matchesSet } from "./studySets"
import type { StudyGroup, StudyItem } from "./StudiesPanel"

const item = (key: string, checked: boolean, extra: Partial<StudyItem> = {}): StudyItem =>
  ({ key, label: key, aria: key, checked, onChange: vi.fn(), ...extra })

function groups() {
  const a = item("vwap", true), b = item("rsi2", false), c = item("rsi13", true)
  const parent = item("rsi", true, { children: [b, c] })
  const setting = item("range", true, { noSwitch: true })
  const g: StudyGroup[] = [{ title: "x", items: [setting, a, parent] }]
  return { g, a, b, c, parent, setting }
}

describe("study sets", () => {
  it("reads which studies are on, children not parents, settings not at all", () => {
    expect(keysOn(groups().g)).toEqual(["vwap", "rsi13"])
  })
  it("applying a set turns its studies on and every other one off, touching only those that change", () => {
    const { g, a, b, c, parent, setting } = groups()
    applySet(g, ["rsi2", "rsi13"])
    expect(a.onChange).toHaveBeenCalledWith(false)
    expect(b.onChange).toHaveBeenCalledWith(true)
    expect(c.onChange).not.toHaveBeenCalled()
    expect(parent.onChange).not.toHaveBeenCalled()
    expect(setting.onChange).not.toHaveBeenCalled()
  })
  it("knows when the chart is showing exactly a set", () => {
    expect(matchesSet(groups().g, ["rsi13", "vwap"])).toBe(true)
    expect(matchesSet(groups().g, ["vwap"])).toBe(false)
  })
  it("ships One screen, Order flow, Momentum and Candles only", () => {
    expect(BUILT_IN_SETS.map((s) => s.name)).toEqual(["One screen", "Order flow", "Momentum", "Candles only"])
    expect(BUILT_IN_SETS[3].keys).toEqual([])
  })
})
