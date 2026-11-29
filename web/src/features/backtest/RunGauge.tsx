// The Backtest page's dial, where the "Configure your backtest ... Run Backtest" box was
// (user, 2026-11-28: "a loading sign ... 100 percentage loading style, like this").
import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Gauge } from "@/components/ui/gauge"
import { api } from "@/lib/api"
import { useConfigStore } from "@/store/configStore"

export type RunStage = "idle" | "running" | "loading" | "done"

/** Eases from `from` toward `to` (never reaching it) over time constant `tau` ms. */
export function eased(ms: number, from: number, to: number, tau: number) {
  return from + (to - from) * (1 - Math.exp(-Math.max(0, ms) / tau))
}

// shortcut: one backtest is a single request that reports no progress, so the dial eases
// toward 90% while it runs and 99% while results load, then shows 100 when they are in;
// drive it from the server if the API ever streams progress.
export function stagePct(stage: RunStage, ms: number) {
  if (stage === "idle") return 0
  if (stage === "done") return 100
  return stage === "running" ? eased(ms, 0, 90, 3000) : eased(ms, 90, 99, 1500)
}

/** Short enough to sit inside the dial's face. */
const CAPTION: Record<RunStage, string> = { idle: "IDLE", running: "RUNNING", loading: "LOADING", done: "COMPLETE" }

const SEGMENTS = 48
const p = (r: number, d: number) => [60 + r * Math.cos((d * Math.PI) / 180), 60 + r * Math.sin((d * Math.PI) / 180)]
const arc = (r: number, from: number, to: number) => {
  const [x1, y1] = p(r, from), [x2, y2] = p(r, to)
  return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`
}

/** The HUD bezel round the dial. The outer segments light with the reading, and the
 *  scanner arc turns only while a run is in flight, so both say something. */
function Bezel({ pct, busy }: { pct: number; busy: boolean }) {
  return (
    <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full" aria-hidden>
      {/* Segment ring: one dash per 1/48th, lit up to the value, clockwise from the top. */}
      {Array.from({ length: SEGMENTS }, (_, i) => {
        const d = -90 + (360 / SEGMENTS) * i
        const lit = (i / SEGMENTS) * 100 < pct
        return (
          <path key={i} d={arc(57, d + 1.4, d + 360 / SEGMENTS - 1.4)} fill="none"
                stroke={lit ? "#22d3ee" : "#1e3a5f"} strokeWidth="2.4"
                strokeOpacity={lit ? 0.95 : 0.6}
                style={lit ? { filter: "drop-shadow(0 0 1.5px #22d3ee)" } : undefined} />
        )
      })}
      {/* Fine reticle ring with cardinal ticks. */}
      <circle cx="60" cy="60" r="53" fill="none" stroke="#38bdf8" strokeOpacity="0.22" strokeWidth="0.5" />
      {[0, 90, 180, 270].map((d) => {
        const [x1, y1] = p(50.5, d), [x2, y2] = p(54.5, d)
        return <line key={d} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#67e8f9" strokeWidth="0.9" strokeOpacity="0.8" />
      })}
      {/* Scanner: a short bright arc sweeping the reticle while the run is working. */}
      {busy && (
        <g className="run-gauge-scan">
          <path d={arc(53, -90, -30)} fill="none" stroke="#67e8f9" strokeWidth="1.2" strokeLinecap="round" strokeOpacity="0.9" />
        </g>
      )}
    </svg>
  )
}

export function RunGauge({ stage }: { stage: RunStage }) {
  const [t0, setT0] = useState(() => performance.now())
  const [now, setNow] = useState(t0)
  useEffect(() => {
    const start = performance.now()
    setT0(start); setNow(start)
    if (stage !== "running" && stage !== "loading") return
    const id = setInterval(() => setNow(performance.now()), 100)
    return () => clearInterval(id)
  }, [stage])

  const pct = stagePct(stage, now - t0)
  return (
    <div className="run-hud" data-testid="run-gauge" data-stage={stage}>
      <div className="run-hud-frame">
      <header><span>AutoTrader · Backtest Console</span><span data-stage={stage}>{CAPTION[stage]}</span></header>
      <div className="run-hud-row">
      <RunConfigPanel />
      <div className="flex flex-col items-center gap-3">
        <div className="relative grid place-items-center" style={{ width: 250, height: 250 }}>
          <Bezel pct={pct} busy={stage === "running" || stage === "loading"} />
          <Gauge value={pct} size={196} sub={CAPTION[stage]} />
        </div>
        <div className="run-gauge-tag">BACKTEST · {CAPTION[stage]}</div>
      </div>
      <SequencePanel stage={stage} />
      </div>
      </div>
    </div>
  )
}

/** What the next (or current) run will use: the sidebar's settings, read back. */
function RunConfigPanel() {
  const c = useConfigStore()
  const { data: strategies } = useQuery({ queryKey: ["strategies"], queryFn: api.strategies })
  const rows: [string, string][] = [
    ["Instrument", c.symbol],
    ["Timeframe", c.timeframe],
    ["Data", c.dataSource],
    ["Strategy", strategies?.find((s) => s.id === c.strategyId)?.label ?? c.strategyId],
    ["Range", `${c.startDate} → ${c.endDate}`],
    ["Session", `${c.sessionStart}–${c.sessionEnd}`],
    ["Capital", `$${c.initialCapital.toLocaleString()}`],
    ["Contracts", String(c.contractsPerTrade)],
  ]
  return (
    <section className="run-hud-panel" aria-label="Run configuration">
      <h3>Run Config</h3>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  )
}

/** The run's real steps; each lights as the stage passes it. */
const STEPS: { label: string; at: RunStage }[] = [
  { label: "Run strategy on server", at: "running" },
  { label: "Load trades & chart data", at: "loading" },
  { label: "Results ready", at: "done" },
]
const ORDER: RunStage[] = ["idle", "running", "loading", "done"]

function SequencePanel({ stage }: { stage: RunStage }) {
  const now = ORDER.indexOf(stage)
  return (
    <section className="run-hud-panel" aria-label="Run sequence">
      <h3>Sequence</h3>
      <ol>
        {STEPS.map((s) => {
          const at = ORDER.indexOf(s.at)
          const state = at < now || stage === "done" ? "done" : at === now ? "active" : "wait"
          return <li key={s.label} data-state={state}>{s.label}</li>
        })}
      </ol>
      <p>{stage === "idle" ? "Awaiting Run Backtest" : stage === "done" ? "Charts loaded" : "Working…"}</p>
    </section>
  )
}
