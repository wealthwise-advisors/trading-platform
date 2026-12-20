// Chart settings in TradingView's layout (user, 2026-12-18: "same to same, a little better; customise
// later"): sections down the left -- Symbol, Status line, Scales and lines, Canvas, Events -- grey section
// heads, checkbox rows with up / down swatches, and Template / Cancel / Ok. Changes wait for Ok. Only
// what the chart really does is offered: no switch here is decoration.
import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { CandlestickChart as CandleIcon, CalendarClock, LayoutPanelTop, Palette, Ruler, X } from "lucide-react"
import { CHART_TYPES, DEFAULT_CHART_STYLE, MAROON_BG, type ChartStyle, type ChartType } from "@/lib/chartStyle"
import { portalTarget } from "./portalTarget"

const PAGES = [
  ["symbol", "Symbol", CandleIcon], ["status", "Status line", LayoutPanelTop], ["scales", "Scales and lines", Ruler],
  ["canvas", "Canvas", Palette], ["events", "Events", CalendarClock],
] as const
type Page = (typeof PAGES)[number][0]

function Head({ children }: { children: ReactNode }) {
  return <div className="cs-head">{children}</div>
}
/** A row: optional checkbox and name on the left, its controls on the right. */
function Row({ label, check, onCheck, children }: { label: string; check?: boolean; onCheck?: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className="cs-row">
      <label className="cs-name">
        {onCheck && <input type="checkbox" className="cs-check" checked={!!check} aria-label={label} onChange={(e) => onCheck(e.target.checked)} />}
        <span>{label}</span>
      </label>
      <span className="cs-ctrl">{children}</span>
    </div>
  )
}
function Swatch({ value, label, onChange, disabled }: { value: string; label: string; onChange: (c: string) => void; disabled?: boolean }) {
  return <input type="color" className="cs-swatch" value={value} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
}

