// Sir's CVD divergence clusters for the chart and the CVD Divergences tab (2026-12-17), loaded
// only while one of them is open. On live data useFollowLive reloads them.
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import type { CvdClusterResponse } from "@/lib/types"
import { timeframeMinutes } from "@/features/backtest/useTimeframeDivergences"

/** null while loading or off; "missing" when the run has no minutes behind it. */
export type CvdClusters = CvdClusterResponse | "missing" | null

export function useCvdClusters(backtestId: string | undefined, interval: string | undefined,
                               dev: { dev3: number; dev10: number }, enabled: boolean,
                               /** Real data: a larger run's minutes can be loaded. */
                               finer: boolean): CvdClusters {
  const base = timeframeMinutes(interval)
  const possible = base != null && (base === 1 || (finer && base < 1440))
  const q = useQuery({
    queryKey: ["backtest", backtestId, "cvd-cluster", dev.dev3, dev.dev10],
    queryFn: () => api.getCvdClusters(backtestId!, dev.dev3 / 100, dev.dev10 / 100),
    enabled: enabled && possible && !!backtestId,
    staleTime: Infinity,
  })
  if (!enabled || base == null) return null
  return q.data ?? (!possible || q.isError ? "missing" : null)
}
