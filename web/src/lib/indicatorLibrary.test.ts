import { describe, expect, it } from "vitest"
import { LIBRARY, CATEGORIES, libraryRows, subTabs } from "./indicatorLibrary"

const study = (key: string) => ({ key, label: key, aria: `Show ${key}`, checked: false, onChange: () => {} })
const groups = [
  { title: "Price", items: ["vwap", "ema9", "ema20", "ema50", "ribbon", "keylevels", "trend", "boxes", "emacluster", "composite", "vp", "events"].map(study) },
  { title: "Swings", items: ["count", "tags", "labels", "levels"].map(study) },
  { title: "Oscillators", items: [{ ...study("rsi"), children: [study("rsi2"), study("rsi13")] }, study("stochrsi"), study("mfi")] },
  { title: "Volume", items: [study("vol")] },
  { title: "Order Flow", items: ["delta", "cvd", "div", "cluster", "checklist"].map(study) },
  { title: "Chart", items: [study("range")] },
]

describe("indicator library", () => {
  it("lists every study the chart has, except the Composite (user, 20 Dec: off the list only) and chart settings", () => {
    const keys = libraryRows(groups, "All", "All", "").map((r) => r.item.key).sort()
    expect(keys).toEqual(["boxes", "checklist", "cluster", "count", "cvd", "delta", "div", "ema20", "ema50", "ema9", "emacluster", "events",
                          "keylevels", "labels", "levels", "mfi", "ribbon", "rsi13", "rsi2", "stochrsi", "tags", "trend", "vol", "vp", "vwap"])
  })
  it("has no Personal or Strategies group (user, 20 Dec)", () => {
    expect(CATEGORIES.map((c) => c.toLowerCase()).some((c) => c.includes("personal") || c.includes("strateg"))).toBe(false)
  })
  it("every catalogue entry names a category that exists and carries a description", () => {
    for (const [k, e] of Object.entries(LIBRARY)) {
      expect(CATEGORIES, k).toContain(e.category)
      expect(e.description.length, k).toBeGreaterThan(5)
    }
  })
  it("filters by category, sub-tab and search, the search reading names and descriptions", () => {
    expect(libraryRows(groups, "Order Flow", "All", "").map((r) => r.item.key)).toEqual(["delta", "cvd", "div", "cluster", "checklist"])
    expect(libraryRows(groups, "Order Flow", "Cluster", "").map((r) => r.item.key)).toEqual(["cluster", "checklist"])
    expect(libraryRows(groups, "All", "All", "divergence").map((r) => r.item.key)).toEqual(["div", "cluster"])
    expect(libraryRows(groups, "All", "All", "zzz")).toEqual([])
  })
  it("lists in the left menu's order, not the chart's", () => {
    const cats = libraryRows(groups, "All", "All", "").map((r) => r.entry.category)
    expect(cats).toEqual([...cats].sort((a, b) => CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b)))
    expect(cats[0]).toBe("Trend")
  })

  it("offers All plus the category's own sub-tabs", () => {
    expect(subTabs("Order Flow")).toEqual(["All", "Delta & CVD", "Cluster", "Footprint"])
    expect(subTabs("All")).toEqual(["All"])
  })
})
