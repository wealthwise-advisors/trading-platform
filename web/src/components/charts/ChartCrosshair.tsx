// One vertical line through every chart row and a value box in each of them,
// wherever the mouse is -- what thinkorswim does and Plotly's hover cannot.
//
// Its own component with its own state: following the mouse must not re-render
// CandlestickChart and redraw the plot on every pixel. pointer-events are off
// throughout, so panning, zooming and marker hovers go straight to Plotly.

import type { Checklist } from "@/lib/checklist"
import { ChecklistTable } from "./ChecklistTable"
import { useEffect, useRef, useState, type RefObject } from "react"
import { createPortal } from "react-dom"
import { compactReadout, cursorTimeLabel, measureLabel, nearestBarIndex, readoutLines, type ReadoutLine, type ReadoutRow } from "@/lib/chartReadout"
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
  boxes: { axis: string; title: string; top: number; lines: ReadoutLine[]; list?: Checklist; onRight: boolean; titleColor?: string;
           width?: number; beside?: number }[]
}
/** Every section of the Data Window is one width, so it reads as one panel. */
const PANEL_WIDTH = 268

function layoutKey(axis: string) {
  return axis === "y" ? "yaxis" : `yaxis${axis.slice(1)}`
}

// Swing labels (3 Leg "liv") in a face whose "l" has a tail: in the UI font it read as "Iiv" (2026-12-13).
const numeralFont = (s: string) => (/\bLeg\b/.test(s) ? { fontFamily: "Trebuchet MS, Consolas, monospace" } : undefined)

