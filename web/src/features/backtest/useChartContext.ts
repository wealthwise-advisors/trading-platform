// Key levels and the timeframe table (2026-12-18), each loaded only while its study is on. On live
// data useFollowLive reloads them.
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"

export function useKeyLevels(backtestId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["backtest", backtestId, "key-levels"], queryFn: () => api.getKeyLevels(backtestId!),
                    enabled: enabled && !!backtestId, staleTime: Infinity, retry: false })
}

export function useTimeframeTrend(backtestId: string | undefined, dev: { dev3: number; dev10: number }, enabled: boolean) {
  return useQuery({ queryKey: ["backtest", backtestId, "timeframe-trend", dev.dev3, dev.dev10],
                    queryFn: () => api.getTimeframeTrend(backtestId!, dev.dev3 / 100, dev.dev10 / 100),
                    enabled: enabled && !!backtestId, staleTime: Infinity, retry: false })
}
