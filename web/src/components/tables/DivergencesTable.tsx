// Every CVD divergence on every timeframe, one row each (2026-12-03: in the Data panel the
// list was too long; a table with columns reads like the Trade Log).
import { useMemo, useState } from "react"
import { cursorTimeLabel } from "@/lib/chartReadout"
import { divergenceRows } from "@/lib/cvdDivergence"
import { useStudySettings } from "@/store/studySettingsStore"
import { useZoneOffset } from "@/lib/sessionZone"
import type { TimeframeDivergences } from "@/features/backtest/useTimeframeDivergences"
import { StatTile } from "@/components/cards/StatTile"
import { Badge } from "@/components/ui/badge"
import { ArrowDownRight, ArrowUpRight, Layers, Sigma, Zap } from "lucide-react"

const COUNTS = ["All", "10 Leg", "3 Leg", "1 Leg"] as const

/** "Swing E · 10 Leg 13 (high)": the swing small above, the point below. */
function Stacked({ text }: { text: string }) {
  const k = text.indexOf(" · ")
  // the point's name ("3 Leg liv") in a face whose "l" has a tail, not the UI font's "I" look-alike (2026-12-13)
  const num = { fontFamily: "Trebuchet MS, Consolas, monospace" }
  return k < 0 ? <span style={num}>{text}</span> : <><div className="text-xs text-muted-foreground" style={num}>{text.slice(0, k)}</div><span style={num}>{text.slice(k + 3)}</span></>
}

export function DivergencesTable({ data, note }: { data: TimeframeDivergences | null; note?: string }) {
  const div = useStudySettings((st) => st.s.div)
  const zone = useZoneOffset((z) => z.offset)
  const [tf, setTf] = useState("All")
  const [count, setCount] = useState<(typeof COUNTS)[number]>("All")
  const rows = useMemo(() => data ? divergenceRows(data, (t) => {
    // Bar times arrive in Eastern; shown in the chart's zone, as on the chart.
    const ms = Date.parse(`${t.slice(0, 19)}Z`) + zone * 60_000
    return cursorTimeLabel(new Date(ms).toISOString().slice(0, 19))
  }) : [], [data, zone])
  if (!data) return <p className="text-muted-foreground p-4">Loading the timeframes…</p>
  const shown = rows.filter((r) => (tf === "All" || r.tf === tf) && (count === "All" || r.level === count))

  const chip = (on: boolean) => `px-2 py-0.5 rounded border text-xs ${on
    ? "border-[color:var(--accent)] text-[color:var(--accent)]" : "border-[color:var(--hairline-soft)] text-muted-foreground"}`
  const bull = rows.filter((r) => r.type === "Bullish").length
  const withAny = data.filter((d) => rows.some((r) => r.tf === d.tf)).map((d) => d.tf)
  return (
    <div>
      {/* At a glance, in the app's own tiles. */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <StatTile Icon={Sigma} label="Divergences" value={String(rows.length)} delta="every timeframe, 10 · 3 · 1 Leg" />
        <StatTile Icon={ArrowUpRight} label="Bullish" value={String(bull)} tone="good" />
        <StatTile Icon={ArrowDownRight} label="Bearish" value={String(rows.length - bull)} tone="bad" />
        <StatTile Icon={Zap} label="Strong" value={String(rows.filter((r) => r.strong).length)} delta={`strength over ${div.strongAbove}`} />
        <StatTile Icon={Layers} label="Timeframes" value={`${withAny.length} of ${data.length}`} delta={withAny.join(" · ") || "none"} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-xs">
        <div className="flex items-center gap-1" role="group" aria-label="Timeframe">
          <span className="text-muted-foreground mr-1">Timeframe</span>
          {["All", ...data.map((r) => r.tf)].map((x) => (
            <button key={x} type="button" className={chip(tf === x)} aria-pressed={tf === x} onClick={() => setTf(x)}>
              {x}{x !== "All" ? ` (${rows.filter((r) => r.tf === x).length})` : ""}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Swing count">
          <span className="text-muted-foreground mr-1">Swings</span>
          {COUNTS.map((x) => (
            <button key={x} type="button" className={chip(count === x)} aria-pressed={count === x} onClick={() => setCount(x)}>{x}</button>
          ))}
        </div>
      </div>
      {note && <p className="text-xs text-muted-foreground mb-2 px-1">{note}</p>}
      {!shown.length ? <p className="text-muted-foreground p-4">No CVD divergence here.</p> : (
        <div className="overflow-x-auto rounded-lg border border-[color:var(--hairline-soft)] max-h-[520px] overflow-y-auto">
          <table className="w-full text-sm" data-testid="divergences-table">
            <thead className="bg-[var(--surface-2)] text-muted-foreground sticky top-0">
              <tr>
                <th className="text-left p-2 font-medium">Timeframe</th>
                <th className="text-left p-2 font-medium">Type</th>
                <th className="text-left p-2 font-medium">From point</th>
                <th className="text-left p-2 font-medium">To point</th>
                <th className="text-left p-2 font-medium">Inside</th>
                <th className="text-left p-2 font-medium">Time</th>
                <th className="text-right p-2 font-medium">Price</th>
                <th className="text-right p-2 font-medium">CVD</th>
                <th className="text-right p-2 font-medium">Strength</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const color = r.type === "Bullish" ? div.bull : div.bear
                return (
                  <tr key={i} className="border-t border-[color:var(--hairline-soft)] align-top hover:bg-[var(--surface-2)] transition-colors">
                    <td className="p-2 whitespace-nowrap">{r.tf}<div className="text-xs text-muted-foreground">{r.level}</div></td>
                    <td className="p-2 whitespace-nowrap">
                      <Badge style={{ background: `color-mix(in srgb, ${color} 22%, transparent)`, color }}>{r.type}</Badge>
                      <div className="text-xs text-muted-foreground mt-0.5">{r.kind}</div>
                    </td>
                    <td className="p-2 whitespace-nowrap"><Stacked text={r.from} /></td>
                    <td className="p-2 whitespace-nowrap"><Stacked text={r.to} /></td>
                    <td className="p-2 whitespace-nowrap text-muted-foreground">{r.inside || "—"}</td>
                    <td className="p-2 whitespace-nowrap">{r.time.split(" → ")[0]}<div className="text-xs text-muted-foreground">→ {r.time.split(" → ")[1]}</div></td>
                    <td className="p-2 text-right whitespace-nowrap">{r.price}<div className="text-xs text-muted-foreground">{r.priceMove}</div></td>
                    <td className="p-2 text-right whitespace-nowrap">{r.cvd}<div className="text-xs text-muted-foreground">{r.cvdMove}</div></td>
                    <td className="p-2 text-right whitespace-nowrap" style={r.strong ? { color, fontWeight: 600 } : undefined}>{r.strength}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
