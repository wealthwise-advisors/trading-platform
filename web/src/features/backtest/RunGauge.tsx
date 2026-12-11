// The Backtest page's console, where the "Configure your backtest ... Run Backtest" box was
// (user, 2026-11-28/29: a 0-100% dial, then "the dial should be like this" with a reference image).
import { useEffect, useState } from "react"
import { useIsMutating, useQuery } from "@tanstack/react-query"
import {
  CalendarDays, ChartColumn, ChartLine, Clock, Coins, Database, FileText, ListChecks, Play, Settings, Timer, Workflow,
} from "lucide-react"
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

// shortcut: one backtest is a single request that reports no progress, so the dial eases
// toward 90% while it runs and 99% while results load, then counts up to 100 when they are
// in; drive it from the server if the API ever streams progress.
/** How long the dial takes to count up to 100 once results are in. */
export const DONE_MS = 500
/** `from` is where the dial stood when this stage began, so it never jumps (2026-12-11). */
export function stagePct(stage: RunStage, ms: number, from = 0) {
  if (stage === "idle") return 0
  if (stage === "done") return from + (100 - from) * Math.min(1, Math.max(0, ms) / DONE_MS)
  return stage === "running" ? eased(ms, 0, 90, 3000) : eased(ms, from, 99, 1500)
}
/** The dial's last value. The first run's dial and the one laid over the chart are two
 *  components, so the second picks up from here instead of starting at 90 or 100. */
let lastPct = 0

const CAPTION: Record<RunStage, string> = { idle: "IDLE", running: "RUNNING", loading: "LOADING", done: "COMPLETE" }

// ── The dial ────────────────────────────────────────────────────────────────
// Neon loading dial after the user's reference image (2026-11-29): blue glow rim, a dashed
// ring, a magenta-to-violet progress band, a pointer riding the band, and an
// equaliser under the readout. Its own face, so it no longer looks like the Market Grid's Gauge.
const START = 135, SWEEP = 270, BAND = 72
const pt = (r: number, d: number) => [60 + r * Math.cos((d * Math.PI) / 180), 60 + r * Math.sin((d * Math.PI) / 180)] as const
const arcPath = (r: number, a: number, b: number) => {
  const [x1, y1] = pt(r, a), [x2, y2] = pt(r, b)
  return `M ${x1} ${y1} A ${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x2} ${y2}`
}
/** Magenta at 0 to violet at 100. */
const bandColor = (f: number) => `hsl(${Math.round(305 - 50 * f)} 90% ${Math.round(68 - 8 * f)}%)`
/** Equaliser column heights (fixed pattern); columns light left to right with the value. */
const EQ = [3, 5, 4, 7, 6, 8, 5, 6, 4]

