// One vertical line through every chart row and a value box in each of them,
// wherever the mouse is -- what thinkorswim does and Plotly's hover cannot.
//
// Its own component with its own state: following the mouse must not re-render
// CandlestickChart and redraw the plot on every pixel. pointer-events are off
// throughout, so panning, zooming and marker hovers go straight to Plotly.

import { useEffect, useRef, useState, type RefObject } from "react"
import { createPortal } from "react-dom"
import { compactReadout, cursorTimeLabel, nearestBarIndex, readoutLines, type ReadoutLine, type ReadoutRow } from "@/lib/chartReadout"
import { swingName } from "@/lib/swingHeaders"
import { legsEndingAt, pointLines, pointsAt, type SwingPointInfo } from "@/lib/swingPoints"
import { strengthLines, swingAt, swingBreakeven, swingStrength, type SwingSpan } from "@/lib/swingStrength"
import type { OHLCVRecord } from "@/lib/types"

interface PlotAxis {
  _offset: number
  _length: number
  d2c: (v: string | number) => number
  c2p: (v: number) => number
  p2c: (v: number) => number
  p2d: (v: number) => number
}
type PlotLayout = Record<string, PlotAxis | undefined>

/** Wide enough for "13 green candles  +8,087 (51%)" on one line. */
const SWING_BOX_WIDTH = 268
/** Section headings in the swing box. */
const HEADING_PURPLE = "#c4b5fd"
const LINE_HEIGHT = 13

interface Reading {
  x: number
  top: number
  height: number
  /** The bar under the cursor. */
  i: number
  /** The crosshair (2026-11-29): a flat line and a value tag on the row under the mouse,
   *  the bar's time on the bottom axis, and a dot where it crosses each study line. */
  cross: {
    h?: { y: number; left: number; width: number; tag: string; tagLeft: number }
    time: { top: number; text: string }
    dots: { x: number; y: number; color: string }[]
  }
  boxes: { axis: string; title: string; top: number; lines: ReadoutLine[]; onRight: boolean; titleColor?: string;
           width?: number; beside?: number }[]
}
/** Every section of the Data Window is one width, so it reads as one panel. */
const PANEL_WIDTH = 268

function layoutKey(axis: string) {
  return axis === "y" ? "yaxis" : `yaxis${axis.slice(1)}`
}

