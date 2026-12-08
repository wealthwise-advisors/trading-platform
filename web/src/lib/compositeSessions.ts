// Sir's Composite on the candlestick chart (2026-12-08: "on candlestick format"): one
// Composite per session, every timeframe profiled over that session only (sir's answer 1).
import { atr } from "./emaCluster"
import { computeComposite, TIERS, type CompositeOptions, type CompositeResult, type TfLevels } from "./composite"
import { computeVolumeProfile } from "./volumeProfile"

export interface SessionBar { t: string; h: number; l: number; c: number; v: number }

export interface CompositeSession {
  key: string
  /** First and last bar time in the session, across all timeframes. */
  from: string
  to: string
  result: CompositeResult
}

/** The session a bar belongs to: the latest `open` ("HH:MM", Eastern) at or before it. */
export function sessionKey(t: string, open: string): string {
  let date = t.slice(0, 10)
  if (t.slice(11, 16) < open) {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    date = d.toISOString().slice(0, 10)
  }
  return `${date}T${open}`
}

const ALL = [...TIERS.macro, ...TIERS.meso, ...TIERS.micro]

export function compositeBySession(
  barsByTf: Record<string, readonly SessionBar[] | undefined>, open: string,
  bins: number, valueArea: number, opts: CompositeOptions = { globalWeighting: "tier" },
): CompositeSession[] {
  const groups = new Map<string, Record<string, SessionBar[]>>()
  for (const tf of ALL) {
    for (const b of barsByTf[tf] ?? []) {
      const k = sessionKey(b.t, open)
      const g = groups.get(k) ?? {}
      ;(g[tf] ??= []).push(b)
      groups.set(k, g)
    }
  }
  // ATR(14) of 15m as it stood at each session's last 15m bar (history before it counts).
  const b15 = barsByTf["15m"] ?? []
  const atr15 = atr(b15, 14)
  const atrAt = new Map<string, number | null>()
  b15.forEach((b, i) => atrAt.set(sessionKey(b.t, open), atr15[i] ?? null))

  return [...groups.keys()].sort().map((key) => {
    const g = groups.get(key)!
    const levels: Record<string, TfLevels> = {}
    let from = "", to = ""
    for (const [tf, bars] of Object.entries(g)) {
      if (!from || bars[0].t < from) from = bars[0].t
      if (!to || bars[bars.length - 1].t > to) to = bars[bars.length - 1].t
      if (bars.length < 2) continue
      const p = computeVolumeProfile(bars.map((b) => ({ h: b.h, l: b.l, v: b.v })), bins, valueArea)
      if (p.poc != null) levels[tf] = { poc: p.poc, vah: p.vah, val: p.val, pocVolume: p.volumes.length ? Math.max(...p.volumes) : null }
    }
    return { key, from, to, result: computeComposite(levels, atrAt.get(key) ?? null, opts) }
  })
}
