import { describe, expect, it } from "vitest"
import { checklistRows } from "./checklist"
import type { CvdCluster } from "./types"

const check = (name: string, value: string, ok = true) => ({ name, need: "", value, ok })
const sell = { side: "Sell", score: 8, tfs: ["30m", "15m", "5m", "1m"], checks: [check("Swing 10 Leg", "HH LL", false), check("VWAP band", "5369.21"), check("EMA 9 · 20 · 50", "down"),
  check("POC of the day", "5364.42"), check("RSI 13", "7.7"), check("RSI 2", "0.2"), check("StochRSI", "0.0"), check("MFI", "8.2"), check("Volume", "2.86x")],
  structure: { t: "", price: 5339.5, broken: "2024-04-04T14:11:00" }, trade: {} } as unknown as CvdCluster
const of = (c: CvdCluster, m: number | null = 800) => Object.fromEntries(checklistRows(c, "ES / 1m", m).rows.map((r) => [r.label, [r.value, r.tone]]))

describe("checklistRows", () => {
  it("a Sell that eight of nine agree with", () => {
    expect(checklistRows(sell, "ES / 1m", 800).head).toEqual(["Parameter checklist", "ES / 1m"])
    expect(checklistRows(sell, "ES / 1m", 800).agree).toEqual([8, 9])
    expect(of(sell)).toMatchObject({ Cluster: ["▼ Sell", "down"], "Swing struct": ["↔ Mixed (HH / LL)", "warn"], VWAP: ["Below", "down"], "EMA trend": ["▼ Bear", "down"],
      POC: ["Below", "down"], "RSI 13": ["▼ Bear (7.7)", "down"], Volume: ["High (2.86x)", "up"], Score: ["8 of 12", "info"], Session: ["Day", "info"], "MTF 60": ["None", "off"], "MTF 30": ["▼ Bear", "down"],
      "Swing broken": ["Below 5339.50", "down"], Trade: ["Taken", "plain"] })
    const ok = Object.fromEntries(checklistRows(sell, "ES / 1m", 800).rows.map((r) => [r.label, r.ok]))
    expect(ok).toMatchObject({ Cluster: undefined, "Swing struct": false, VWAP: true, "MTF 60": false, "MTF 30": true, "Swing broken": true, Trade: undefined })
  })
  it("what does not agree is grey and says what it was", () => {
    const c = { ...sell, checks: [check("VWAP band", "1", false), check("EMA 9 · 20 · 50", "up", false), check("RSI 13", "55.5", false), check("Volume", "0.80x", false)], structure: { t: "", price: 1, broken: null }, trade: null }
    expect(of(c, 1000)).toMatchObject({ VWAP: ["Above", "off"], "EMA trend": ["▲ Bull", "off"], "RSI 13": ["No (55.5)", "off"], Volume: ["Low (0.80x)", "warn"], Session: ["Night", "info"], "Swing broken": ["Not yet", "off"], Trade: ["None", "off"] })
  })
  it("a Buy points up", () => expect(of({ ...sell, side: "Buy" })).toMatchObject({ Cluster: ["▲ Buy", "up"], VWAP: ["Above", "up"], "MTF 1": ["▲ Bull", "up"] }))
  it("no parameters yet: no dots, no session", () => {
    expect(checklistRows({ ...sell, checks: [] }, "ES / 1m", null).agree).toBeNull()
    expect(Object.keys(of({ ...sell, checks: [] }, null))).not.toContain("Session")
  })
})
