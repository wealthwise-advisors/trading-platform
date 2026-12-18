/** On which timeframes a study is drawn, as TradingView's Visibility tab (user, 2026-12-18): one row a
 *  unit -- minutes, hours, days, weeks, months -- each on or off, from a lowest to a highest count. */
import { create } from "zustand"

export const UNITS = [["minutes", "Minutes", 59], ["hours", "Hours", 24], ["days", "Days", 366], ["weeks", "Weeks", 52], ["months", "Months", 12]] as const
export type Unit = (typeof UNITS)[number][0]
export type Visibility = Record<Unit, { on: boolean; min: number; max: number }>

export const DEFAULT_VISIBILITY: Visibility = Object.fromEntries(UNITS.map(([u, , top]) => [u, { on: true, min: 1, max: top }])) as Visibility

/** The chart's interval ("1m", "4h", "1d", "1w", "1mo") as a unit and a count; null for anything else. */
export function intervalUnit(interval: string): [Unit, number] | null {
  const m = /^(\d+)\s*(mo|m|h|d|w)$/i.exec(interval.trim())
  if (!m) return null
  const unit = ({ m: "minutes", h: "hours", d: "days", w: "weeks", mo: "months" } as const)[m[2].toLowerCase() as "m"]
  return [unit, Number(m[1])]
}

/** Drawn on this interval? An interval it cannot read is always drawn. */
export function visibleOn(v: Visibility, interval: string): boolean {
  const at = intervalUnit(interval)
  if (!at) return true
  const row = v[at[0]]
  return row.on && at[1] >= row.min && at[1] <= row.max
}

/** A stored value checked row by row: anything malformed falls back to the default row. */
export function readVisibility(saved: unknown): Visibility {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>
  return Object.fromEntries(UNITS.map(([u, , top]) => {
    const r = s[u] as { on?: unknown; min?: unknown; max?: unknown } | undefined
    const ok = r && typeof r.on === "boolean" && Number.isInteger(r.min) && Number.isInteger(r.max)
      && (r.min as number) >= 1 && (r.max as number) <= top && (r.min as number) <= (r.max as number)
    return [u, ok ? { on: r.on, min: r.min, max: r.max } : { ...DEFAULT_VISIBILITY[u] }]
  })) as Visibility
}

const KEY = "autotrader.studies.visibility"
function load(): Record<string, Visibility> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, readVisibility(v)]))
  } catch { return {} }
}

/** Every study's visibility by its key; a study never set is drawn everywhere. */
export const useVisibility = create<{ by: Record<string, Visibility>; set: (key: string, v: Visibility) => void }>((set, get) => ({
  by: load(),
  set: (key, v) => {
    const by = { ...get().by, [key]: v }
    try { localStorage.setItem(KEY, JSON.stringify(by)) } catch { /* still applies this session */ }
    set({ by })
  },
}))
