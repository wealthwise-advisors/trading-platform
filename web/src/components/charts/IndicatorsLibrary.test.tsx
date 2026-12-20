// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { IndicatorsLibrary } from "./IndicatorsLibrary"
import type { StudyGroup } from "./StudiesPanel"

afterEach(cleanup)

const make = (key: string, label: string, checked = false, onChange = () => {}) =>
  ({ key, label, aria: `Show ${label}`, checked, onChange, settings: <div /> })
function groups(onCvd = vi.fn()): StudyGroup[] {
  return [
    { title: "Price", items: [make("vwap", "VWAP", true), make("composite", "Composite")] },
    { title: "Order Flow", items: [make("delta", "Volume Delta"), make("cvd", "CVD", false, onCvd), make("cluster", "CVD Cluster")] },
    { title: "Chart", items: [{ ...make("range", "Date range"), noSwitch: true }] },
  ]
}

describe("IndicatorsLibrary", () => {
  it("shows every category except Personal / Strategies, and every study but the Composite", () => {
    render(<IndicatorsLibrary groups={groups()} onSettings={() => {}} onClose={() => {}} />)
    const cats = within(screen.getByRole("navigation", { name: "Categories" })).getAllByRole("button").map((b) => b.textContent)
    expect(cats).toEqual(["All", "Trend", "Momentum", "Volatility", "Volume", "Order Flow", "Structure & Swings", "Levels & Sessions", "Trades"])
    expect(screen.getByLabelText("Show VWAP")).toBeTruthy()
    expect(screen.queryByLabelText("Show Composite")).toBeNull()
    expect(screen.queryByText("Date range")).toBeNull()
  })

  it("the switch turns the study on through the chart's own handler", () => {
    const onCvd = vi.fn()
    render(<IndicatorsLibrary groups={groups(onCvd)} onSettings={() => {}} onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText("Show CVD"))
    expect(onCvd).toHaveBeenCalledWith(true)
  })

  it("a category narrows the list and offers its sub-tabs", () => {
    render(<IndicatorsLibrary groups={groups()} onSettings={() => {}} onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Order Flow" }))
    expect(screen.queryByLabelText("Show VWAP")).toBeNull()
    fireEvent.click(screen.getByRole("tab", { name: "Cluster" }))
    expect(screen.queryByLabelText("Show CVD")).toBeNull()
    expect(screen.getByLabelText("Show CVD Cluster")).toBeTruthy()
  })

  it("search reads names and descriptions; nothing found says so", () => {
    render(<IndicatorsLibrary groups={groups()} onSettings={() => {}} onClose={() => {}} />)
    const box = screen.getByLabelText("Search indicators")
    fireEvent.change(box, { target: { value: "standard-deviation" } })
    expect(screen.getByLabelText("Show VWAP")).toBeTruthy()
    expect(screen.queryByLabelText("Show CVD")).toBeNull()
    fireEvent.change(box, { target: { value: "zzz" } })
    expect(screen.getByText(/Nothing matches/)).toBeTruthy()
  })

  it("the gear asks for that study's settings; Escape and × close", () => {
    const onSettings = vi.fn(), onClose = vi.fn()
    render(<IndicatorsLibrary groups={groups()} onSettings={onSettings} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText("CVD settings"))
    expect(onSettings).toHaveBeenCalledWith("Order Flow", "cvd")
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    fireEvent.click(screen.getByLabelText("Close indicators"))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