export function Dial({ pct, caption, busy }: { pct: number; caption: string; busy: boolean }) {
  const v = Math.min(100, Math.max(0, pct))
  const at = START + (SWEEP * v) / 100
  const [px, py] = pt(47.5, at), [bx1, by1] = pt(32, at - 3), [bx2, by2] = pt(32, at + 3)
  return (
    <svg viewBox="0 0 120 120" width={260} height={260} role="progressbar" aria-valuemin={0} aria-valuemax={100}
         aria-valuenow={Math.round(v)} aria-label={caption} fontFamily="'Times New Roman', Times, serif">
      <defs>
        <filter id="rd-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <radialGradient id="rd-face" cx="50%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#3b1d5e" /><stop offset="55%" stopColor="#0d1030" /><stop offset="100%" stopColor="#060818" />
        </radialGradient>
      </defs>

      {/* Blue neon rim. */}
      <circle cx="60" cy="60" r="57" fill="#070a1f" stroke="#3b82f6" strokeWidth="1.4" filter="url(#rd-glow)" />
      <circle cx="60" cy="60" r="54.5" fill="none" stroke="#60a5fa" strokeOpacity="0.25" strokeWidth="0.5" />
      {/* Radial bars round the edge, dim; they brighten up to the value. */}
      {Array.from({ length: 60 }, (_, i) => {
        const d = START + (SWEEP * i) / 59
        const [x1, y1] = pt(49.5, d), [x2, y2] = pt(53.5, d)
        const lit = (i / 59) * 100 <= v && v > 0
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={lit ? "#93c5fd" : "#1e3a8a"}
                     strokeWidth="1.5" strokeOpacity={lit ? 0.95 : 0.7} />
      })}
      {/* Dashed ring; it turns while a run is working. */}
      <g className={busy ? "run-gauge-scan" : undefined}>
        <circle cx="60" cy="60" r="46.5" fill="none" stroke="#f0abfc" strokeOpacity="0.55" strokeWidth="0.9" strokeDasharray="2.6 2.4" />
      </g>
      {/* Progress band: dim violet track, magenta-to-violet blocks lit up to the value. */}
      {Array.from({ length: BAND }, (_, i) => {
        const a = START + (SWEEP * i) / BAND, b = START + (SWEEP * (i + 1)) / BAND - 0.8
        const lit = (i / BAND) * 100 < v
        return <path key={i} d={arcPath(40, a, b)} fill="none" stroke={lit ? bandColor(i / BAND) : "#2e1065"}
                     strokeWidth="6" strokeOpacity={lit ? 1 : 0.8} filter={lit ? "url(#rd-glow)" : undefined} />
      })}
      {/* Scale numbers just inside the band. */}
      {[0, 25, 50, 75, 100].map((n) => {
        const [x, y] = pt(32.5, START + (SWEEP * n) / 100)
        return <text key={n} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize="4.6" fill="#c4b5fd">{n}</text>
      })}

      {/* Inner face with its blue rim. */}
      <circle cx="60" cy="60" r="27" fill="url(#rd-face)" stroke="#3b82f6" strokeWidth="1" filter="url(#rd-glow)" />
      <text x="60" y="55" textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="700" fill="#fbe8ff"
            style={{ fontVariantNumeric: "tabular-nums", filter: "drop-shadow(0 0 2px #e879f9)" }}>{v.toFixed(1)}%</text>
      <text x="60" y="65" textAnchor="middle" dominantBaseline="central" fontSize="4.4" fontWeight="700"
            letterSpacing="0.6" fill="#60a5fa">{caption}{busy ? "…" : ""}</text>
      {/* Equaliser: columns light with the value. */}
      {EQ.map((h, i) => (
        <rect key={i} x={50.6 + i * 2.2} y={77 - h} width="1.6" height={h} rx="0.3"
              fill={(i / EQ.length) * 100 < v ? "#e879f9" : "#4c1d95"} fillOpacity={(i / EQ.length) * 100 < v ? 1 : 0.6} />
      ))}

      {/* Pointer: a slim needle from the inner rim out across the band, at the value. */}
      <polygon points={`${bx1},${by1} ${px},${py} ${bx2},${by2}`} fill="#fdf4ff" filter="url(#rd-glow)"
               style={{ transition: "all 240ms cubic-bezier(0.22,1,0.36,1)" }} />
      <circle cx={pt(32, at)[0]} cy={pt(32, at)[1]} r="1.6" fill="#f0abfc" />
    </svg>
  )
}

export function RunGauge({ stage }: { stage: RunStage }) {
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
  return (
    <div className="run-hud" data-testid="run-gauge" data-stage={stage}>
      <div className="run-hud-frame">
        <header>
          <span><ChartColumn size={15} /> AutoTrader · Backtest Console</span>
          <span data-stage={stage}>{CAPTION[stage]}</span>
        </header>
        <div className="run-hud-row">
          <RunConfigPanel />
          <div className="run-hud-dialcol flex flex-col items-center gap-3">
            <i className="run-hud-node" style={{ right: "calc(100% + 47px)" }} aria-hidden />
            <i className="run-hud-node" style={{ left: "calc(100% + 47px)" }} aria-hidden />
            <Dial pct={pct} caption={CAPTION[stage]} busy={stage === "running" || stage === "loading"} />
            <div className="run-gauge-tag">BACKTEST · {CAPTION[stage]}</div>
            {/* Not on the brief 100% flash over fresh results: the sidebar's button is the one there. */}
            {stage !== "done" && <RunButton />}
          </div>
          <SequencePanel stage={stage} pct={pct} />
        </div>
        {/* Saved configurations, moved here from the sidebar (user, 2026-11-29). */}
        {stage === "idle" && <footer className="run-hud-saved"><SavedConfigsPanel /></footer>}
      </div>
    </div>
  )
}

