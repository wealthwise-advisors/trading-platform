/** VWAP's TradingView inputs applied to the server's session VWAP (2026-12-20). Every band in the app is
 *  rebuilt as mid + level x (upper2 - mid) / 2, so these two series are all a setting has to change:
 *  percentage mode makes that unit 1% of VWAP, and Offset moves both lines by whole candles. */
type Series = (number | null)[]
export type BandMode = "sd" | "pct"

export function vwapSeries(mid: Series, upper2: Series, set: { bandMode: BandMode; offset: number }): { mid: Series; upper2: Series } {
  const u = set.bandMode === "pct" ? mid.map((v) => (v == null ? null : v * 1.02)) : upper2
  const k = Math.trunc(set.offset)
  if (!k) return { mid, upper2: u }
  const shift = (a: Series) => a.map((_, i) => a[i - k] ?? null)
  return { mid: shift(mid), upper2: shift(u) }
}
