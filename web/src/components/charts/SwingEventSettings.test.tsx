// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { CompositeSettings } from "./CompositeSettings"
import { EventsSettings, SwingCountSettings } from "./SwingEventSettings"
import { useConfigStore } from "@/store/configStore"
import { DEFAULT_STUDY_SETTINGS, useStudySettings } from "@/store/studySettingsStore"

afterEach(cleanup)
beforeEach(() => { useStudySettings.getState().resetAll() })

describe("study windows in TradingView's tabs (2026-12-20)", () => {
  it("swing deviations wait for Ok, then reach the backtest settings", () => {
    const before = useConfigStore.getState().zigzagDev10
    render(<SwingCountSettings />)
    expect(screen.queryByRole("tab", { name: "Style" })).toBeNull()
    fireEvent.change(screen.getByLabelText("10 Leg deviation"), { target: { value: "0.3" } })
    expect(useConfigStore.getState().zigzagDev10).toBe(before)
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(useConfigStore.getState().zigzagDev10).toBe(0.3)
  })
  it("events: Cancel drops the change, Ok keeps it", () => {
    render(<EventsSettings />)
    fireEvent.click(screen.getByRole("radio", { name: "High only" }))
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(useStudySettings.getState().s.events.medium).toBe(true)
    fireEvent.click(screen.getByRole("radio", { name: "High only" }))
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(useStudySettings.getState().s.events.medium).toBe(false)
  })
  it("composite: Defaults puts sir's values back in the boxes", () => {
    useStudySettings.getState().update("composite", { c: 0.25 })
    render(<CompositeSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Defaults" }))
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(useStudySettings.getState().s.composite).toEqual(DEFAULT_STUDY_SETTINGS.composite)
  })
})