/** The Run Backtest button on the start page (user, 2026-11-29: "on the sidebar run backtest,
 *  remove it ... it is already there below the dial"). Same request as every run (useRunBacktest),
 *  and the same guard the sidebar had: no run for a range the symbol has no data in. */
function RunButton() {
  const run = useRunBacktest()
  const busy = useIsMutating({ mutationKey: RUN_BACKTEST_KEY }) > 0
  const c = useConfigStore()
  const { data: symbols } = useQuery({ queryKey: ["symbols", c.dataSource], queryFn: () => api.symbols(c.dataSource) })
  const coverage = symbols?.find((s) => s.symbol === c.symbol)?.coverage ?? []
  const rangeOk = coverage.length === 0 || coverage.some((w) => c.startDate <= w.end && c.endDate >= w.start)
  return (
    <>
      <Button className="run-hud-btn" disabled={busy || !rangeOk} onClick={() => run.mutate()}>
        <Play size={15} /> {busy ? "Running…" : "Run Backtest"}
      </Button>
      {!rangeOk && <p className="run-hud-err">No {c.symbol} data in this range</p>}
      {run.isError && <p className="run-hud-err">{(run.error as Error).message}</p>}
    </>
  )
}

/** What the next (or current) run will use: the sidebar's settings, read back live. */
function RunConfigPanel() {
  const c = useConfigStore()
  const { data: strategies } = useQuery({ queryKey: ["strategies"], queryFn: api.strategies })
  const rows: [typeof Clock, string, string][] = [
    [ChartLine, "Instrument", c.symbol],
    [Clock, "Timeframe", c.timeframe],
    [Database, "Data", c.dataSource],
    [Workflow, "Strategy", strategies?.find((s) => s.id === c.strategyId)?.label ?? c.strategyId],
    [CalendarDays, "Range", `${c.startDate} → ${c.endDate}`],
    [Timer, "Session", c.session24h ? "24h" : `${c.sessionStart}–${c.sessionEnd}`],
    [Coins, "Capital", `$${c.initialCapital.toLocaleString()}`],
    [FileText, "Contracts", String(c.contractsPerTrade)],
  ]
  return (
    <section className="run-hud-panel" aria-label="Run configuration">
      <h3><Settings size={15} /> Run Config</h3>
      <dl>{rows.map(([Icon, k, v]) => <div key={k}><dt><Icon size={14} /> {k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  )
}

/** The run's real steps; each diamond lights as the stage passes it. */
const STEPS: { label: string; at: RunStage }[] = [
  { label: "Run strategy on server", at: "running" },
  { label: "Load trades & chart data", at: "loading" },
  { label: "Results ready", at: "done" },
]
const ORDER: RunStage[] = ["idle", "running", "loading", "done"]

function SequencePanel({ stage, pct }: { stage: RunStage; pct: number }) {
  const now = ORDER.indexOf(stage)
  return (
    <section className="run-hud-panel" aria-label="Run sequence">
      <h3><ListChecks size={15} /> Sequence</h3>
      <ol>
        {STEPS.map((s) => {
          const at = ORDER.indexOf(s.at)
          const state = at < now || stage === "done" ? "done" : at === now ? "active" : "wait"
          return <li key={s.label} data-state={state}>{s.label}</li>
        })}
      </ol>
      <div className="run-hud-hatch" aria-hidden><i style={{ width: `${pct}%` }} /></div>
      <p><Clock size={13} /> {stage === "idle" ? "Awaiting Run Backtest" : stage === "done" ? "Charts loaded" : "Working…"}</p>
    </section>
  )
}
