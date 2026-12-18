import { describe, expect, it } from "vitest"
import { cvdTable, signalTable } from "./clusterPanel"
import type { CvdCluster } from "./types"

const end = (t: string, price: number, cvd: number) => ({ t, price, cvd_t: t, cvd })
const sell = {
  side: "Sell", t: "2024-04-04T09:30:00", price: 5372, score: 12, tfs: ["1h", "30m", "15m", "5m", "1m"], closed: "2024-04-04T10:00:00", enter: "2024-04-04T10:01:00",
  stop: 5378, checks: [], waiting: null, structure: { t: "2024-04-04T03:00:00", price: 5339.5, broken: "2024-04-04T14:11:00" },
  trade: { enter: "2024-04-04T14:11:00", entry: 5334.5, stop: 5378, exit: "2024-04-04T17:00:00", exit_price: 5262, why: "day end", points: 72.5, best: 80, open: false },
  divergences: ["1h", "30m", "15m", "5m", "1m"].map((tf) => ({ tf, from: end("2024-04-04T00:00:00", 5345, 402), to: end("2024-04-04T09:30:00", 5372, -8800) })),
} as unknown as CvdCluster
const at = (t: string) => t.slice(11, 16)
const rows = (x: { rows: { label: string; value: string }[] }) => Object.fromEntries(x.rows.map((r) => [r.label, r.value]))

describe("signalTable", () => {
  it("state, the signal with its score, the setup, the break and the trade", () => {
    expect(rows(signalTable(sell, "down", at, 50))).toEqual({
      STATE: "DOWN", "Last Signal": "SELL 12/12", Setup: "CLOSED · day end", Broken: "Below 5339.50 · 14:11",
      Entry: "5334.50 · 14:11", Stop: "5378.00", Exit: "5262.00 · 17:00", Move: "+72.50 pts · $3,625", "Best move": "+80.00 pts",
    })
  })
  it("no trade: waiting, and no dollars without a contract size", () => {
    const w = { ...sell, side: "Buy", score: 8, trade: null, waiting: "no close above 5400.00", structure: { t: "", price: 5400, broken: null } } as unknown as CvdCluster
    expect(rows(signalTable(w, null, at, 0))).toEqual({ STATE: "–", "Last Signal": "BUY 8/12", Setup: "WAITING", Broken: "Not yet", "No trade": "no close above 5400.00" })
  })
})

describe("cvdTable", () => {
  it("the picture's rows: delta, CVD, its slope over 5 candles, the divergence and the scores", () => {
    const cvd = [0, -10, -20, -30, -40, -50, -60], delta = [0, -10, -10, -10, -10, -10, -10]
    const all = [sell, { ...sell, side: "Buy" } as CvdCluster, sell]
    expect(rows(cvdTable(sell, cvd, delta, 6, all, at))).toMatchObject({
      "Current Delta": "−10", "CVD Value": "−60", "CVD Slope": "FALLING", "Last Divergence": "BEAR · 09:30", "Divergence price": "5372.00",
      "CVD at 2 points": "+402 → −8.8K", "Score 1h": "+4", "Score 1m": "+1", Score: "12 / 12", "Total Clusters": "3  (1 buy | 2 sell)",
    })
  })
  it("flat when CVD has not moved", () => expect(rows(cvdTable(sell, [5, 5], [0, 0], 1, [sell], at))["CVD Slope"]).toBe("FLAT"))
})
