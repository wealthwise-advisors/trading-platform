// The Market Grid's "Composite" card: sir's Macro / Meso / Micro / Global Volume Profile
// composite (email 2026-12-08), each timeframe profiled over the current session only (sir, same day).
import { useMemo, useState } from "react"

import { Card } from "@/components/ui/card"
import { InfoDot } from "@/components/ui/info-dot"
import { SectionHeader } from "@/components/SectionHeader"
import { atr } from "@/lib/emaCluster"
import { computeComposite, DEFAULT_C, REGIMES, TIERS, type CompositeOptions, type TfLevels, type TierName } from "@/lib/composite"
import type { VPResult } from "@/lib/volumeProfile"

const TIER_LABEL: Record<TierName, string> = { macro: "Macro", meso: "Meso", micro: "Micro" }
const TIER_COLOR: Record<TierName, string> = { macro: "#a78bfa", meso: "#38bdf8", micro: "#f472b6" }
/** Upper-cased labels turn ε into E and σ into Σ: keep Greek letters in their own case. */
const greek = (t: string) => t.split(/([εσΔ])/).map((part, i) =>
  /^[εσ]$/.test(part) ? <span key={i} className="normal-case">{part}</span> : part)
const px = (x: number | null | undefined) => (x == null ? "—" : x.toFixed(2))
const yes = (b: boolean | null | undefined) =>
  b == null ? <span className="text-muted-foreground">—</span>
    : b ? <span style={{ color: "#22c55e" }}>Yes</span> : <span style={{ color: "#ef4444" }}>No</span>

/** V(POC): the volume in the profile's POC bucket. */
function levelsOf(p: VPResult | null | undefined): TfLevels | undefined {
  if (!p || p.poc == null) return undefined
  return { poc: p.poc, vah: p.vah, val: p.val, pocVolume: p.volumes.length ? Math.max(...p.volumes) : null }
}

