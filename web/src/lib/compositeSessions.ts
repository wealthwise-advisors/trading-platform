// Sir's Composite on the candlestick chart (2026-12-08: "on candlestick format"): one
// Composite per session, every timeframe profiled over that session only (sir's answer 1).
import { atr } from "./emaCluster"
import { computeComposite, shareOf, TIERS, type TierName, type CompositeOptions, type CompositeResult, type TfLevels } from "./composite"
import { computeVolumeProfile, type VPResult } from "./volumeProfile"

export interface SessionBar { t: string; h: number; l: number; c: number; v: number
                             /** 15m only: the server's ATR(14), run through the candles before the chart. */
                             atr?: number | null }

export interface CompositeSession {
  key: string
  /** First and last bar time in the session, across all timeframes. */
  from: string
  to: string
  result: CompositeResult
  /** Every timeframe's own POC, VAH and VAL. */
  levels: Record<string, TfLevels>
  /** Its candles on every timeframe, for `sessionProfiles`. */
  bars: Record<string, SessionBar[]>
}
export interface ProfileRow { lo: number; hi: number; v: number }
export type Profiles = Record<TierName | "global", ProfileRow[]>

const TF_MINUTES: Record<string, number> = { "1m": 1, "3m": 3, "5m": 5, "10m": 10, "15m": 15, "20m": 20, "25m": 25, "30m": 30, "45m": 45, "1h": 60 }

/** The session a bar belongs to: the latest `open` ("HH:MM", Eastern) at or before its LAST
 *  minute. 1h RTH opens on a candle labelled 09:00 that holds 09:30-10:00; by its label it
 *  went to the day before (2026-12-15). */
export function sessionKey(t: string, open: string, minutes = 1): string {
  let date = t.slice(0, 10)
  const clock = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))
  if (clock(t.slice(11, 16)) + minutes - 1 < clock(open)) {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    date = d.toISOString().slice(0, 10)
  }
  return `${date}T${open}`
}

const ALL = [...TIERS.macro, ...TIERS.meso, ...TIERS.micro]

/** Each group's volume at each price, on `bins` rows: its timeframes' profiles, each brought to the same
 *  total, averaged; Global weighted as its levels are. */
export function sessionProfiles(session: CompositeSession, bins: number, { globalWeighting, groups = TIERS, shares: weights }: CompositeOptions = {}): Profiles {
  const shares: Record<string, VPResult> = {}
  for (const [tf, bars] of Object.entries(session.bars)) {
    const p = bars.length < 2 ? null : computeVolumeProfile(bars.map((b) => ({ h: b.h, l: b.l, v: b.v })), bins)
    if (p?.poc != null) shares[tf] = p
  }
  const all = Object.values(shares), half = (p: VPResult) => (p.binSize ?? 0) / 2
  const lo = Math.min(...all.map((p) => p.prices[0] - half(p))), hi = Math.max(...all.map((p) => p.prices[p.prices.length - 1] + half(p)))
  const size = (hi - lo) / bins
  const mix = (parts: [number[], number][]) => {
    const w = parts.reduce((a, [, k]) => a + k, 0)
    return Array.from({ length: bins }, (_, i) => (w ? parts.reduce((a, [v, k]) => a + v[i] * k, 0) / w : 0))
  }
  // Every timeframe on the same price rows, as shares of its own volume.
  const onGrid = (p: VPResult) => {
    const total = p.volumes.reduce((a, b) => a + b, 0) || 1, b = p.binSize ?? 1
    return Array.from({ length: bins }, (_, i) => {
      const j = Math.floor((lo + (i + 0.5) * size - (p.prices[0] - b / 2)) / b)
      return ((p.volumes[j] ?? 0) / total) * (size / b)
    })
  }
  const grids = Object.fromEntries(Object.entries(shares).map(([tf, p]) => [tf, onGrid(p)]))
  const tier = (name: TierName) => mix(groups[name].filter((tf) => grids[tf]).map((tf) => [grids[tf], 1]))
  const names = Object.keys(TIERS) as TierName[], share = shareOf(weights), used = [...new Set(names.flatMap((n) => [...groups[n]]))].filter((tf) => grids[tf])
  const vols = { macro: tier("macro"), meso: tier("meso"), micro: tier("micro"),
                 global: globalWeighting === "tier" ? mix(names.map((n) => [tier(n), share[n]])) : mix(used.map((tf) => [grids[tf], 1])) }
  const rows = (v: number[]) => (all.length ? v.map((x, i) => ({ lo: lo + i * size, hi: lo + (i + 1) * size, v: x })) : [])
  return { macro: rows(vols.macro), meso: rows(vols.meso), micro: rows(vols.micro), global: rows(vols.global) }
}

export function compositeBySession(
  barsByTf: Record<string, readonly SessionBar[] | undefined>, open: string,
  bins: number, valueArea: number, opts: CompositeOptions = { globalWeighting: "tier" },
): CompositeSession[] {
  const groups = new Map<string, Record<string, SessionBar[]>>()
  for (const tf of ALL) {
    for (const b of barsByTf[tf] ?? []) {
      const k = sessionKey(b.t, open, TF_MINUTES[tf])
      const g = groups.get(k) ?? {}
      ;(g[tf] ??= []).push(b)
      groups.set(k, g)
    }
  }
  // ATR(14) of 15m as it stood at each session's last 15m bar (history before it counts).
  const b15 = barsByTf["15m"] ?? []
  const own = b15.some((b) => b.atr !== undefined) ? null : atr(b15, 14)
  const atr15 = b15.map((b, i) => own ? own[i] : b.atr ?? null)
  const atrAt = new Map<string, number | null>()
  b15.forEach((b, i) => atrAt.set(sessionKey(b.t, open, 15), atr15[i] ?? null))

  return [...groups.keys()].sort().map((key) => {
    const g = groups.get(key)!
    const levels: Record<string, TfLevels> = {}
    let from = "", to = ""
    for (const [tf, bars] of Object.entries(g)) {
      if (bars[0].t > from) from = bars[0].t   // the finest candles' first: a 1h one is labelled before the open
      if (!to || bars[bars.length - 1].t > to) to = bars[bars.length - 1].t
      if (bars.length < 2) continue
      const p = computeVolumeProfile(bars.map((b) => ({ h: b.h, l: b.l, v: b.v })), bins, valueArea)
      if (p.poc != null) levels[tf] = { poc: p.poc, vah: p.vah, val: p.val, pocVolume: p.volumes.length ? Math.max(...p.volumes) : null }
    }
    return { key, from, to, result: computeComposite(levels, atrAt.get(key) ?? null, opts), levels, bars: g }
  })
}
