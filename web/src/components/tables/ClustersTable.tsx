// Sir's CVD divergence clusters (2026-12-17), over the CVD Divergences tab's table.
import { cursorTimeLabel } from "@/lib/chartReadout"
import { shiftTimes, useZoneOffset } from "@/lib/sessionZone"
import { useStudySettings } from "@/store/studySettingsStore"
import type { CvdClusters } from "@/features/backtest/useCvdClusters"
import { Badge } from "@/components/ui/badge"

export function ClustersTable({ data }: { data: CvdClusters }) {
  const div = useStudySettings((st) => st.s.div)
  const zone = useZoneOffset((z) => z.offset)
  const ok = data !== null && data !== "missing" ? data : null
  const rows = ok ? shiftTimes([...ok.clusters].reverse(), zone) : []
  return (
    <section className="mb-5" aria-label="CVD clusters">
      <h3 className="text-sm font-semibold mb-2">CVD Cluster{rows.length ? ` (${rows.length})` : ""}{ok?.from_day ? ` · from ${ok.from_day}` : ""}</h3>
      {data === null ? <p className="text-muted-foreground text-sm">Loading the timeframes…</p>
        : data === "missing" ? <p className="text-muted-foreground text-sm">Needs 1-minute data for this run.</p>
        : !rows.length ? <p className="text-muted-foreground text-sm">No cluster here.</p> : (
        <div className="overflow-x-auto rounded-lg border border-[color:var(--hairline-soft)]">
          <table className="w-full text-sm" data-testid="clusters-table">
            <thead className="bg-[var(--surface-2)] text-muted-foreground">
              <tr>
                {["Side", "1m point", "Candles closed", "Entry check from", "Timeframes"].map((h) => <th key={h} className="text-left p-2 font-medium">{h}</th>)}
                {["Price", "Score"].map((h) => <th key={h} className="text-right p-2 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const color = c.side === "Buy" ? div.bull : div.bear
                return (
                  <tr key={c.side + c.t} className="border-t border-[color:var(--hairline-soft)]">
                    <td className="p-2"><Badge style={{ background: `color-mix(in srgb, ${color} 22%, transparent)`, color }}>{c.side}</Badge></td>
                    <td className="p-2 whitespace-nowrap">{cursorTimeLabel(c.t)}</td>
                    <td className="p-2 whitespace-nowrap">{cursorTimeLabel(c.closed)}</td>
                    <td className="p-2 whitespace-nowrap">{cursorTimeLabel(c.enter)}</td>
                    <td className="p-2 whitespace-nowrap">{c.tfs.join(" · ")}</td>
                    <td className="p-2 text-right whitespace-nowrap">{c.price.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
                    <td className="p-2 text-right font-semibold">{c.score}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
