/** Volume Profile's TradingView extras (2026-12-20). Kept apart from computeVolumeProfile, whose result
 *  the report's golden file pins byte for byte. */
import type { VPBar } from "./volumeProfile"
import { shiftTimes } from "./sessionZone"

/** The up share of each row: a candle that closed at or above its open counts as buying, spread over
 *  the rows its range touches exactly as computeVolumeProfile spreads it (same edges, same rounding).
 *  shortcut: candles of the chart's own timeframe, not TradingView's lower-timeframe split; upgrade with 1-minute data. */
export function upBuckets(bars: (VPBar & { o?: number; c?: number })[], bins: number): number[] {
  let lo = Infinity, hi = -Infinity
  for (const b of bars) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h }
  const out = new Array<number>(Math.max(0, bins)).fill(0)
  if (!bins || !(hi > lo)) return out
  for (const b of bars) {
    const vol = b.v ?? 0
    if (vol <= 0 || b.o == null || b.c == null || b.c < b.o) continue
    const first = Math.min(Math.max(Math.floor(((b.l - lo) * bins) / (hi - lo)), 0), bins - 1)
    const last = Math.min(Math.max(Math.floor(((b.h - lo) * bins) / (hi - lo)), 0), bins - 1)
    const share = vol / (last - first + 1)
    for (let i = first; i <= last; i++) out[i] += share
  }
  return out
}

/** The day a bar trades in. "globex": the session that opens at 18:00 Eastern, so the evening belongs to
 *  the next day's session; etOffsetMin is how far the chart's clock is ahead of Eastern. */
export function dayIndex(iso: string, dayStart: "midnight" | "globex" = "midnight", etOffsetMin = 0): number {
  const [d, tm = "00:00"] = iso.split("T")
  const [y, m, dd] = d.split("-").map(Number)
  const [H, M] = tm.split(":").map(Number)
  if (dayStart !== "globex") return Math.floor(Date.UTC(y, m - 1, dd) / 86_400_000)
  const et = Date.UTC(y, m - 1, dd, H, M) - etOffsetMin * 60_000
  return Math.floor((et + 6 * 3_600_000) / 86_400_000)
}

/** The week of a dayIndex, Sunday first, so Sunday's evening open goes with the Monday after it. + 4: day 0, 1 Jan 1970, was a Thursday. */
export const weekIndex = (day: number) => Math.floor((day + 4) / 7)

/** Which candles a whole-chart profile is built from (TradingView's Visible Range, Fixed Range and Auto Anchored profiles, 2026-12-22).
 *  from / to: Eastern, "2016-05-09T18:00"; "" leaves that end open. */
export interface VpRange {
  range: "all" | "visible" | "fixed" | "anchored"
  from: string; to: string
  anchor: "session" | "week" | "high" | "low" | "volume"
}

export function rangeBars<T extends VPBar & { t: string }>(bars: T[], r: VpRange, view: { start: number; end: number } | null, etOffsetMin = 0): T[] {
  const ms = (t: string) => new Date(t).getTime()
  if (r.range === "visible") return view ? bars.filter((b) => ms(b.t) >= view.start && ms(b.t) <= view.end) : bars
  if (r.range === "fixed") {
    const edge = (t: string, open: number) => (t ? ms(shiftTimes(`${t}:00`, etOffsetMin)) : open)
    const a = edge(r.from, -Infinity), z = edge(r.to, Infinity)
    return bars.filter((b) => ms(b.t) >= a && ms(b.t) <= z)
  }
  if (r.range === "anchored" && bars.length) {
    let i = 0
    if (r.anchor === "session" || r.anchor === "week") {
      const key = (b: T) => { const d = dayIndex(b.t, "globex", etOffsetMin); return r.anchor === "week" ? weekIndex(d) : d }
      const now = key(bars[bars.length - 1])
      i = bars.findIndex((b) => key(b) === now)
    } else {
      const v = (b: T) => (r.anchor === "high" ? b.h : r.anchor === "low" ? -b.l : b.v ?? 0)
      bars.forEach((b, k) => { if (v(b) > v(bars[i])) i = k })
    }
    return bars.slice(i)
  }
  return bars
}

/** How the profile is drawn (TradingView's Volume, colours, placement, width, values, extend). */
export interface VpLook {
  volume: "total" | "updown" | "delta"
  totalColor: string; upColor: string; downColor: string; vaUpColor: string; vaDownColor: string
  /** auto: as before -- the whole-chart profile from the right edge, session profiles from their start. */
  placement: "auto" | "left" | "right"
  /** Longest row, % of its box (the session; for the whole-chart profile, scaled from its old cap). */
  widthPct: number
  values: boolean
  extend: { poc: boolean; vah: boolean; val: boolean }
}

export function rgba(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  const n = m ? parseInt(m[1], 16) : 0x38bdf8
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`
}

export interface RowPart { len: number; color: string }

/** Each row's coloured pieces, in volume units. The value area is the brighter tier, as before:
 *  opacity x 0.68 inside it, x 0.26 outside. Delta: |up - down|, in the up or down colour. */
export function rowParts(prices: number[], volumes: number[], val: number | null, vah: number | null,
                         up: number[] | undefined, look: VpLook, opacityPct: number): RowPart[][] {
  const a = opacityPct / 100
  return prices.map((p, i) => {
    const inVa = val != null && vah != null && p >= val && p <= vah
    const k = a * (inVa ? 0.68 : 0.26)
    const vol = volumes[i]
    if (look.volume === "total" || !up) return [{ len: vol, color: rgba(look.totalColor, k) }]
    const u = Math.min(up[i] ?? 0, vol), d = vol - u
    const upC = inVa ? look.vaUpColor : look.upColor, dnC = inVa ? look.vaDownColor : look.downColor
    if (look.volume === "delta") return [{ len: Math.abs(u - d), color: rgba(u >= d ? upC : dnC, k) }]
    return [{ len: u, color: rgba(upC, k) }, { len: d, color: rgba(dnC, k) }]
  })
}

/** A row's number as TradingView prints it: 1.2K, 3.4M. Delta keeps its sign. */
export function compactVolume(v: number): string {
  const a = Math.abs(v), s = v < 0 ? "-" : ""
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(2)}M`
  if (a >= 1e3) return `${s}${(a / 1e3).toFixed(1)}K`
  return `${s}${Math.round(a)}`
}

export interface DevelopingPoint { t: string; poc: number | null; vah: number | null; val: number | null }

/** TradingView's Developing POC / VA: the profile of the bars so far, worked out again at every bar
 *  with the same computeVolumeProfile, so the last point is exactly the finished profile's. */
export function developing(bars: (VPBar & { t: string })[], bins: number, valueAreaPct: number,
                           profile: (b: VPBar[], bins: number, va: number) => { poc: number | null; vah: number | null; val: number | null }): DevelopingPoint[] {
  return bars.map((b, i) => {
    const p = profile(bars.slice(0, i + 1), bins, valueAreaPct)
    return { t: b.t, poc: p.poc, vah: p.vah, val: p.val }
  })
}
