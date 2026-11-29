// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { portalTarget } from "./portalTarget"

describe("portalTarget", () => {
  afterEach(() => { Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true }) })

  it("is the page when nothing is full screen", () => {
    expect(portalTarget()).toBe(document.body)
  })
  it("is the full-screen element when the chart is full screen, so the window shows there", () => {
    const chart = document.createElement("div")
    Object.defineProperty(document, "fullscreenElement", { value: chart, configurable: true })
    expect(portalTarget()).toBe(chart)
  })
})
