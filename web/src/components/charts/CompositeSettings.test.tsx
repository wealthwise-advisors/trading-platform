// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { compositeOptions, DEFAULT_STUDY_SETTINGS, useStudySettings } from "@/store/studySettingsStore"
import { CompositeSettings } from "./CompositeSettings"

afterEach(cleanup)
beforeEach(() => useStudySettings.getState().resetAll())
const poc = { "1h": 100, "45m": 103, "30m": 106, "25m": 100, "20m": 100, "15m": 100, "10m": 100, "5m": 110, "3m": 110, "1m": 110 }
const now = { atr15: 10, day: "18 Dec", levels: Object.fromEntries(Object.entries(poc).map(([tf, p]) => [tf, { poc: p, vah: p + 5, val: p - 5, pocVolume: 1 }])) }
const text = () => screen.getByRole("tabpanel").textContent ?? ""
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }))

describe("CompositeSettings", () => {
  it("has a tab for every part, and works each group's formula out on the session's numbers", () => {
    render(<CompositeSettings now={now} />)
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Macro", "Meso", "Micro", "Global", "Zones", "Style", "Visibility"])
    expect(text()).toContain("(POC 1h + POC 45m + POC 30m) ÷ 3")
    expect(text()).toContain("(100.00 + 103.00 + 106.00) ÷ 3= 103.00")
    tab("Global")
    expect(text()).toContain("50% × 103.00 + 35% × 100.00 + 15% × 110.00= 103.00")
    tab("Zones")
    expect(text()).toContain("0.2 × 10.00= 2.00")
  })
  it("a timeframe taken out changes the formula at once, and the chart only after Ok", () => {
    render(<CompositeSettings now={now} />)
    fireEvent.click(screen.getByRole("button", { name: "30m" }))
    expect(text()).toContain("(100.00 + 103.00) ÷ 2= 101.50")
    expect(useStudySettings.getState().s.composite.macroTfs).toBe("1h,45m,30m")
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(compositeOptions(useStudySettings.getState().s.composite).groups.macro).toEqual(["1h", "45m"])
  })
  it("keeps the last timeframe of a group, and shows the formulas without a chart too", () => {
    useStudySettings.getState().update("composite", { ...DEFAULT_STUDY_SETTINGS.composite, macroTfs: "1h" })
    render(<CompositeSettings />)
    expect((screen.getByRole("button", { name: "1h" }) as HTMLButtonElement).disabled).toBe(true)
    expect(text()).toContain("(POC 1h) ÷ 1= —")
  })
})
