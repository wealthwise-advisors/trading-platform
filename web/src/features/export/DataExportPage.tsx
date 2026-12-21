// Standalone data export -- pick a symbol, timeframe, date range, and data
// source, then download the bars with every study the chart draws and its swing
// points as CSV/Excel/PDF/Word. Doesn't
// run a backtest; hits GET /api/data/export directly (api/routers/data_export.py).

import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useConfigStore } from "@/store/configStore"
import { useZoneOffset } from "@/lib/sessionZone"
import { ALL_CHART_TIMEFRAMES } from "@/lib/chartSetup"
import { emaDeltaFor } from "@/lib/emaCluster"
import { useStudySettings } from "@/store/studySettingsStore"
import { timeframeMinutes } from "@/features/backtest/useTimeframeDivergences"
import { CopyButton } from "@/components/ui/copy-button"
import { download } from "@/lib/download"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { DateField } from "@/components/ui/date-field"
import { lastWeekday } from "@/lib/dayRange"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { FileText, FileSpreadsheet, FileType, FileCode, Download } from "lucide-react"

const FORMATS = [
  { id: "csv", label: "CSV", icon: <FileText className="h-3.5 w-3.5 shrink-0" /> },
  { id: "xlsx", label: "Excel", icon: <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" /> },
  { id: "pdf", label: "PDF", icon: <FileType className="h-3.5 w-3.5 shrink-0" /> },
  { id: "docx", label: "Word", icon: <FileCode className="h-3.5 w-3.5 shrink-0" /> },
]

// The same list the Backtest and Market Grid pages offer. This page kept
// its own list of five, so 2m, 10m, 20m, 25m, 35m and 45m could be backtested
// and replayed but never exported.
const TIMEFRAMES = ALL_CHART_TIMEFRAMES
// Symbols come from /api/symbols per data source -- see the note in
// features/replay/ReplayPage.tsx. Hardcoding them here meant this page could
// not export the gold, bitcoin or equity samples that ship in data/sample.


export function DataExportPage() {
  const start = lastWeekday(), end = start
  const [symbol, setSymbol] = useState("ES")
  const [timeframe, setTimeframe] = useState("1h")
  const [startDate, setStartDate] = useState(start)
  const [endDate, setEndDate] = useState(end)
  const [dataSource, setDataSource] = useState("synthetic")
  const [busy, setBusy] = useState<string | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  // The sidebar's session hours, swing settings and "Times in" zone, so the file matches the chart.
  const session24h = useConfigStore((s) => s.session24h)
  const sessionStart = useConfigStore((s) => s.sessionStart)
  const sessionEnd = useConfigStore((s) => s.sessionEnd)
  const dev3 = useConfigStore((s) => s.zigzagDev3)
  const dev10 = useConfigStore((s) => s.zigzagDev10)
  const tzOffset = useZoneOffset((s) => s.offset)
  // The EMA Cluster gear's settings, so the file's zones are the chart's (2026-12-03).
  const emaSet = useStudySettings((st) => st.s.ema)
  const chart = { sessionStart: session24h ? null : sessionStart, sessionEnd: session24h ? null : sessionEnd, dev3, dev10, tzOffset,
                  emaBy: emaSet.by, emaDelta: emaDeltaFor(timeframeMinutes(timeframe), emaSet) }

  const { data: dataSources } = useQuery({ queryKey: ["data-sources"], queryFn: api.dataSources })
  const { data: symbols } = useQuery({
    queryKey: ["symbols", dataSource],
    queryFn: () => api.symbols(dataSource),
  })

  // A symbol valid for one source may not exist in another (NQ has no CSV).
  useEffect(() => {
    if (!symbols || symbols.length === 0) return
    if (!symbols.some((s) => s.symbol === symbol)) setSymbol(symbols[0].symbol)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols, symbol])

  const url = api.dataExportUrl({
    symbol, timeframe, start: startDate, end: endDate, dataSource, format: "csv",
  }, chart)
  const valid = !!(symbol && timeframe && startDate && endDate)

  return (
    <div className="p-4 max-w-2xl mx-auto space-y-4">
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Download className="h-4 w-4" aria-hidden /> Export Data</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Download price data for any symbol and date range, with every study on the chart (VWAP and all its bands, EMAs, RSI, StochRSI, MFI, volume, buyers and sellers, Volume Delta, CVD), POC / VAH / VAL with their Match, the swing points with Volume Breakeven, 50% Equilibrium and Buyer Control, and the Volume Profile levels — no backtest needed. Uses the sidebar's session hours, swing settings and time zone.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Data Selection</CardTitle>
          <CardDescription>Choose what to export</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Symbol</Label>
              <Select value={symbol} onValueChange={setSymbol}>
                {/* The <Label> above is not associated with a Radix trigger --
                    it is a button, not a labelable control -- so without this it
                    announces only the chosen value. */}
                <SelectTrigger className="w-full" aria-label="Symbol"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(symbols ?? [{ symbol: "ES", name: "E-mini S&P 500", has_spec: true }]).map((s) => (
                    <SelectItem key={s.symbol} value={s.symbol}>
                      {s.symbol}
                      {s.name && s.name !== s.symbol && (
                        <span className="text-muted-foreground"> — {s.name}</span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Timeframe</Label>
              <Select value={timeframe} onValueChange={setTimeframe}>
                <SelectTrigger className="w-full" aria-label="Timeframe"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TIMEFRAMES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Start Date</Label>
              <DateField label="Start date" value={startDate} onChange={setStartDate} />
            </div>
            <div className="space-y-2">
              <Label>End Date</Label>
              <DateField label="End date" value={endDate} onChange={setEndDate} />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Data Source</Label>
            <Select value={dataSource} onValueChange={setDataSource}>
              <SelectTrigger className="w-full" aria-label="Data source"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(dataSources ?? []).map((ds) => (
                  <SelectItem key={ds.id} value={ds.id} disabled={!ds.available}>
                    {ds.label}{!ds.available ? " (unavailable)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Download</CardTitle>
          <CardDescription>Pick a file format</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {FORMATS.map((f) => (
              // Two renderings, not one with `disabled`. An anchor cannot BE
              // disabled -- `<Button asChild disabled>` puts the attribute on
              // an <a>, where HTML ignores it -- so the control looked dimmed
              // and stayed fully clickable, sending an incomplete request. A
              // real <button disabled> is both unclickable and announced as
              // disabled by a screen reader, which the styled anchor was not.
              !valid ? (
                <Button key={f.id} variant="secondary" disabled>
                  {f.icon} {f.label}
                </Button>
              ) : (
                <Button key={f.id} asChild variant="secondary">
                  <a
                    href={api.dataExportUrl({ symbol, timeframe, start: startDate, end: endDate, dataSource, format: f.id }, chart)}
                    download aria-busy={busy === f.id}
                    onClick={(e) => {
                      e.preventDefault(); setRefused(null); setBusy(f.id)
                      void download(e.currentTarget.href).then((why) => { setRefused(why); setBusy(null) })
                    }}
                  >
                    {f.icon} {busy === f.id ? "Preparing…" : f.label}
                  </a>
                </Button>
              )
            ))}
          </div>
          {!valid && <p className="text-xs text-muted-foreground mt-2">Fill in every field above to enable downloads.</p>}
          {refused && <p role="alert" className="text-xs text-destructive mt-2">{refused}</p>}
        </CardContent>
      </Card>

      {/* The exact request URL, with a way to take it away.
          This is the one string on the page worth copying: it is what somebody
          pastes into curl, a script, or a bug report. Selecting a wrapped URL
          by hand is exactly the fiddly job a copy button exists for -- which is
          also why there is only one on this page and not one per field. */}
      {valid && (
        <div className="flex items-start gap-2">
          <p className="text-xs text-muted-foreground break-all min-w-0 flex-1">{url}</p>
          <CopyButton value={url} label="Copy the export URL" />
        </div>
      )}
    </div>
  )
}
