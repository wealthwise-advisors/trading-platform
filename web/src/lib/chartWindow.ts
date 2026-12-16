/**
 * How much of the price chart is on screen before any zoom or pan.
 *
 * Two hours, for every bar size up to 1h -- the window the chart has always
 * opened on. A 2h or 4h bar is as wide as that whole window, so it would open on
 * one candle or less. From 2-hour bars up, the default is the last
 * DEFAULT_WINDOW_BARS bars instead, measured between the bars' own timestamps so
 * overnight gaps and weekends do not shrink it.
 *
 * The candle aggregation, the swing-header spacing, the price range and the
 * time range all read this one value, so they always agree about the window.
 */

export const DEFAULT_WINDOW_MS = 2 * 60 * 60 * 1000

/** Bars shown by default once each bar is as wide as the two-hour window. */
export const DEFAULT_WINDOW_BARS = 40

/** The bar size: the smallest gap between consecutive timestamps near the start. */
export function barStepMs(t: readonly string[]): number {
  // The low quartile, not the smallest: 25m and 35m candles start again each day at 1 AM ET, so
  // one gap there is short (5 minutes on 35m) and every volume bar was drawn that thin (2026-12-15).
  const gaps: number[] = []
  for (let i = 1; i < Math.min(t.length, 60); i++) {
    const gap = new Date(t[i]).getTime() - new Date(t[i - 1]).getTime()
    if (gap > 0) gaps.push(gap)
  }
  return gaps.length ? gaps.sort((a, b) => a - b)[Math.floor((gaps.length - 1) / 4)] : 0
}

export function defaultWindowMs(t: readonly string[]): number {
  if (t.length < 2 || barStepMs(t) < DEFAULT_WINDOW_MS) return DEFAULT_WINDOW_MS
  const last = new Date(t[t.length - 1]).getTime()
  const start = new Date(t[Math.max(0, t.length - DEFAULT_WINDOW_BARS)]).getTime()
  return Math.max(last - start, DEFAULT_WINDOW_MS)
}

/**
 * The span the candle aggregation should be told the default view covers.
 *
 * Not defaultWindowMs. That window is clock time and includes the overnight
 * gaps and weekends between bars, while the aggregation turns a span into a
 * bar count by dividing by the bar size. Across forty 2h bars that reads as
 * several times as many bars, and it merged them into 4h candles. For bars of
 * two hours and up the default view IS a bar count, so this hands over exactly
 * that; for every smaller bar it is the same two hours as before.
 */
export function defaultAggregationSpanMs(t: readonly string[]): number {
  const step = barStepMs(t)
  if (t.length < 2 || step < DEFAULT_WINDOW_MS) return DEFAULT_WINDOW_MS
  return Math.min(t.length, DEFAULT_WINDOW_BARS) * step
}

/** Same for the same run however many bars have since been added to it. */
export function chartRunKey(bars: ReadonlyArray<{ t: string }>, interval?: string): string {
  return `${interval ?? ""}|${bars[0]?.t ?? ""}`
}

/**
 * The x window to draw, in ms: the user's view (or the default window ending
 * at the last bar), plus `rightSpaceBars` of empty space -- but ONLY when the
 * view reaches the last bar. That space is room after the latest candle.
 *
 * It used to be added to the end of every view. Panned into the middle, the
 * view then ran ~35 minutes past where the drag left it, and the price scale,
 * fitted to the dragged window, did not cover the candles in that extra
 * stretch: real /ES 5m 2026-11-12, lows at 7593.25 under a scale starting at
 * 7601. The step is the bars' own interval (barStepMs), not the average gap,
 * which overnight breaks inflated.
 */
/**
 * A hand-set view when a live chart gets a new candle. One that reached the newest
 * candle slides with it, keeping its width, as a live chart should; one panned
 * back into the past stays put. Without this a zoomed live chart froze at the
 * moment of the zoom while new candles landed off-screen (sir, 2026-11-24).
 */
export function followLiveEdge<V extends { start: number; end: number }>(
  view: V | null, prevLast: number, newLast: number,
): V | null {
  if (!view || newLast <= prevLast || view.end < prevLast) return view
  const d = newLast - prevLast
  return { ...view, start: view.start + d, end: view.end + d }
}

/**
 * Indices of the bars inside [start, end]. Zoomed in so far that none is inside --
 * the window falls between two candles -- the nearest bar on each side instead, so a
 * scale fitted to "what is on screen" always has something real to fit.
 */
export function windowIndices(ms: readonly number[], start: number, end: number): number[] {
  const inside: number[] = []
  for (let i = 0; i < ms.length; i++) if (ms[i] >= start && ms[i] <= end) inside.push(i)
  if (inside.length || !ms.length) return inside
  let before = -1, after = -1
  for (let i = 0; i < ms.length; i++) {
    if (ms[i] < start) before = i
    else if (ms[i] > end && after < 0) after = i
  }
  return [before, after].filter((i) => i >= 0)
}

