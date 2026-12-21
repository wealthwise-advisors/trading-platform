// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { compositeOptions, useStudySettings } from "@/store/studySettingsStore"
import { CompositeSettings } from "./CompositeSettings"

afterEach(cleanup)
beforeEach(() => useStudySettings.getState().resetAll())
const panel = () => screen.getByRole("tabpanel")
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }))
const saved = () => compositeOptions(useStudySettings.getState().s.composite)

describe("CompositeSettings", () => {
  it("has a tab for every part, the standard formula behind its ⓘ and never as a box", () => {
    render(<CompositeSettings />)
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Macro", "Meso", "Micro", "Global", "Zones", "Style", "Visibility"])
    for (const [name, dot, formula] of [["Macro", "Macro POC", "= (POC 1h + POC 45m + POC 30m) ÷ 3"],
      ["Global", "Global POC", "= 50% × Macro POC + 35% × Meso POC + 15% × Micro POC"], ["Zones", "ε", "= 0.20 × ATR(14) of 15m"]]) {
      tab(name)
      expect(panel().textContent).not.toContain(formula)
      fireEvent.click(screen.getByRole("button", { name: `About ${dot}` }))
      expect(screen.getByRole("dialog", { name: dot }).textContent).toContain(formula)
      expect(panel().querySelectorAll("input[type=number]")).toHaveLength(0)
    }
  })
  it("POC, VAH and VAL each have an ⓘ that says what it is with only its own formula", () => {
    render(<CompositeSettings />)
    for (const name of ["Macro", "Meso", "Micro", "Global"]) {
      tab(name)
      for (const l of ["POC", "VAH", "VAL"]) {
        fireEvent.click(screen.getByRole("button", { name: `About ${name} ${l}` }))
        const text = screen.getByRole("dialog", { name: `${name} ${l}` }).textContent!
        expect(text).toContain({ POC: "Point of Control", VAH: "Value Area High", VAL: "Value Area Low" }[l])
        const formula = text.slice(text.indexOf("="))
        for (const other of ["POC", "VAH", "VAL"]) expect(formula.includes(other)).toBe(other === l)
        fireEvent.click(screen.getByRole("button", { name: `About ${name} ${l}` }))
      }
    }
  })
  it("a timeframe taken out changes the formula at once and the chart after Ok, but a group keeps its last one", () => {
    render(<CompositeSettings />)
    fireEvent.click(screen.getByRole("button", { name: "About Macro POC" }))
    fireEvent.click(screen.getByRole("button", { name: "30m" }))
    expect(panel().textContent).toContain("(POC 1h + POC 45m) ÷ 2")
    expect(saved().groups.macro).toEqual(["1h", "45m", "30m"])
    fireEvent.click(screen.getByRole("button", { name: "45m" }))
    expect((screen.getByRole("button", { name: "1h" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(saved().groups.macro).toEqual(["1h"])
  })
})
