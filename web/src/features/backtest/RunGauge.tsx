// What the results area shows before and during a run (2026-12-18, user: the neon dial and its
// console "look AI-made"; a trading platform shows an empty chart with one button, and while
// running a thin line at the top over grey placeholders). Replaces the 2026-11-29 dial.
import { useEffect, useState } from "react"
import { useIsMutating, useQuery } from "@tanstack/react-query"
import { ChartCandlestick, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SavedConfigsPanel } from "@/components/SavedConfigsPanel"
import { api } from "@/lib/api"
import { useConfigStore } from "@/store/configStore"
import { RUN_BACKTEST_KEY, useRunBacktest } from "./useRunBacktest"

export type RunStage = "idle" | "running" | "loading" | "done"

/** Eases from `from` toward `to` (never reaching it) over time constant `tau` ms. */
export function eased(ms: number, from: number, to: number, tau: number) {
  return from + (to - from) * (1 - Math.exp(-Math.max(0, ms) / tau))
}

// shortcut: one backtest is a single request that reports no progress, so the line eases
// toward 90% while it runs and 99% while results load, then counts up to 100 when they are
// in; drive it from the server if the API ever streams progress.
/** How long the line takes to fill once results are in. */
export const DONE_MS = 500
/** `from` is where the dial stood when this stage began, so it never jumps (2026-12-11). */
export function stagePct(stage: RunStage, ms: number, from = 0) {
  if (stage === "idle") return 0
  if (stage === "done") return from + (100 - from) * Math.min(1, Math.max(0, ms) / DONE_MS)
  return stage === "running" ? eased(ms, 0, 90, 3000) : eased(ms, from, 99, 1500)
}
/** The line's last value. The first run's and the one laid over the chart are two
 *  components, so the second picks up from here instead of starting at 90 or 100. */
let lastPct = 0

const STEP: Record<RunStage, string> = { idle: "", running: "Running strategy…", loading: "Loading chart…", done: "Done" }

/** The run's progress as a thin line, and its step in small text: no percent, nothing to watch. */
function useStagePct(stage: RunStage) {
  const [t0, setT0] = useState(() => performance.now())
  const [now, setNow] = useState(t0)
  const [from, setFrom] = useState(() => (stage === "running" ? 0 : lastPct))
  useEffect(() => {
    const start = performance.now()
    setT0(start); setNow(start); setFrom(stage === "running" ? 0 : lastPct)
    if (stage === "idle") return
    const id = setInterval(() => setNow(performance.now()), stage === "done" ? 30 : 100)
    const stop = stage === "done" ? setTimeout(() => clearInterval(id), DONE_MS + 100) : undefined
    return () => { clearInterval(id); clearTimeout(stop) }
  }, [stage])
  const pct = stagePct(stage, now - t0, from)
  lastPct = pct
  return pct
}

export function RunProgress({ stage }: { stage: RunStage }) {
  const pct = useStagePct(stage)
  return (
    <>
      <div className="run-bar" role="progressbar" aria-label={STEP[stage] || "Backtest"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <i style={{ width: `${pct}%` }} />
      </div>
      {stage !== "done" && <span className="run-step">{STEP[stage]}</span>}
    </>
  )
}

export function RunGauge({ stage }: { stage: RunStage }) {
  if (stage === "idle") {
    return (
      <div className="run-empty" data-testid="run-gauge" data-stage={stage}>
        <ChartCandlestick size={36} strokeWidth={1.4} aria-hidden />
        <h2>No backtest yet</h2>
        <RunLine />
        <RunButton />
        {/* Saved configurations, here since 2026-11-29. */}
        <div className="run-saved"><SavedConfigsPanel /></div>
      </div>
    )
  }
  // Placeholders in the results' own layout: the metrics row, then the chart.
  return (
    <div className="run-skel" data-testid="run-gauge" data-stage={stage} aria-busy="true">
      <RunProgress stage={stage} />
      <div className="sk-row">{Array.from({ length: 8 }, (_, i) => <span key={i} className="sk" />)}</div>
      <div className="sk-chart" />
    </div>
  )
}

/** The Run Backtest button (user, 2026-11-29: the sidebar's was removed for this one). Same request
 *  as every run (useRunBacktest), and the same guard: no run for a range the symbol has no data in. */
function RunButton() {
  const run = useRunBacktest()
  const busy = useIsMutating({ mutationKey: RUN_BACKTEST_KEY }) > 0
  const c = useConfigStore()
  const { data: symbols } = useQuery({ queryKey: ["symbols", c.dataSource], queryFn: () => api.symbols(c.dataSource) })
  const coverage = symbols?.find((s) => s.symbol === c.symbol)?.coverage ?? []
  const rangeOk = coverage.length === 0 || coverage.some((w) => c.startDate <= w.end && c.endDate >= w.start)
  return (
    <>
      <Button disabled={busy || !rangeOk} onClick={() => run.mutate()}>
        <Play size={15} /> {busy ? "Running…" : "Run Backtest"}
      </Button>
      {!rangeOk && <p className="run-err">No {c.symbol} data in this range</p>}
      {run.isError && <p className="run-err">{(run.error as Error).message}</p>}
    </>
  )
}

/** What the run will use, in one line: the sidebar's settings, read back live. */
function RunLine() {
  const c = useConfigStore()
  const { data: strategies } = useQuery({ queryKey: ["strategies"], queryFn: api.strategies })
  const strategy = strategies?.find((s) => s.id === c.strategyId)?.label ?? c.strategyId
  return (
    <div className="run-line">
      <b>{c.symbol}</b> · {c.timeframe} · {strategy} · {c.startDate} → {c.endDate} · {c.session24h ? "24h" : `${c.sessionStart}–${c.sessionEnd}`}
    </div>
  )
}