export function ChartCrosshair({ hostRef, bars, rows, volumeAxis, interval, swingSpans = [], swingPoints = [], candleTimes = [], zone, panel }: {
  hostRef: RefObject<HTMLDivElement | null>
  /** The data panel beside the chart (2026-11-29). Given, the sections render there, fixed, and
   *  show the latest bar when the mouse is off the chart; absent, they float over the chart. */
  panel?: HTMLElement | null
  bars: OHLCVRecord[]
  rows: ReadoutRow[]
  volumeAxis?: string
  interval?: string
  /** The swings on the chart; the one under the cursor gets a buyers-vs-sellers box. */
  swingSpans?: SwingSpan[]
  /** Every 10 Leg / 3 Leg point, so the box can name the one under the cursor. */
  swingPoints?: SwingPointInfo[]
  /** The drawn candles' times (candles may be merged to fit the screen). */
  candleTimes?: string[]
  /** The zone the times are shown in, when not Eastern, named after the Date ("7:40 AM CT"). */
  zone?: string
}) {
  const [reading, setReading] = useState<Reading | null>(null)
  // The latest props without re-binding the mouse listeners on each render.
  const latest = useRef({ bars, rows, volumeAxis, swingSpans, swingPoints, candleTimes, zone })
  useEffect(() => { latest.current = { bars, rows, volumeAxis, swingSpans, swingPoints, candleTimes, zone } })
  // A swing's box lines, worked out once per swing per dataset, not per pixel.
  const swingCache = useRef<{ bars: OHLCVRecord[] | null; byKey: Map<string, ReadoutLine[]> }>({ bars: null, byKey: new Map() })
  // Bar times in the axis's own units, worked out once per dataset.
  const times = useRef<{ bars: OHLCVRecord[] | null; ms: number[] }>({ bars: null, ms: [] })

  /** Every section for bar i. `y` is the price under the cursor, when it is on the price row. */
  const buildBoxes = (i: number, y?: string): Reading["boxes"] => {
    const { bars, rows, volumeAxis, swingSpans, swingPoints, candleTimes } = latest.current
    const bar = bars[i]
    const boxes: Reading["boxes"] = rows.map((row, r) => {
      const lines = readoutLines(row, bar, i, volumeAxis)
      const date = lines.find((l) => l.label === "Date")
      if (date && latest.current.zone) date.value = `${date.value} ${latest.current.zone}`
      if (r === 0 && y !== undefined) lines.splice(1, 0, { label: "Y", value: y })
      return { axis: row.axis, title: row.title, top: 0, lines, onRight: false }
    })
    const sw = swingAt(swingSpans, bar.t)
    // A swing point on this candle is named first: which count, its number, high or low (2026-11-12).
    const onPoint = pointLines(pointsAt(swingPoints, bar.t, candleTimes))
    // Only on a swing point, and only that point's own leg(s) (user, 2026-11-17).
    const here = pointsAt(swingPoints, bar.t, candleTimes)
    if (here.length) {
      if (swingCache.current.bars !== bars) swingCache.current = { bars, byKey: new Map() }
      const legs = legsEndingAt(swingPoints, here)
      const key = legs.map((l) => `${l.point.level}|${l.point.t}`).join(",")
      let lines = swingCache.current.byKey.get(key)
      if (!lines) {
        lines = [...onPoint]
        for (const { point, from } of legs) {
          lines.push({ label: "", value: "", kind: "divider" as const })
          lines.push(...(from
            ? strengthLines(`${point.level} Dev (${from.label} to ${point.label})`, swingStrength(bars, from.t, point.t),
                            { from: from.price, to: point.price }, swingBreakeven(bars, from.t, point.t))
            : [{ label: `${point.level} point ${point.label}`, value: "", kind: "heading" as const },
               { label: "First point of its count: no leg before it", value: "", bullet: true }]))
        }
        swingCache.current.byKey.set(key, lines)
      }
      boxes.push({ axis: "swing", title: sw ? `Swing ${swingName(sw.swing)}` : "Swing point", top: 0,
                   lines, onRight: false, titleColor: sw?.color, width: SWING_BOX_WIDTH })
    }
    // The swing's levels (Swing levels box): in the data panel, not over the candles (2026-11-27).
    if (sw?.levels) {
      const lv = sw.levels
      boxes.push({ axis: "levels", title: `Swing ${swingName(sw.swing)} levels`, top: 0, onRight: false,
                   titleColor: sw.color, lines: [
        // "10 Leg (1-4) | 3 Leg (i-cliv)" as one line per level: on one line it ran past the panel.
        ...lv.range.split("|").map((part) => {
          const m = /^\s*(.+?)\s*\((.+)\)\s*$/.exec(part)
          return m ? { label: `${m[1]} range`, value: m[2] } : { label: part.trim(), value: "" }
        }),
        { label: "Buyers / Sellers", value: `${lv.buyerPct}% / ${100 - lv.buyerPct}%`,
          valueColor: lv.buyerPct > 50 ? "#00e676" : lv.buyerPct < 50 ? "#ff5252" : undefined },
        { label: "Volume Breakeven", value: lv.breakeven.toFixed(2) },
        { label: "50% Equilibrium", value: lv.equilibrium.toFixed(2) },
      ] })
    }
    return boxes
  }

  // Folded panel: the one-line values sit on the rows as Plotly last laid them out.
  const [, setDrawn] = useState(0)
  useEffect(() => {
    if (panel) return
    const bump = () => setDrawn((n) => n + 1)
    const id = requestAnimationFrame(bump)
    const gd = hostRef.current?.querySelector(".js-plotly-plot") as unknown as
      { on?: (e: string, f: () => void) => void; removeListener?: (e: string, f: () => void) => void } | null
    gd?.on?.("plotly_afterplot", bump)
    return () => { cancelAnimationFrame(id); gd?.removeListener?.("plotly_afterplot", bump) }
  }, [hostRef, panel, bars, rows])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const clear = () => setReading(null)

    const move = (e: MouseEvent) => {
      // A held button is a pan or a zoom box; the boxes would ride along.
      if (e.buttons) return clear()
      const gd = host.querySelector(".js-plotly-plot") as unknown as { _fullLayout?: PlotLayout } | null
      const full = gd?._fullLayout
      const xa = full?.xaxis
      const { bars, rows } = latest.current
      if (!full || !xa || !bars.length || !rows.length) return clear()

      const rect = host.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const axes = rows.map((r) => full[layoutKey(r.axis)])
      if (axes.some((a) => !a)) return clear()
      const first = axes[0]!
      const last = axes[axes.length - 1]!
      const top = first._offset
      const bottom = last._offset + last._length
      if (px < xa._offset || px > xa._offset + xa._length || py < top || py > bottom) return clear()

      if (times.current.bars !== bars) times.current = { bars, ms: bars.map((b) => xa.d2c(b.t)) }
      const i = nearestBarIndex(times.current.ms, xa.p2c(px - xa._offset))
      const x = xa.c2p(times.current.ms[i]) + xa._offset

      const yOnPrice = py <= first._offset + first._length ? first.p2d(py - first._offset).toFixed(2) : undefined
      const boxes = buildBoxes(i, yOnPrice)
      // The crosshair's parts: the row under the mouse gets the flat line and its value
      // tag; every unfolded row gets a dot on each of its lines at this bar.
      const hr = axes.findIndex((a) => py >= a!._offset && py <= a!._offset + a!._length)
      const hAx = hr >= 0 ? axes[hr]! : null
      const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      const dots: Reading["cross"]["dots"] = []
      rows.forEach((row, r) => {
        const ax = axes[r]!
        if (ax._length < 30) return   // a folded row
        for (const sr of row.series) {
          const v = sr.values[i]
          if (v == null || !Number.isFinite(v)) continue
          const y = ax._offset + ax.c2p(ax.d2c(v))
          if (y >= ax._offset && y <= ax._offset + ax._length) dots.push({ x, y, color: sr.color ?? "#e5e7eb" })
        }
      })
      const t = bars[i].t
      const daily = /[T ]00:00/.test(t) && interval !== undefined && /^\d*[DWM]$/i.test(interval)
      const cross: Reading["cross"] = {
        h: hAx ? { y: py, left: xa._offset, width: xa._length, tag: fmt(hAx.p2d(py - hAx._offset)), tagLeft: xa._offset + xa._length + 2 } : undefined,
        time: { top: bottom + 2, text: `${cursorTimeLabel(t, daily)}${latest.current.zone && !daily ? ` ${latest.current.zone}` : ""}` },
        dots,
      }
      setReading({ x, top, height: bottom - top, i, boxes, cross })
    }

    host.addEventListener("mousemove", move)
    host.addEventListener("mouseleave", clear)
    return () => {
      host.removeEventListener("mousemove", move)
      host.removeEventListener("mouseleave", clear)
    }
  }, [hostRef, interval])

  const cursorLayer = (r: Reading) => (
    <>
      <div className="absolute chart-cross-v" data-testid="chart-crosshair-line"
           style={{ left: r.x, top: r.top, height: r.height }} />
      {r.cross.h && (
        <>
          <div className="absolute chart-cross-h" data-testid="chart-crosshair-h"
               style={{ left: r.cross.h.left, top: r.cross.h.y, width: r.cross.h.width }} />
          <div className="absolute chart-cross-tag" data-testid="chart-crosshair-value"
               style={{ left: r.cross.h.tagLeft, top: r.cross.h.y }}>{r.cross.h.tag}</div>
        </>
      )}
      <div className="absolute chart-cross-time" data-testid="chart-crosshair-time"
           style={{ left: r.x, top: r.cross.time.top }}>{r.cross.time.text}</div>
      {r.cross.dots.map((d, n) => (
        <div key={n} className="absolute chart-cross-dot" data-testid="chart-crosshair-dot"
             style={{ left: d.x, top: d.y, background: d.color, boxShadow: `0 0 6px ${d.color}` }} />
      ))}
    </>
  )

  const renderBox = (box: Reading["boxes"][number]) => (
        <div key={box.axis} data-testid={`chart-readout-${box.axis}`}
             className="cdp-box rounded-md"
             style={panel ? undefined : {
               width: PANEL_WIDTH, fontFamily: "var(--mono)",
               padding: "5px 8px", fontSize: 11, lineHeight: `${LINE_HEIGHT}px`,
               // Solid: at 96% the swing boxes behind showed through and read as merged text (2026-11-17).
               background: "#0f1112", border: "1px solid rgba(148,163,184,0.28)", color: "#e5e7eb",
               boxShadow: "0 6px 18px rgba(2, 6, 18, 0.55)",
             }}>
          {/* A titled box with sections (the swing box) gets a solid rule
              under its title; the study boxes keep their compact form. */}
          <div className="font-semibold truncate" title={box.title}
               style={box.titleColor ? { color: box.titleColor, borderBottom: "2px solid rgba(163,163,194,0.55)",
                                         paddingBottom: 3, marginBottom: 4 } : undefined}>
            {box.title}
          </div>
          {box.lines.map((l, n) =>
            l.kind === "divider" ? (
              <div key={n} style={{ borderTop: "1px dotted rgba(163,163,194,0.6)", margin: "5px 0" }} />
            ) : l.kind === "heading" ? (
              <div key={n} className="font-semibold whitespace-nowrap" style={{ color: HEADING_PURPLE }}>{l.label}</div>
            ) : (
              <div key={n} className="flex justify-between gap-2 whitespace-nowrap" style={{ color: l.color }}>
                <span className="overflow-hidden">{l.bullet ? <span style={{ color: "#9ca3af" }}>• </span> : null}{l.label}</span>
                <span style={l.valueColor ? { color: l.valueColor, fontWeight: 600 } : undefined}>{l.value}</span>
              </div>
            ))}
        </div>
)

  if (panel) {
    // Fixed beside the chart: the cursor's bar while hovering, otherwise the latest bar.
    const shown = reading?.boxes ?? (bars.length && rows.length ? buildBoxes(bars.length - 1) : [])
    return (
      <>
        {reading && (
          <div className="absolute inset-0 z-10 overflow-hidden" style={{ pointerEvents: "none" }} data-testid="chart-crosshair">
            {cursorLayer(reading)}
          </div>
        )}
        {createPortal(
          <div data-testid="chart-data-window" className="cdp-list" data-live={reading ? "cursor" : "latest"}>
            <div className="cdp-status">{reading ? "At the cursor" : "Latest bar"}</div>
            {shown.map(renderBox)}
          </div>,
          panel,
        )}
      </>
    )
  }

  // Folded panel: one line of live values in each row's top-right corner (2026-11-29), the
  // cursor's bar while hovering, else the latest. Fixed places: nothing jumps side to side.
  const gd = hostRef.current?.querySelector(".js-plotly-plot") as unknown as { _fullLayout?: PlotLayout } | null
  const full = gd?._fullLayout
  const xa = full?.xaxis
  const idx = reading?.i ?? bars.length - 1
  const hostW = hostRef.current?.clientWidth ?? 0
  return (
    <div className="absolute inset-0 z-10 overflow-hidden" style={{ pointerEvents: "none" }} data-testid="chart-crosshair">
      {reading && cursorLayer(reading)}
      {full && xa && idx >= 0 && bars[idx] && rows.map((row) => {
        const ax = full[layoutKey(row.axis)]
        if (!ax) return null
        const items = compactReadout(row, bars[idx], idx)
        if (!items.length) return null
        return (
          <div key={row.axis} data-testid={`chart-chip-${row.axis}`} className="chart-chip"
               style={{ top: ax._offset + 2, right: hostW - (xa._offset + xa._length) + 6 }}>
            {items.map((c) => (
              <span key={c.label}><span className="chart-chip-k" style={{ color: c.color }}>{c.label}</span> {c.value}</span>
            ))}
          </div>
        )
      })}
    </div>
  )
}