export function ChartSettingsWindow({ style, onOk, onClose, symbols, currentSymbol, events, onEvents, themeBg, themeGrid }: {
  style: ChartStyle
  onOk: (s: ChartStyle) => void
  onClose: () => void
  /** Symbols Compare can offer. */
  symbols: string[]
  currentSymbol: string
  /** Economic events on the chart. */
  events: boolean
  onEvents: (on: boolean) => void
  /** The theme's own background and grid, shown while none is chosen. */
  themeBg: string
  themeGrid: string
}) {
  const [page, setPage] = useState<Page>("symbol")
  const [d, setD] = useState(style)
  const [ev, setEv] = useState(events)
  const [menu, setMenu] = useState(false)
  const set = <K extends keyof ChartStyle>(k: K, v: ChartStyle[K]) => setD((x) => ({ ...x, [k]: v }))
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus() }, [])
  const bgKind = d.background ? "custom" : d.maroon ? "maroon" : "theme"

  const body: Record<Page, ReactNode> = {
    symbol: (
      <>
        <Head>Candles</Head>
        <Row label="Body">
          <Swatch label="Up colour" value={d.up} onChange={(c) => set("up", c)} />
          <Swatch label="Down colour" value={d.down} onChange={(c) => set("down", c)} />
        </Row>
        <Row label="Borders and wick" check={d.borderUp != null} onCheck={(on) => setD((x) => ({ ...x, borderUp: on ? x.up : null, borderDown: on ? x.down : null }))}>
          <Swatch label="Border up colour" value={d.borderUp ?? d.up} disabled={d.borderUp == null} onChange={(c) => set("borderUp", c)} />
          <Swatch label="Border down colour" value={d.borderDown ?? d.down} disabled={d.borderUp == null} onChange={(c) => set("borderDown", c)} />
        </Row>
        <Head>Chart type</Head>
        <Row label="Type">
          <select aria-label="Chart type" className="cs-select" value={d.type} onChange={(e) => set("type", e.target.value as ChartType)}>
            {CHART_TYPES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Row>
        {d.type === "renko" && (
          <Row label="Brick size (blank = auto)">
            <input type="number" min={0.25} step={0.25} aria-label="Renko brick size" className="cs-select cs-num" value={d.renkoBrick ?? ""}
                   onChange={(e) => set("renkoBrick", e.target.value === "" ? null : Math.max(0.25, e.target.valueAsNumber || 0.25))} />
          </Row>
        )}
        <Head>Data modification</Head>
        <Row label="Precision">
          <select aria-label="Precision" className="cs-select" value={d.precision} onChange={(e) => set("precision", Number(e.target.value))}>
            {[-1, 0, 1, 2, 3, 4].map((p) => <option key={p} value={p}>{p < 0 ? "Default" : p === 0 ? "1" : `1/${10 ** p}`}</option>)}
          </select>
        </Row>
        <Row label="Shade extended hours" check={d.shadeExtended} onCheck={(on) => set("shadeExtended", on)} />
        <Head>Compare</Head>
        <Row label="Compare with">
          <select aria-label="Compare with" className="cs-select" value={d.compare ?? ""} onChange={(e) => set("compare", e.target.value || null)}>
            <option value="">None</option>
            {symbols.filter((s) => s !== currentSymbol).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Row>
      </>
    ),
    status: (
      <>
        <Head>Symbol</Head>
        <Row label="Title" check={d.statusTitle} onCheck={(on) => set("statusTitle", on)} />
        <Row label="Chart values" check={d.statusValues} onCheck={(on) => set("statusValues", on)} />
        <Row label="Bar change values" check={d.statusChange} onCheck={(on) => set("statusChange", on)} />
      </>
    ),
    scales: (
      <>
        <Head>Price lines</Head>
        <Row label="Last price line" check={d.lastLine} onCheck={(on) => set("lastLine", on)} />
        <Row label="High and low" check={d.highLow} onCheck={(on) => set("highLow", on)} />
      </>
    ),
    canvas: (
      <>
        <Head>Chart basic styles</Head>
        <Row label="Background">
          <select aria-label="Background" className="cs-select" value={bgKind}
                  onChange={(e) => setD((x) => ({ ...x, maroon: e.target.value === "maroon", background: e.target.value === "custom" ? x.background ?? themeBg : null }))}>
            <option value="theme">Theme</option><option value="maroon">thinkorswim maroon</option><option value="custom">Solid colour</option>
          </select>
          <Swatch label="Background colour" value={d.background ?? (d.maroon ? MAROON_BG : themeBg)} disabled={bgKind !== "custom"} onChange={(c) => set("background", c)} />
        </Row>
        {/* Kept by name: "Maroon background" is what the chart's tests and older notes call it. */}
        <input type="checkbox" hidden aria-label="Maroon background" checked={d.maroon && !d.background} onChange={(e) => setD((x) => ({ ...x, maroon: e.target.checked, background: null }))} />
        {/* TradingView: one list for which grid lines, then the vertical and horizontal colours. */}
        <Row label="Grid lines">
          <select className="cs-select" aria-label="Grid lines" value={d.gridMode} onChange={(e) => set("gridMode", e.target.value as typeof d.gridMode)}>
            <option value="both">Vert and horz</option><option value="vert">Vert only</option><option value="horz">Horz only</option><option value="none">None</option>
          </select>
          <Swatch label="Grid colour" value={d.gridColor ?? themeGrid} disabled={d.gridMode === "none" || d.gridMode === "horz"} onChange={(c) => set("gridColor", c)} />
          <Swatch label="Horizontal grid colour" value={d.gridColorH ?? d.gridColor ?? themeGrid} disabled={d.gridMode === "none" || d.gridMode === "vert"} onChange={(c) => set("gridColorH", c)} />
        </Row>
        <Row label="Crosshair">
          <Swatch label="Crosshair colour" value={d.crosshair} onChange={(c) => set("crosshair", c)} />
        </Row>
        <Head>Scales</Head>
        <Row label="Text">
          <Swatch label="Text colour" value={d.textColor ?? "#9aa4b2"} onChange={(c) => set("textColor", c)} />
          <select aria-label="Text size" className="cs-select cs-num" value={d.textSize} onChange={(e) => set("textSize", Number(e.target.value))}>
            {[9, 10, 11, 12, 13, 14, 16].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Row>
        <Head>Margins</Head>
        <Row label="Right (bars)">
          <input type="number" min={0} max={200} aria-label="Space after last bar" className="cs-select cs-num" value={d.rightSpace}
                 onChange={(e) => set("rightSpace", Math.min(200, Math.max(0, Math.round(e.target.valueAsNumber || 0))))} />
        </Row>
      </>
    ),
    events: (
      <>
        <Head>Economic events</Head>
        <Row label="Show economic events" check={ev} onCheck={setEv} />
      </>
    ),
  }

  return createPortal(
    <div className="cs-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Chart settings" className="cs-window" onKeyDown={(e) => { if (e.key === "Escape") onClose() }}>
        <header className="cs-top">
          <span>Settings</span>
          <button ref={closeRef} type="button" aria-label="Close" onClick={onClose}><X className="h-4 w-4" aria-hidden /></button>
        </header>
        <div className="cs-body">
          <nav className="cs-nav" aria-label="Chart settings sections">
            {PAGES.map(([id, label, Icon]) => (
              <button key={id} type="button" aria-current={page === id ? "page" : undefined} className={page === id ? "cs-nav-on" : undefined} onClick={() => setPage(id)}>
                <Icon className="h-4 w-4" aria-hidden /> {label}
              </button>
            ))}
          </nav>
          <section className="cs-page" aria-label={PAGES.find((p) => p[0] === page)![1]}>{body[page]}</section>
        </div>
        <footer className="cs-foot">
          <span className="relative">
            <button type="button" className="cs-btn" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>Template ▾</button>
            {menu && (
              <span className="cs-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setD({ ...DEFAULT_CHART_STYLE }); setEv(true); setMenu(false) }}>Apply defaults</button>
              </span>
            )}
          </span>
          <span className="flex-1" />
          <button type="button" className="cs-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="cs-btn cs-ok" onClick={() => { onOk(d); if (ev !== events) onEvents(ev); onClose() }}>Ok</button>
        </footer>
      </div>
    </div>,
    portalTarget(),
  )
}
