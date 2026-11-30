// Drag the gap between two chart rows to resize them (2026-11-30). A guide line follows
// the drag and the new sizes land on release: one Plotly redraw per drag, not per pixel.
// Double-click a gap to put every row back to its default size.
import { useEffect, useState, type RefObject } from "react"

interface Ax { _offset: number; _length: number }
export interface ResizeRow { name: string; axis: string; weight: number; folded: boolean }

/** Moving the gap by `dy` px: the two rows trade height, neither below `min` px; their weight total is kept. */
export function resizePair(wa: number, wb: number, ha: number, hb: number, dy: number, min = 40): [number, number] {
  const total = ha + hb
  const nha = Math.min(Math.max(ha + dy, min), total - min)
  const w = wa + wb
  const a = (w * nha) / total
  return [a, w - a]
}

const layoutKey = (axis: string) => (axis === "y" ? "yaxis" : `yaxis${axis.slice(1)}`)

export function RowResizeHandles({ hostRef, rows, onResize, onReset }: {
  hostRef: RefObject<HTMLDivElement | null>
  rows: ResizeRow[]
  onResize: (weights: Record<string, number>) => void
  onReset: () => void
}) {
  // Re-read Plotly's layout after each draw: the gaps move with every resize and fold.
  const [, setDrawn] = useState(0)
  const [drag, setDrag] = useState<{ k: number; y0: number; dy: number } | null>(null)
  useEffect(() => {
    const bump = () => setDrawn((n) => n + 1)
    const id = requestAnimationFrame(bump)
    const gd = hostRef.current?.querySelector(".js-plotly-plot") as unknown as
      { on?: (e: string, f: () => void) => void; removeListener?: (e: string, f: () => void) => void } | null
    gd?.on?.("plotly_afterplot", bump)
    return () => { cancelAnimationFrame(id); gd?.removeListener?.("plotly_afterplot", bump) }
  }, [hostRef, rows])

  const full = (hostRef.current?.querySelector(".js-plotly-plot") as unknown as { _fullLayout?: Record<string, Ax | undefined> } | null)?._fullLayout
  const xa = full?.xaxis
  if (!full || !xa || rows.length < 2) return null
  const axes = rows.map((r) => full[layoutKey(r.axis)])
  if (axes.some((a) => !a)) return null

  const start = (k: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const y0 = e.clientY
    setDrag({ k, y0, dy: 0 })
    const move = (ev: PointerEvent) => setDrag({ k, y0, dy: ev.clientY - y0 })
    const up = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerup", up)
      setDrag(null)
      const dy = ev.clientY - y0
      if (Math.abs(dy) < 2) return
      const a = axes[k]!, b = axes[k + 1]!
      const [wa, wb] = resizePair(rows[k].weight, rows[k + 1].weight, a._length, b._length, dy)
      onResize({ [rows[k].name]: wa, [rows[k + 1].name]: wb })
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerup", up)
  }

  return (
    <>
      {rows.slice(0, -1).map((r, k) => {
        if (r.folded || rows[k + 1].folded) return null
        const a = axes[k]!, b = axes[k + 1]!
        const gap = (a._offset + a._length + b._offset) / 2
        const live = drag?.k === k
        const y = live ? Math.min(Math.max(gap + drag!.dy, a._offset + 40), b._offset + b._length - 40) : gap
        return (
          <div key={r.name} role="separator" aria-orientation="horizontal"
               aria-label={`Resize ${r.name} and ${rows[k + 1].name}`} data-testid={`row-resize-${k}`}
               title="Drag to resize · double-click to reset all rows"
               className={live ? "row-resize row-resize-live" : "row-resize"}
               style={{ top: y, left: xa._offset, width: xa._length }}
               onPointerDown={start(k)} onDoubleClick={onReset} />
        )
      })}
    </>
  )
}
