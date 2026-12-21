// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { StudyDialog } from "./StudyDialog"
import { StudyTabs } from "./StudyTabs"

afterEach(cleanup)

function tabs(onOk = vi.fn()) {
  return (
    <StudyTabs<{ n: number }> name="VWAP" visKey="events" value={{ n: 1 }} defaults={{ n: 1 }} onOk={onOk}
      inputs={(d, set) => <button type="button" onClick={() => set({ n: d.n + 1 })}>bump</button>}
      style={() => null} />
  )
}

describe("StudyDialog", () => {
  it("is a window named after the study, holding its tabs", () => {
    render(<StudyDialog title="VWAP" onClose={() => {}}>{tabs()}</StudyDialog>)
    expect(screen.getByRole("dialog", { name: "VWAP" })).toBeTruthy()
    expect(screen.getByRole("tab", { name: "Inputs" })).toBeTruthy()
  })
  it("Ok applies the change and closes, as TradingView", () => {
    const onOk = vi.fn(), onClose = vi.fn()
    render(<StudyDialog title="VWAP" onClose={onClose}>{tabs(onOk)}</StudyDialog>)
    fireEvent.click(screen.getByText("bump"))
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(onOk).toHaveBeenCalledWith({ n: 2 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
  it("Cancel, × and Escape close without applying", () => {
    const onOk = vi.fn(), onClose = vi.fn()
    render(<StudyDialog title="VWAP" onClose={onClose}>{tabs(onOk)}</StudyDialog>)
    fireEvent.click(screen.getByText("bump"))
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    fireEvent.click(screen.getByLabelText("Close VWAP settings"))
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(onOk).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(3)
  })
  it("outside a dialog Ok keeps the tabs open (the Settings window)", () => {
    const onOk = vi.fn()
    render(tabs(onOk))
    fireEvent.click(screen.getByText("bump"))
    fireEvent.click(screen.getByRole("button", { name: "Ok" }))
    expect(screen.getByRole("tab", { name: "Inputs" })).toBeTruthy()
  })
})