export function CompositePanel({ profileFor, bars15 }: {
  /** One timeframe's profile over the current session (null when it is not in the session). */
  profileFor: (tf: string) => VPResult | null | undefined
  /** The 15m pane's bars, for ATR(14). */
  bars15: ReadonlyArray<{ h: number; l: number; c: number }> | undefined
}) {
  const [open, setOpen] = useState(true)
  const [opts, setOpts] = useState<Required<CompositeOptions>>({ c: DEFAULT_C, tierWeighting: "equal", globalWeighting: "tier" })

  const tfs = [...TIERS.macro, ...TIERS.meso, ...TIERS.micro]
  const levels = Object.fromEntries(tfs.map((tf) => [tf, levelsOf(profileFor(tf))]).filter(([, l]) => l)) as Record<string, TfLevels>
  const atr15 = useMemo(() => {
    const a = bars15 && bars15.length ? atr(bars15, 14) : []
    return a.length ? a[a.length - 1] : null
  }, [bars15])
  const r = computeComposite(levels, atr15, opts)
  const missing = tfs.filter((tf) => !levels[tf])
  const regime = REGIMES[r.regime]

  const sel = (label: string, value: string, choices: [string, string][], set: (v: string) => void) => (
    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
      {label}
      <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}
              className="rounded-md border border-[color:var(--hairline-mid)] bg-transparent px-1.5 py-0.5 text-[11px] text-foreground">
        {choices.map(([v, t]) => <option key={v} value={v} className="bg-[var(--popover)]">{t}</option>)}
      </select>
    </label>
  )

  const tile = (label: string, value: React.ReactNode, sub?: React.ReactNode, info?: string) => (
    <div className="rounded-lg border border-[color:var(--hairline-soft)] p-2.5">
      <div className="flex items-center gap-1 text-[10.5px] uppercase tracking-wide text-muted-foreground">
        {greek(label)}{info && <InfoDot label={label}>{info}</InfoDot>}
      </div>
      <div className="mt-1 font-mono text-[14px] font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  )

  return (
    <Card className="p-0 border border-[color:var(--hairline-soft)] overflow-hidden" data-testid="composite-panel">
      <SectionHeader title="Composite — Macro · Meso · Micro · Global" collapsed={!open} onToggle={() => setOpen((v) => !v)}
        tools={<InfoDot label="Composite">
          Every timeframe&rsquo;s Volume Profile (POC, VA High, VA Low) over the current session only, grouped into tiers:
          Macro 1h · 45m · 30m, Meso 25m · 20m · 15m · 10m, Micro 5m · 3m · 1m (35m left out). Tier POC = simple average.
          Global: tier-balanced 50% Macro · 35% Meso · 15% Micro, or the simple average of all 10.
          ε = c × ATR(14) of 15m. Regimes and formulas follow sir&rsquo;s email and answers of 8 Dec 2026.
        </InfoDot>} />
      {open && (
        <div className="space-y-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2" data-testid="composite-regime">
              <span className="rounded-full px-3 py-1 text-[12px] font-semibold text-white" style={{ background: regime.color }}>{regime.name}</span>
              <span className="text-[12px] text-muted-foreground">{regime.meaning}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {sel("c", String(opts.c), [["0.15", "0.15"], ["0.2", "0.20"], ["0.25", "0.25"]], (v) => setOpts({ ...opts, c: Number(v) }))}
              {sel("Global", opts.globalWeighting, [["tier", "Tier-balanced"], ["equal", "All timeframes"]],
                   (v) => setOpts({ ...opts, globalWeighting: v as "equal" | "tier" }))}
            </div>
          </div>

          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-muted-foreground">
                {["Tier", "Timeframes", "POC", "VA High", "VA Low", "σ POC"].map((h) =>
                  <th key={h} className="p-1.5 font-medium">{greek(h)}</th>)}
              </tr>
            </thead>
            <tbody className="font-mono">
              {(Object.keys(TIERS) as TierName[]).map((t) => {
                const c = r.tiers[t]
                return (
                  <tr key={t} className="border-t border-[color:var(--hairline-soft)]" data-testid={`composite-${t}`}>
                    <td className="p-1.5 font-sans font-semibold" style={{ color: TIER_COLOR[t] }}>{TIER_LABEL[t]}</td>
                    <td className="p-1.5 font-sans">
                      {TIERS[t].map((tf) => (
                        <span key={tf} className={`mr-1.5 ${levels[tf] ? "" : "text-muted-foreground line-through"}`}>{tf}</span>
                      ))}
                    </td>
                    <td className="p-1.5">{px(c?.poc)}</td>
                    <td className="p-1.5" style={{ color: "#ef4444" }}>{px(c?.vah)}</td>
                    <td className="p-1.5" style={{ color: "#3b82f6" }}>{px(c?.val)}</td>
                    <td className="p-1.5">{px(c?.sigma)}</td>
                  </tr>
                )
              })}
              <tr className="border-t border-[color:var(--hairline-mid)]" data-testid="composite-global">
                <td className="p-1.5 font-sans font-semibold" style={{ color: "#facc15" }}>Global</td>
                <td className="p-1.5 font-sans">{r.global ? `${r.global.tfs.length} timeframes` : "—"}</td>
                <td className="p-1.5">{px(r.global?.poc)}</td>
                <td className="p-1.5" style={{ color: "#ef4444" }}>{px(r.global?.vah)}</td>
                <td className="p-1.5" style={{ color: "#3b82f6" }}>{px(r.global?.val)}</td>
                <td className="p-1.5">—</td>
              </tr>
            </tbody>
          </table>
          {missing.length > 0 && (
            <div className="text-[11px] text-amber-400">Not in this session: {missing.join(", ")}</div>
          )}

          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {tile("ε threshold", px(r.epsilon), `ATR(14) 15m ${px(r.atr15)} × ${opts.c}`,
                  "The largest POC distance still counted as one price: c × the 15-minute ATR(14).")}
            {tile("ΔPOC Macro–Meso", px(r.anchor?.deltaPoc), <>Converged {yes(r.anchor?.converged)} · Tight {yes(r.anchor?.tight)}</>,
                  "|Macro POC − Meso POC|. Converged when it is within ε; Tight when each tier's own POCs have σ within ε.")}
            {tile("Anchor zone", r.anchor?.converged ? `${px(r.anchor.low)} – ${px(r.anchor.high)}` : "—",
                  r.anchor?.converged ? `Core ${px(r.anchor.core)}` : "Macro and Meso not converged",
                  "When Macro and Meso converge: the zone between their POCs, core at the midpoint.")}
            {tile("Skew", r.skew == null ? "—" : r.skew.toFixed(2), "(Micro POC − Macro POC) / ATR",
                  "Positive: short-term value above long-term value. Negative: below.")}
            {tile("ΔPOC tiers", px(r.spread?.deltaPocTiers), <>Aligned {yes(r.spread?.aligned)}</>,
                  "Highest minus lowest of the Macro, Meso and Micro POCs. Aligned when it is within ε and MAD within ½ε.")}
            {tile("MAD Global", px(r.spread?.mad), "mean |POC − Global POC|",
                  "How tightly every timeframe's POC sits around the Global POC.")}
            {tile("Value overlap", r.overlap?.valid ? `${px(r.overlap.val)} – ${px(r.overlap.vah)}` : "None",
                  "Macro ∩ Meso ∩ Global value areas",
                  "The price zone inside the Macro, Meso and Global value areas at once.")}
            {tile("R overlap", r.overlap?.ratio == null ? "—" : `${Math.round(r.overlap.ratio * 100)}%`,
                  "≥ 65% high consensus · < 30% disconnected",
                  "The shared zone as a share of the Global value area.")}
          </div>
        </div>
      )}
    </Card>
  )
}
