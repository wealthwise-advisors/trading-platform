// CVD Divergence on every timeframe from the run's own up (2026-12-02 / 03): one loader
// for the chart's Data panel (the count table) and the CVD Divergences tab (every row).
import { useMemo } from "react"
import { useQueries } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { divergencesByLevel } from "@/lib/cvdDivergence"
import { useStudySettings } from "@/store/studySettingsStore"

/** The timeframes checked, from the run's own up. */
const TIMEFRAMES = [["1m", 1], ["3m", 3], ["5m", 5], ["10m", 10], ["15m", 15], ["30m", 30], ["1h", 60], ["4h", 240], ["1d", 1440]] as const

export function timeframeMinutes(tf?: string): number | null {
  const m = /^(\d+)(mo|m|h|d|w)$/i.exec(tf ?? "")
  return m ? Number(m[1]) * { m: 1, h: 60, d: 1440, w: 10080, mo: 43200 }[m[2].toLowerCase() as "m"] : null
}

export type TimeframeDivergences = NonNullable<ReturnType<typeof useTimeframeDivergences>>

/** null while loading or off. shortcut: not refreshed by live polling; a new run reloads it. */
export function useTimeframeDivergences(backtestId: string | undefined, interval: string | undefined,
                                        dev: { dev3: number; dev10: number; dev1: number }, enabled: boolean,
                                        /** Real data: timeframes finer than the run too, from its minutes (2026-12-03). */
                                        finer = false) {
  const div = useStudySettings((st) => st.s.div)
  const base = timeframeMinutes(interval)
  const tfs = base == null || !interval ? []
    : [...TIMEFRAMES.filter(([, m]) => (finer ? m !== base : m > base)), [interval, base] as const].sort((a, b) => a[1] - b[1])
  const results = useQueries({
    queries: tfs.map(([tf, m]) => ({
      queryKey: ["backtest", backtestId, "tf-divergence", tf, dev.dev3, dev.dev10, dev.dev1],
      queryFn: () => Promise.all([api.getPriceData(backtestId!, m === base ? "" : tf),
                                  api.getZigZag(backtestId!, dev.dev3 / 100, dev.dev10 / 100, dev.dev1 / 100, m === base ? "" : tf)]),
      enabled: enabled && !!backtestId,
      staleTime: Infinity,
    })),
  })
  const ready = results.length > 0 && results.every((r) => r.data || r.isError)
  const stamp = results.map((r) => r.dataUpdatedAt).join(",")
  return useMemo(() => {
    if (!enabled || !ready) return null
    return tfs.flatMap(([tf, minutes], n) => {
      const data = results[n].data
      if (!data) return []
      const [p, zz] = data
      const by = divergencesByLevel(p.bars, p.indicators.cvd ?? [], zz,
                                    { weakBelow: div.minStrength, strongAbove: div.strongAbove, regular: div.regular, hidden: div.hidden })
      return [{ tf, minutes, by, zz }]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stamp` stands for the query data
  }, [enabled, ready, stamp, div.minStrength, div.strongAbove, div.regular, div.hidden, interval])
}
