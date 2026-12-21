// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it } from "vitest"
import { loadAlerts, newAlert, saveAlerts } from "@/lib/priceAlerts"
import { AlertsBell, AlertsPanel } from "./MarketPanels"

beforeEach(() => localStorage.clear())
afterEach(cleanup)

it("the bell opens the list of price alerts, and an alert can be removed there", () => {
  saveAlerts([newAlert("ES", 2361.25, "above"), newAlert("NQ", 4400, "below")])
  render(<AlertsBell />)
  fireEvent.click(screen.getByRole("button", { name: "2 price alerts set" }))
  expect(screen.getByRole("dialog", { name: "Price alerts" }).textContent).toContain("2361.25")
  fireEvent.click(screen.getByRole("button", { name: "Remove alert on ES at 2361.25" }))
  expect(loadAlerts().map((a) => a.symbol)).toEqual(["NQ"])
  expect(screen.getByRole("button", { name: "1 price alert set" })).toBeTruthy()
})

it("with none set it says so and where to make one, instead of doing nothing", () => {
  render(<AlertsBell />)
  fireEvent.click(screen.getByRole("button", { name: "No price alerts set" }))
  expect(screen.getByRole("dialog", { name: "Price alerts" }).textContent).toContain("Alert button")
})

it("the side panel shows an alert the moment it is set in this tab", () => {
  const { container } = render(<AlertsPanel bars={[{ h: 2362, l: 2360 }]} />)
  expect(container.textContent).toBe("")
  act(() => saveAlerts([newAlert("ES", 2361.25, "above")]))
  expect(container.textContent).toContain("2361.25")
})
