// Port of ui/components/charts.py's pnl_distribution() — histogram of trade
// P&L, colored green/red per bin so losing vs winning trades read at a glance.

import Plot from "@/lib/plot"
import { chartTheme } from "@/lib/chartTheme"
import { useThemeStore } from "@/store/themeStore"
import type { Data, Layout } from "plotly.js"
import type { TradeRecord } from "@/lib/types"
// Not imported from StatCard: those are var(--gain)/var(--loss) now, and a
// Plotly marker colour is written into an SVG attribute where var() resolves
// to nothing. Bar fills sit on the themed --chart-paper, which is what keeps
// them readable, so the hues themselves do not need to move.
const GOOD = "#22C55E"
const CRITICAL = "#EF4444"

// Chart chrome comes from the theme, not from a literal here. BG and GRID used
// to be module constants, which meant a light theme still painted a near-black
// rectangle in the middle of a white page -- a Plotly layout is a JavaScript
// object and no stylesheet can reach it. Series colours are NOT themed: see
// the note in lib/chartTheme.ts for why a trader's hues must not move.
const NBINS = 30

export function PnlDistributionChart({ trades }: { trades: TradeRecord[] }) {
  // Subscribing (rather than only calling chartTheme()) is what makes the
  // header toggle repaint an open chart: without it the plot keeps the
  // palette it was first built with until something else re-renders it.
  useThemeStore((st) => st.theme)
  const { paper: BG, grid: GRID, ink: INK } = chartTheme()
  if (!trades.length) {
    return <p className="text-muted-foreground p-4">No completed trades to analyze.</p>
  }

  const pnls = trades.map((t) => t.pnl)
  const min = Math.min(...pnls, 0)
  const max = Math.max(...pnls, 0)
  const span = max - min || 1
  const binWidth = span / NBINS
  const counts = new Array(NBINS).fill(0)
  for (const p of pnls) {
    const idx = Math.min(NBINS - 1, Math.max(0, Math.floor((p - min) / binWidth)))
    counts[idx]++
  }
  const centers = counts.map((_, i) => min + (i + 0.5) * binWidth)
  const colors = centers.map((c) => (c >= 0 ? GOOD : CRITICAL))

  const data: Data[] = [
    {
      type: "bar", x: centers, y: counts, marker: { color: colors },
      width: binWidth * 0.95, name: "Trade P&L",
      hovertemplate: "P&L: %{x:$,.0f}<br>Count: %{y}<extra></extra>",
    } as unknown as Data,
  ]

  const layout: Partial<Layout> = {
    title: { text: "Trade P&L Distribution", font: { size: 14, color: INK } },
    paper_bgcolor: BG, plot_bgcolor: BG, font: { color: INK },
    dragmode: "zoom", showlegend: false,
    margin: { l: 55, r: 20, t: 55, b: 45 },
    height: 380, autosize: true,
    shapes: [{ type: "line", xref: "x", yref: "paper", x0: 0, x1: 0, y0: 0, y1: 1,
               line: { color: "white", dash: "dash", width: 1 } }],
    xaxis: { title: { text: "P&L ($)" }, gridcolor: GRID, showgrid: true },
    yaxis: { title: { text: "Count" }, gridcolor: GRID, showgrid: true, fixedrange: false },
  }

  return (
    <Plot data={data} layout={layout} config={{ scrollZoom: true, displayModeBar: true, displaylogo: false }}
          style={{ width: "100%" }} useResizeHandler />
  )
}