export function ChartCrosshair({ hostRef, bars, rows, volumeAxis, interval, swingSpans = [], swingPoints = [], candleTimes = [], zone, panel, divergenceBox, boxExtras, emaClusterBox, compositeBox, cvdClusterBox, trendBox, checklistBox }: {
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
  /** CVD Divergence on: its box for the bar at time t. */
  divergenceBox?: (t: string) => { title: string; color?: string; lines: ReadoutLine[] }
  /** Lines in words added under a row's own numbers (Volume Delta, CVD). */
  boxExtras?: (axis: string, i: number) => ReadoutLine[]
  /** EMA Cluster on: its box for bar i. */
  emaClusterBox?: (i: number) => { title: string; lines: ReadoutLine[] }
  /** Sir's Composite for the session of candle i (null outside one). */
  compositeBox?: (i: number) => { title: string; lines: ReadoutLine[] } | null
  /** CVD Cluster on: the one at or last before the bar at time t. */
  /** The timeframe table on: what each timeframe said when the bar at time t closed. */
  trendBox?: (t: string) => { title: string; lines: ReadoutLine[] }
  /** The Parameter checklist of the cluster at or before the bar at time t. */
  checklistBox?: (t: string) => Checklist | null
  /** With a cluster, its tables (`lists`) instead of lines. */
  cvdClusterBox?: (t: string) => { title: string; color?: string; lines: ReadoutLine[]; lists?: Checklist[] }
}) {
  const [reading, setReading] = useState<Reading | null>(null)
  // ← / → pin a candle in the Data panel and step it; Esc or a click on the chart lets go (2026-11-30).
  // Kept by time, not index: a new dataset drops a pin it no longer has.
  const [pinT, setPinT] = useState<string | null>(null)
  // The candle the cursor last stopped on (~0.4 s). Leaving the chart to scroll the Data panel
  // keeps it there -- the way to the panel crosses other candles (user, 2026-11-30). Esc clears.
  const [restT, setRestT] = useState<string | null>(null)
  const restTimer = useRef<{ t: string | null; id: number }>({ t: null, id: 0 })
  // Shift + drag measures; gone on release, so nothing is left on the chart.
  const [measure, setMeasure] = useState<{ x0: number; y0: number; x1: number; y1: number; up: boolean; lines: [string, string] } | null>(null)
  // The latest props without re-binding the mouse listeners on each render.
  const latest = useRef({ bars, rows, volumeAxis, swingSpans, swingPoints, candleTimes, zone, divergenceBox, boxExtras, emaClusterBox, compositeBox, cvdClusterBox, trendBox, checklistBox })
  // Set during render, not after it: the Data panel builds its sections in this render, and a
  // timeframe switch keeps this component mounted -- an index from the new bars into the old
  // ones crashed the page (2026-11-30).
  latest.current = { bars, rows, volumeAxis, swingSpans, swingPoints, candleTimes, zone, divergenceBox, boxExtras, emaClusterBox, compositeBox, cvdClusterBox, trendBox, checklistBox }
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
      lines.push(...(latest.current.boxExtras?.(row.axis, i) ?? []))
      return { axis: row.axis, title: row.title, top: 0, lines, onRight: false }
    })
    const ema = latest.current.emaClusterBox?.(i)
    if (ema?.lines.length) boxes.splice(1, 0, { axis: "ema", title: ema.title, top: 0, lines: ema.lines, onRight: false })
    const comp = latest.current.compositeBox?.(i)
    if (comp) boxes.splice(1, 0, { axis: "composite", title: comp.title, top: 0, lines: comp.lines, onRight: false })
    const trend = latest.current.trendBox?.(bar.t)
    const cluster = latest.current.cvdClusterBox?.(bar.t)
    // The candle itself comes first (user, 2026-12-18: "where are the OHLC values?").
    if (cluster?.lists) boxes.splice(1, 0, ...cluster.lists.map((list, k) => ({ axis: `cluster${k}`, title: list.head[0], top: 0, lines: [], list, onRight: false, width: SWING_BOX_WIDTH })))
    else if (cluster) boxes.splice(1, 0, { axis: "cluster", title: cluster.title, top: 0, lines: cluster.lines, onRight: false, titleColor: cluster.color, width: SWING_BOX_WIDTH })
    const list = latest.current.checklistBox?.(bar.t)
    if (list) boxes.splice(1, 0, { axis: "checklist", title: list.head[0], top: 0, lines: [], list, onRight: false, width: SWING_BOX_WIDTH })
    const div = latest.current.divergenceBox?.(bar.t)
    if (div) boxes.push({ axis: "div", title: div.title, top: 0, lines: div.lines, onRight: false, titleColor: div.color, width: SWING_BOX_WIDTH })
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
    // Above the candle's own box: that one is long, its prices are over the chart too, and one screen must show this table (2026-12-30).
    if (trend) boxes.unshift({ axis: "trend", title: trend.title, top: 0, lines: trend.lines, onRight: false, width: SWING_BOX_WIDTH })
    return boxes
  }

  // Folded panel: the one-line values sit on the rows as Plotly last laid them out.
  const [, setDrawn] = useState(0)
  useEffect(() => {
    if (panel && !pinT) return   // the pin line must follow zoom and pan
    const bump = () => setDrawn((n) => n + 1)
    const id = requestAnimationFrame(bump)
    const gd = hostRef.current?.querySelector(".js-plotly-plot") as unknown as
      { on?: (e: string, f: () => void) => void; removeListener?: (e: string, f: () => void) => void } | null
    gd?.on?.("plotly_afterplot", bump)
    return () => { cancelAnimationFrame(id); gd?.removeListener?.("plotly_afterplot", bump) }
  }, [hostRef, panel, bars, rows, pinT])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const clear = () => { lastMove = null; clearTimeout(restTimer.current.id); restTimer.current.t = null; setReading(null) }

    /** The bar and row under a mouse event, or null off the plot area. */
    const locate = (e: MouseEvent) => {
      const gd = host.querySelector(".js-plotly-plot") as unknown as { _fullLayout?: PlotLayout } | null
      const full = gd?._fullLayout
      const xa = full?.xaxis
      const { bars, rows } = latest.current
      if (!full || !xa || !bars.length || !rows.length) return null
      const rect = host.getBoundingClientRect()
      const px = e.clientX - rect.left
      const py = e.clientY - rect.top
      const axes = rows.map((r) => full[layoutKey(r.axis)])
      if (axes.some((a) => !a)) return null
      const first = axes[0]!
      const last = axes[axes.length - 1]!
      const top = first._offset
      const bottom = last._offset + last._length
      if (px < xa._offset || px > xa._offset + xa._length || py < top || py > bottom) return null
      if (times.current.bars !== bars) times.current = { bars, ms: bars.map((b) => xa.d2c(b.t)) }
      const i = nearestBarIndex(times.current.ms, xa.p2c(px - xa._offset))
      const x = xa.c2p(times.current.ms[i]) + xa._offset
      const hr = axes.findIndex((a) => py >= a!._offset && py <= a!._offset + a!._length)
      return { xa, bars, rows, px, py, axes, first, top, bottom, i, x, hr }
    }

    const move = (e: MouseEvent) => {
      // A held button is a pan or a zoom box; the boxes would ride along.
      if (e.buttons) return clear()
      const at = locate(e)
      if (!at) return clear()
      const { xa, bars, rows, py, axes, first, top, bottom, i, x, hr } = at

      const yOnPrice = py <= first._offset + first._length ? first.p2d(py - first._offset).toFixed(2) : undefined
      const boxes = buildBoxes(i, yOnPrice)
      // The crosshair's parts: the row under the mouse gets the flat line and its value
      // tag; every unfolded row gets a dot on each of its lines at this bar.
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
      const t0 = bars[i].t
      if (restTimer.current.t !== t0) {
        clearTimeout(restTimer.current.id)
        restTimer.current = { t: t0, id: window.setTimeout(() => setRestT(t0), 400) }
      }
    }

    // A click (no drag) on the plot pins that candle; labels, buttons and the legend keep their own clicks.
    let down: { x: number; y: number } | null = null
    let measuring: { r: number; i: number; v: number; x: number; y: number } | null = null
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      if ((e.target as Element | null)?.closest?.(".annotation, .modebar, .legend, button")) return
      const at = locate(e)
      if (!at) return
      if (e.shiftKey && at.hr >= 0) {
        // Keep the press from Plotly: Shift + drag would otherwise zoom or pan.
        e.stopPropagation(); e.preventDefault()
        const ax = at.axes[at.hr]!
        measuring = { r: at.hr, i: at.i, v: ax.p2d(at.py - ax._offset), x: at.px, y: at.py }
        return
      }
      down = { x: e.clientX, y: e.clientY }
    }
    const onWinMove = (e: MouseEvent) => {
      if (!measuring) return
      const at = locate(e)
      if (!at) return
      const ax = at.axes[measuring.r]!
      const y = Math.min(Math.max(at.py, ax._offset), ax._offset + ax._length)
      const v = ax.p2d(y - ax._offset)
      const b = at.bars
      setMeasure({ x0: measuring.x, y0: measuring.y, x1: at.px, y1: y, up: v >= measuring.v,
        lines: measureLabel({ from: measuring.v, to: v, bars: at.i - measuring.i, fromT: b[measuring.i].t, toT: b[at.i].t, pct: measuring.r === 0 }) })
    }
    const onUp = (e: MouseEvent) => {
      if (measuring) { measuring = null; setMeasure(null); return }
      const d = down
      down = null
      // Plotly's drag cover takes the mouseup, so it is heard on the window; a move past 4px was a pan.
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return
      // A click only lets a pin go: pinning on every click left a stray line after ordinary
      // clicks (user, 2026-11-30). Pins come from the ← / → keys.
      if (locate(e)) setPinT(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setRestT(null); return setPinT(null) }
      // ← / → step the pinned candle one bar; with nothing pinned they start from the latest bar.
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable='true'], [role='slider'], [role='tablist'], [role='listbox'], [role='menu'], [role='radiogroup'], [role='dialog']")) return
      const { bars } = latest.current
      if (!bars.length) return
      e.preventDefault()
      const step = e.key === "ArrowLeft" ? -1 : 1
      setPinT((p) => {
        const at = p ? bars.findIndex((b) => b.t === p) : -1
        const i = at < 0 ? bars.length - 1 : Math.min(Math.max(at + step, 0), bars.length - 1)
        return bars[i].t
      })
    }

    // One reading per screen frame: the mouse fires faster than the screen draws, and building
    // the Data panel on every event made the cursor lag (~40 ms a move, 2026-11-30).
    let frame = 0, lastMove: MouseEvent | null = null
    const onMove = (e: MouseEvent) => {
      lastMove = e
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (lastMove) move(lastMove) })
    }
    host.addEventListener("mousemove", onMove)
    host.addEventListener("mouseleave", clear)
    host.addEventListener("mousedown", onDown, true)
    window.addEventListener("mousemove", onWinMove)
    window.addEventListener("mouseup", onUp)
    window.addEventListener("keydown", onKey)
    return () => {
      host.removeEventListener("mousemove", onMove)
      cancelAnimationFrame(frame)
      host.removeEventListener("mouseleave", clear)
      host.removeEventListener("mousedown", onDown, true)
      window.removeEventListener("mousemove", onWinMove)
      window.removeEventListener("mouseup", onUp)
      window.removeEventListener("keydown", onKey)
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

  const pinI = pinT ? bars.findIndex((b) => b.t === pinT) : -1
  const restI = restT ? bars.findIndex((b) => b.t === restT) : -1
  const pinLayer = () => {
    if (pinI < 0) return null
    const gd = hostRef.current?.querySelector(".js-plotly-plot") as unknown as { _fullLayout?: PlotLayout } | null
    const full = gd?._fullLayout
    const xa = full?.xaxis
    const axes = rows.map((r) => full?.[layoutKey(r.axis)])
    if (!xa || !axes.length || axes.some((a) => !a)) return null
    const x = xa.c2p(xa.d2c(bars[pinI].t)) + xa._offset
    if (x < xa._offset || x > xa._offset + xa._length) return null
    const top = axes[0]!._offset
    const last = axes[axes.length - 1]!
    return <div className="absolute chart-pin-v" data-testid="chart-pin-line"
                style={{ left: x, top, height: last._offset + last._length - top }} />
  }
  const measureLayer = () => measure && (
    <>
      <div className="absolute chart-measure" data-testid="chart-measure" data-up={measure.up}
           style={{ left: Math.min(measure.x0, measure.x1), top: Math.min(measure.y0, measure.y1),
                    width: Math.abs(measure.x1 - measure.x0), height: Math.abs(measure.y1 - measure.y0) }} />
      <div className="absolute chart-measure-tag" data-testid="chart-measure-tag" data-up={measure.up}
           // Flipped left of the end point when it would run past the chart's right edge.
           style={measure.x1 > (hostRef.current?.clientWidth ?? 0) - 260
             ? { left: measure.x1 - 10, top: measure.y1, transform: "translate(-100%, -50%)" }
             : { left: measure.x1 + 10, top: measure.y1 }}>
        <div>{measure.lines[0]}</div><div>{measure.lines[1]}</div>
      </div>
    </>
  )

  const renderBox = (box: Reading["boxes"][number]) => box.list ? <ChecklistTable key={box.axis} list={box.list} /> : (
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
              <div key={n} className="cdp-rule" style={{ borderTop: "1px dotted rgba(163,163,194,0.6)", margin: "5px 0" }} />
            ) : l.cells ? (
              <div key={n} className="grid whitespace-nowrap" data-testid={l.header ? "readout-table-head" : "readout-table-row"}
                   style={{ gridTemplateColumns: l.columns ?? `1.3fr repeat(${l.cells.length - 1}, 1fr)`,
                            ...(l.header ? { color: "#9ca3af", borderBottom: "1px solid rgba(148,163,184,0.28)", paddingBottom: 2, marginBottom: 2 } : {}) }}>
                {l.cells.map((c, k) => (
                  <span key={k} style={{ textAlign: k ? "right" : "left",
                                         ...(l.cellColors?.[k] ? { color: l.cellColors[k], fontWeight: 600 } : !l.header && k ? (c === "0" || c === "–" ? { color: "#64748b" } : { color: c.startsWith("−") ? "#ef4444" : "#22c55e", fontWeight: 600 }) : {}) }}>{c}</span>
                ))}
              </div>
            ) : l.kind === "heading" ? (
              <div key={n} className="cdp-head font-semibold whitespace-nowrap" style={{ color: HEADING_PURPLE, ...numeralFont(l.label) }}>{l.label}</div>
            ) : (
              // A line with no value (a sentence) wraps instead of being cut off.
              <div key={n} className={`cdp-row flex justify-between gap-2 ${l.value ? "whitespace-nowrap" : "whitespace-normal"}`} data-tinted={l.color ? "" : undefined} style={{ color: l.color }}>
                <span className="overflow-hidden" style={numeralFont(l.label)}>{l.bullet ? <span style={{ color: "#9ca3af" }}>• </span> : null}{l.label}</span>
                <span style={l.valueColor ? { color: l.valueColor, fontWeight: 600 } : undefined}>{l.value}</span>
              </div>
            ))}
        </div>
)

  if (panel) {
    // Fixed beside the chart: the cursor's bar while hovering, otherwise the latest bar.
    const live = pinI >= 0 ? "pinned" : reading ? "cursor" : restI >= 0 ? "rested" : "latest"
    const shown = pinI >= 0 ? buildBoxes(pinI) : reading ? reading.boxes
      : restI >= 0 ? buildBoxes(restI) : bars.length && rows.length ? buildBoxes(bars.length - 1) : []
    return (
      <>
        {(reading || pinI >= 0 || measure) && (
          <div className="absolute inset-0 z-10 overflow-hidden" style={{ pointerEvents: "none" }} data-testid="chart-crosshair">
            {pinLayer()}
            {reading && cursorLayer(reading)}
            {measureLayer()}
          </div>
        )}
        {createPortal(
          <div data-testid="chart-data-window" className="cdp-list" data-live={live}>
            {/* One short line: the Esc hint is in the hover, it wrapped the pill onto two lines (2026-12-03). */}
            <div className="cdp-status" title={live === "pinned" || live === "rested" ? "Esc to clear" : undefined}><i aria-hidden />
              {live === "pinned" ? "Pinned" : live === "cursor" ? "Candle at the cursor"
                : live === "rested" ? `Stopped at ${cursorTimeLabel(bars[restI].t)}` : "Latest candle"}
            </div>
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
  const idx = pinI >= 0 ? pinI : reading?.i ?? (restI >= 0 ? restI : bars.length - 1)
  const hostW = hostRef.current?.clientWidth ?? 0
  return (
    <div className="absolute inset-0 z-10 overflow-hidden" style={{ pointerEvents: "none" }} data-testid="chart-crosshair">
      {pinLayer()}
      {reading && cursorLayer(reading)}
      {measureLayer()}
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
