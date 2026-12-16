// The Composite study's bars (sir, 2026-12-08: the Composite on the candlestick chart): the
// run on each of the ten composite timeframes, loaded only while the study is on.
import { useMemo } from "react"
import { useQueries } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { TIERS } from "@/lib/composite"
import type { SessionBar } from "@/lib/compositeSessions"
import { timeframeMinutes } from "@/features/backtest/useTimeframeDivergences"

const TFS = [...TIERS.macro, ...TIERS.meso, ...TIERS.micro]

/** null while loading or off. shortcut: not refreshed by live polling; a new run reloads it. */
export function useCompositeBars(backtestId: string | undefined, interval: string | undefined, enabled: boolean,
                                 /** Real data: timeframes finer than the run too, from its minutes. */
                                 finer: boolean) {
  const base = timeframeMinutes(interval)
  const tfs = base == null ? [] : TFS.filter((tf) => finer || (timeframeMinutes(tf) ?? 0) >= base)
  const results = useQueries({
    queries: tfs.map((tf) => ({
      // Asked for by name, never "as run": right after a timeframe switch `interval` is still the
      // last run's, and the new run's 15m candles were kept as its 5m ones (2026-12-15).
      queryKey: ["backtest", backtestId, "composite-bars", tf],
      queryFn: () => api.getPriceData(backtestId!, tf),
      enabled: enabled && !!backtestId,
      staleTime: Infinity,
    })),
  })
  const ready = results.length > 0 && results.every((r) => r.data || r.isError)
  const stamp = results.map((r) => r.dataUpdatedAt).join(",")
  return useMemo(() => {
    if (!enabled || !ready) return null
    const out: Record<string, SessionBar[]> = {}
    tfs.forEach((tf, n) => {
      const d = results[n].data
      if (d) out[tf] = d.bars.map((b, i) => ({ t: b.t, h: b.h, l: b.l, c: b.c, v: b.v ?? 0,
                                              ...(tf === "15m" && d.indicators.atr14 ? { atr: d.indicators.atr14[i] } : {}) }))
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` stands for the query data
  }, [enabled, ready, stamp, interval])
}
