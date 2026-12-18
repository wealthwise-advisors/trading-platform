/** How sir's CVD Cluster is drawn (2026-12-18); the rule itself is src/analysis/cvd_cluster.py. */
import { barStepMs } from "./chartWindow"
import type { CvdCluster } from "./types"

/** The score each timeframe brings, biggest first (WEIGHTS in src/analysis/cvd_cluster.py). */
const WEIGHTS = [["1h", 4], ["30m", 3], ["15m", 2.5], ["5m", 1.5], ["1m", 1]] as const

/** CVD as the cluster counts it: one count a day, from 6 PM ET (5 PM CT), by the candle's last
 *  minute. `zoneOffset` is the chart's "Times in" shift, undone first. */
export function clusterCvd(times: readonly string[], delta: readonly (number | null)[], zoneOffset = 0): number[] {
  const last = (barStepMs(times) || 60_000) - 60_000
  let day = NaN, run = 0
  return times.map((t, i) => {
    const d = Math.floor((Date.parse(`${t.slice(0, 19)}Z`) - zoneOffset * 60_000 + last + 6 * 3_600_000) / 86_400_000)
    if (d !== day) { day = d; run = 0 }
    return (run += delta[i] ?? 0)
  })
}

/** The five timeframes with their score and divergence, undefined where one does not agree. */
export function clusterTiles(c: CvdCluster) {
  return WEIGHTS.map(([tf, weight]) => ({ tf, weight, div: c.divergences.find((d) => d.tf === tf) }))
}

/** A running average of `values`, starting again wherever `restart` says. */
export function runningEma(values: readonly number[], length: number, restart: (i: number) => boolean): number[] {
  const k = 2 / (length + 1)
  let e = 0
  return values.map((v, i) => (e = i === 0 || restart(i) ? v : e + k * (v - e)))
}
