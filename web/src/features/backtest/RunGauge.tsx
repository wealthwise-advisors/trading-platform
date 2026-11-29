// The Backtest page's dial, where the "Configure your backtest ... Run Backtest" box was
// (user, 2026-11-28: "a loading sign ... 100 percentage loading style, like this").
import { useEffect, useState } from "react"
import { Gauge } from "@/components/ui/gauge"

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

/** The instrument bezel round the dial: a dashed outer ring and two blue arcs underneath. Static. */
function Bezel() {
  const arc = (r: number, from: number, to: number) => {
    const p = (d: number) => [60 + r * Math.cos((d * Math.PI) / 180), 60 + r * Math.sin((d * Math.PI) / 180)]
    const [x1, y1] = p(from), [x2, y2] = p(to)
    return `M ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2}`
  }
  return (
    <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full" aria-hidden>
      <circle cx="60" cy="60" r="58" fill="none" stroke="#3b82f6" strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="3.2 2.2" />
      <circle cx="60" cy="60" r="55" fill="none" stroke="#38bdf8" strokeOpacity="0.18" strokeWidth="0.6" />
      <path d={arc(55, 40, 140)} fill="none" stroke="#38bdf8" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.85" />
      <path d={arc(51.5, 62, 118)} fill="none" stroke="#2563eb" strokeWidth="1.1" strokeLinecap="round" strokeOpacity="0.8" />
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

  return (
    <div className="flex h-full items-center justify-center p-8" data-testid="run-gauge" data-stage={stage}>
      <div className="relative grid place-items-center" style={{ width: 360, height: 360 }}>
        <Bezel />
        <Gauge value={stagePct(stage, now - t0)} size={292} sub={CAPTION[stage]} />
      </div>
    </div>
  )
}
