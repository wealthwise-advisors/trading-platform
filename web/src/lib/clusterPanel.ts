/** The CVD Cluster's two tables in Chart Values, after the pictures the user chose (2026-12-18): a signal
 *  box (STATE / Last Signal / Setup / Move, picture 197) and a CVD box (Current Delta, CVD Value, CVD
 *  Slope, Last Divergence ... , picture 227). Pure: CandlestickChart hands in what it has drawn. */
import type { Checklist, ChecklistRow } from "./checklist"
import { clusterTiles } from "./cvdCluster"
import { compactSigned } from "./cvdDivergence"
import type { CvdCluster } from "./types"

const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)} pts`
/** No contract size known: points only, never a made-up dollar figure. */
const usd = (v: number, perPoint: number) => (perPoint > 0 ? ` · ${v < 0 ? "−" : ""}$${Math.round(Math.abs(v) * perPoint).toLocaleString("en-US")}` : "")

/** `trend`: EMA 9 / 20 / 50 at the candle; `at` writes a time. */
export function signalTable(c: CvdCluster, trend: "up" | "down" | "mixed" | null, at: (t: string) => string, perPoint: number): Checklist {
  const buy = c.side === "Buy", d = c.trade, side = buy ? "up" : "down"
  const rows: ChecklistRow[] = [
    { label: "STATE", value: trend == null ? "–" : trend === "mixed" ? "MIXED" : trend.toUpperCase(), tone: trend === "up" ? "up" : trend === "down" ? "down" : "off" },
    { label: "Last Signal", value: `${buy ? "BUY" : "SELL"} ${c.score}/12`, tone: side },
    { label: "Setup", value: !d ? "WAITING" : d.open ? "IN TRADE" : `CLOSED · ${d.why}`, tone: !d ? "off" : "plain" },
    { label: "Broken", value: c.structure?.broken ? `${buy ? "Above" : "Below"} ${c.structure.price.toFixed(2)} · ${at(c.structure.broken)}` : "Not yet", tone: c.structure?.broken ? side : "off" },
  ]
  if (d) {
    rows.push({ label: "Entry", value: `${d.entry.toFixed(2)} · ${at(d.enter)}`, tone: "warn" },
              { label: "Stop", value: d.stop.toFixed(2), tone: "down" },
              { label: d.open ? "Now" : "Exit", value: d.open ? d.exit_price.toFixed(2) : `${d.exit_price.toFixed(2)} · ${at(d.exit)}`, tone: "plain" },
              { label: "Move", value: `${pts(d.points)}${usd(d.points, perPoint)}`, tone: d.points >= 0 ? "up" : "down" },
              { label: "Best move", value: pts(d.best), tone: d.best >= 0 ? "up" : "down" })
  } else rows.push({ label: "No trade", value: c.waiting ?? "waiting", tone: "off" })
  return { head: ["SIGNAL", buy ? "BUY" : "SELL"], agree: null, rows, look: "state" }
}

/** `cvd` / `delta`: the Cluster CVD row's values, `i` the candle; `all`: every cluster on the chart. */
export function cvdTable(c: CvdCluster, cvd: readonly number[], delta: readonly (number | null)[], i: number, all: readonly CvdCluster[], at: (t: string) => string): Checklist {
  const buy = c.side === "Buy", { from, to } = c.divergences[0]
  const now = cvd[i], back = cvd[Math.max(0, i - 5)]
  // Over the last 5 candles, as in the picture's "CVD Slope".
  const slope = now == null || back == null || now === back ? "FLAT" : now > back ? "RISING" : "FALLING"
  const nBuy = all.filter((x) => x.side === "Buy").length
  const rows: ChecklistRow[] = [
    { label: "Source", value: "Estimated", tone: "plain" },
    { label: "Current Delta", value: delta[i] == null ? "–" : compactSigned(delta[i]!), tone: (delta[i] ?? 0) >= 0 ? "up" : "down" },
    { label: "CVD Value", value: now == null ? "–" : compactSigned(now), tone: (now ?? 0) >= 0 ? "up" : "down" },
    { label: "CVD Slope", value: slope, tone: slope === "RISING" ? "up" : slope === "FALLING" ? "down" : "off" },
    { label: "Last Divergence", value: `${buy ? "BULL" : "BEAR"} · ${at(c.t)}`, tone: buy ? "up" : "down" },
    { label: "Divergence price", value: c.price.toFixed(2), tone: "plain" },
    { label: "CVD at 2 points", value: `${compactSigned(from.cvd)} → ${compactSigned(to.cvd)}`, tone: "plain" },
    ...clusterTiles(c).map(({ tf, weight, div }): ChecklistRow => ({ label: `Score ${tf}`, value: div ? `+${weight}` : "0", tone: div ? (buy ? "up" : "down") : "off" })),
    { label: "Score", value: `${c.score} / 12`, tone: "warn" },
    { label: "Total Clusters", value: `${all.length}  (${nBuy} buy | ${all.length - nBuy} sell)`, tone: "plain" },
  ]
  return { head: ["CVD CLUSTER", "VALUE"], agree: null, rows, look: "stripes" }
}