export function xWindowMs(
  t: readonly string[],
  view: { start: number; end: number } | null,
  defaultWindow: number,
  rightSpaceBars: number,
): [number, number] | undefined {
  if (t.length < 2) return undefined
  const first = new Date(t[0]).getTime()
  const last = new Date(t[t.length - 1]).getTime()
  const step = barStepMs(t) || 60_000
  // Dragged past either end, the view stops at the data and keeps its width:
  // clamping each end on its own let a view dragged before the first bar end
  // BEFORE it starts -- an empty, inverted chart.
  // Past the last bar it slides back the same way: clipping only the end shrank a pan into
  // the edge to a few candles (2026-11-30).
  const width = Math.min(view ? Math.max(view.end - view.start, step) : defaultWindow, last - first)
  const start = Math.max(first, Math.min(view ? view.start : last - defaultWindow, last - Math.max(width, step)))
  const end = Math.min(last, start + width)
  const pad = end >= last ? step * rightSpaceBars : 0
  return [start, end + pad]
}

export type PxBox = { x0: number; x1: number; y0: number; y1: number }

/** How many pixels to push each swing number outward (above a high, below a low) so that it
 *  lands on no number already drawn (`taken`, then the ones placed before it). Sir, 2026-12-09:
 *  numbers v and ix were missing on 6 Jan 2022 1m -- dropped for overlapping -- so a number is
 *  now moved, never hidden. `dirs`: 1 for a high (moves up = smaller y), -1 for a low. When no
 *  step within `maxSteps` is free the last one is used: the number is still drawn. */
export function numberOffsets(boxes: readonly PxBox[], taken: readonly PxBox[], dirs: readonly number[],
                              stepPx: number, maxSteps = 16, view?: readonly [number, number]): number[] {
  // Only numbers on screen (and a margin) are placed, and each is compared with the boxes in
  // its own x-cells only: every point of the whole run against every other froze the chart
  // while it was dragged (2026-12-10).
  const CELL = 64
  const grid = new Map<number, PxBox[]>()
  const cells = (b: PxBox) => {
    const out: number[] = []
    for (let c = Math.floor(b.x0 / CELL); c <= Math.floor(b.x1 / CELL); c++) out.push(c)
    return out
  }
  const add = (b: PxBox) => { for (const c of cells(b)) { const l = grid.get(c); if (l) l.push(b); else grid.set(c, [b]) } }
  const hit = (a: PxBox, b: PxBox) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
  const free = (b: PxBox) => cells(b).every((c) => !(grid.get(c) ?? []).some((d) => hit(b, d)))
  const shown = (b: PxBox) => !view || (b.x1 >= view[0] && b.x0 <= view[1])
  taken.filter(shown).forEach(add)
  return boxes.map((b, n) => {
    if (!shown(b)) return 0
    let off = 0
    for (let k = 0; k <= maxSteps; k++) {
      off = k * stepPx
      const dy = -dirs[n] * off
      const moved = { x0: b.x0, x1: b.x1, y0: b.y0 + dy, y1: b.y1 + dy }
      if (free(moved) || k === maxSteps) {
        add(moved)
        break
      }
    }
    return off
  })
}


type Trace = Record<string, unknown> & { x?: unknown }
/** Every long time-series trace cut to `win` (ms) plus one point past each edge, so a line still
 *  runs off the screen. Each array of the trace that is per point (same length as x, also inside
 *  marker / line) is cut the same way. Plotly redrew all ~76,000 points of 2 days of 1m on every
 *  drag step (2026-12-10). Traces shorter than `minLen` or with unsorted x are left whole. */
export function sliceToWindow<T>(data: readonly T[], win: readonly [number, number] | null, minLen = 200): T[] {
  if (!win) return [...data]
  const ms = (v: unknown) => (typeof v === "number" ? v : new Date(String(v)).getTime())
  return data.map((tr) => {
    const x = (tr as Trace).x
    if (!Array.isArray(x) || x.length < minLen) return tr
    // A null x is a break in a line (the 3 Leg line breaks at every 10 Leg point): it takes the time
    // of the point before it, or the search below lands on it and keeps two points of the line
    // (2026-12-12, 2 of 329 kept).
    const keys: number[] = []
    for (let i = 0; i < x.length; i++) keys.push(x[i] == null ? (i ? keys[i - 1] : -Infinity) : ms(x[i]))
    const first = keys[0], last = keys[keys.length - 1]
    if (!(first <= last)) return tr
    const lower = (bound: number) => { let lo = 0, hi = x.length; while (lo < hi) { const m = (lo + hi) >> 1; if (keys[m] < bound) lo = m + 1; else hi = m } return lo }
    const a = Math.max(0, lower(win[0]) - 1), b = Math.min(x.length, lower(win[1] + 1) + 1)
    if (a === 0 && b === x.length) return tr
    const n = x.length
    const cut = (o: Record<string, unknown>) => {
      const out: Record<string, unknown> = { ...o }
      for (const [k, v] of Object.entries(o)) if (Array.isArray(v) && v.length === n) out[k] = v.slice(a, b)
      return out
    }
    const out = cut(tr as Trace)
    for (const k of ["marker", "line", "hoverlabel"]) {
      const sub = (tr as Trace)[k]
      if (sub && typeof sub === "object" && !Array.isArray(sub)) out[k] = cut(sub as Record<string, unknown>)
    }
    return out as T
  })
}
