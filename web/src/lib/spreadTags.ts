/** Keeps the chart's tags (price labels, entry / exit, divergence names ...) from covering each other
 *  (user, 2026-12-21: "boxes collide and hide behind one another"). Measured on the drawn chart, so
 *  it holds for every study, zoom and timeframe without each study knowing about the others. */
export interface TagBox {
  x0: number; x1: number; y0: number; y1: number
  /** Stays where it is; the others keep off it. */
  fixed?: boolean
  /** "level": names a price line, so it slides along it. "point": points at a candle, so it stays near. "scale": on the price scale, only up or down. */
  kind?: "level" | "point" | "scale"
  /** Its row and the plot's sides, never left. */
  lo?: number; hi?: number; left?: number; right?: number
}

const GAP = 2
const hits = (a: TagBox, b: TagBox, dx = 0, dy = 0) => a.x0 + dx < b.x1 + GAP && b.x0 < a.x1 + dx + GAP && a.y0 + dy < b.y1 + GAP && b.y0 < a.y1 + dy + GAP

/** Every move worth trying, nearest first: what counts as near depends on what the tag names. */
const MOVES = Object.fromEntries(([["level", 1000, 28, 1, 12], ["point", 60, 90, 1.5, 1], ["scale", 0, 150, 1, 1]] as const).map(([kind, xs, ys, wx, wy]) => {
  const out: [number, number][] = []
  for (let dx = -xs; dx <= xs; dx += 10) for (let dy = -ys; dy <= ys; dy += 2) out.push([dx, dy])
  return [kind, out.sort((p, q) => Math.abs(p[0]) * wx + Math.abs(p[1]) * wy - Math.abs(q[0]) * wx - Math.abs(q[1]) * wy)]
})) as Record<"level" | "point" | "scale", [number, number][]>

const outside = (b: TagBox) => b.y0 < (b.lo ?? -Infinity) || b.y1 > (b.hi ?? Infinity) || b.x0 < (b.left ?? -Infinity) - 3 || b.x1 > (b.right ?? Infinity) + 3

/** How far right and down each box moves: the least that clears the others, inside its own row. */
export function spreadTags(boxes: TagBox[]): [number, number][] {
  const placed = boxes.filter((b) => b.fixed), out = boxes.map((): [number, number] => [0, 0])
  boxes.map((b, i) => [b, i] as const).filter(([b]) => !b.fixed).sort(([a], [b]) => a.y0 - b.y0).forEach(([b, i]) => {
    if (placed.some((p) => hits(b, p)) || outside(b)) {
      out[i] = MOVES[b.kind ?? "point"].find(([dx, dy]) => b.y0 + dy >= (b.lo ?? -Infinity) && b.y1 + dy <= (b.hi ?? Infinity)
        && b.x0 + dx >= (b.left ?? -Infinity) && b.x1 + dx <= (b.right ?? Infinity) && !placed.some((p) => hits(b, p, dx, dy))) ?? [0, 0]
    }
    const [dx, dy] = out[i]
    placed.push({ ...b, x0: b.x0 + dx, x1: b.x1 + dx, y0: b.y0 + dy, y1: b.y1 + dy })
  })
  return out
}

/** Sorted positions, each moved as little as needed so neighbours are `gap` apart and all stay inside 0..length. */
export function spaceOut(at: number[], gap: number, length: number): number[] {
  const groups: { sum: number; n: number }[] = []
  const start = (g: { sum: number; n: number }) => Math.min(Math.max(g.sum / g.n, gap / 2), length - gap / 2 - (g.n - 1) * gap)
  for (const y of at) {
    groups.push({ sum: y, n: 1 })
    for (let b = groups.at(-1)!, a = groups.at(-2); a && start(b) < start(a) + a.n * gap; b = groups.at(-1)!, a = groups.at(-2)) {
      groups.splice(-2, 2, { sum: a.sum + b.sum - b.n * a.n * gap, n: a.n + b.n })
    }
  }
  return groups.flatMap((g) => Array.from({ length: g.n }, (_, i) => start(g) + i * gap))
}

/** The swing's own tags and the rows' titles stay: the others move around them. */
const STAYS = /^(HH|HL|LH|LL|EH|EL|H|L|On screen: .*|Since .*|[▾▸] .*)$/

/** An annotation of this name names a price line and may slide along it, as one placed across the whole plot may; every other tag stays by its point. */
export const SLIDES = "slides"
/** An annotation of this name is left out while it fits nowhere. */
export const WAITS = "waits"
/** As WAITS, its arrow leaving its point downwards and bending into the box. */
export const BENDS = "bends"
const MAY_WAIT = /^((Bullish|Bearish) divergence|(Buyers|Sellers) took over|Peak |Low )/

/** Where names hanging under a graph go, for ascending times `at`, each name `width` long: to the right of
 *  its arrow, or to the left near the end, and on which line (0 = highest) so no arrow crosses another's name. */
export function nameLanes(at: number[], width: number, end: number): { left: boolean; line: number }[] {
  const out = at.map((t) => ({ left: end - t < width, line: 0 }))
  for (let i = at.length - 2; i >= 0; i--) if (out[i + 1].left && at[i + 1] - at[i] < 2 * width) out[i].left = true
  // shortcut: four lines at most, a fifth close neighbour is crossed; more lines when someone zooms that far out
  const under = (i: number, j: number) => { if (out[j] && out[i].left === out[j].left && Math.abs(at[i] - at[j]) < width) out[i].line = Math.min(3, out[j].line + 1) }
  for (let i = at.length - 1; i >= 0; i--) if (!out[i].left) under(i, i + 1)
  for (let i = 0; i < at.length; i++) if (out[i].left) under(i, i - 1)
  return out
}

/** The line from a point to its box, with its head at the box: straight, or down and then sideways. */
export function arrowTo(x: number, y: number, b: { x0: number; x1: number; y0: number; y1: number }, bends: boolean): string {
  const right = (b.x0 + b.x1) / 2 >= x
  const [ex, ey] = bends ? [right ? b.x0 : b.x1, (b.y0 + b.y1) / 2] : [Math.min(Math.max(x, b.x0 + 6), b.x1 - 6), y > b.y1 ? b.y1 : b.y0]
  const room = bends && (right ? ex > x + 8 : ex < x - 8)
  const a = room ? (right ? 0 : Math.PI) : Math.atan2(ey - y, ex - x)
  const wing = (t: number) => `${(ex - 7 * Math.cos(a + t)).toFixed(1)},${(ey - 7 * Math.sin(a + t)).toFixed(1)}`
  return `M${x},${y}${room ? `L${x},${ey - 14}Q${x},${ey} ${x + (right ? 14 : -14)},${ey}` : ""}L${ex},${ey}M${wing(0.45)}L${ex},${ey}L${wing(-0.45)}`
}

export function spreadDrawnTags(gd: HTMLElement) {
  const L = (gd as HTMLElement & { _fullLayout?: Record<string, { _offset?: number; _length?: number }> })._fullLayout
  if (!L) return
  const notes = (gd as HTMLElement & { layout?: { annotations?: { name?: string; xref?: string }[] } }).layout?.annotations
  const note = (g: SVGGElement) => notes?.[Number(g.closest(".annotation")?.getAttribute("data-index"))]
  const slides = (g: SVGGElement) => note(g)?.name === SLIDES || note(g)?.xref === "paper"
  const waits = (g?: SVGGElement) => !!g && (note(g)?.name === WAITS || note(g)?.name === BENDS || MAY_WAIT.test(g.textContent!))
  const { top, left: side } = gd.getBoundingClientRect(), left = side + (L.xaxis?._offset ?? 0), right = left + (L.xaxis?._length ?? 0)
  const rows = Object.keys(L).filter((k) => /^yaxis\d*$/.test(k)).map((k) => [top + (L[k]._offset ?? 0), top + (L[k]._offset ?? 0) + (L[k]._length ?? 0)] as const)
  const tags = [...gd.querySelectorAll<SVGGElement>("g.annotation .annotation-text-g")].filter((g) => {
    g.style.translate = ""
    const bg = g.querySelector<SVGElement>("rect.bg")
    return !!bg && Number(bg.style.fillOpacity || 1) > 0 && !!g.textContent
  })
  const whole = rows.length ? [Math.min(...rows.map((r) => r[0])), Math.max(...rows.map((r) => r[1]))] as const : undefined
  const boxes = tags.map((g): TagBox => {
    const r = g.querySelector("rect.bg")!.getBoundingClientRect(), mid = (r.top + r.bottom) / 2
    // Hanging between two rows it may use either, but never leaves the plot.
    const row = rows.find(([a, b]) => mid >= a && mid <= b) ?? (waits(g) ? whole : undefined)
    return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom, fixed: STAYS.test(g.textContent!.trim()), lo: row?.[0], hi: row?.[1],
             ...(r.left >= right - 2 || r.right <= left + 2 ? { kind: "scale" as const, lo: row && row[0] - 24, hi: row && row[1] + 24 } : { left, right, kind: slides(g) ? "level" as const : "point" as const }) }
  })
  // Swing numbers and the cluster's rings are drawn as points: tags keep off them as well.
  // So are the percentages written on the Volume Delta bars.
  const drawn = [...gd.querySelectorAll<SVGElement>(".scatterlayer .points path.point, .barlayer .bartext")].flatMap((c): TagBox[] => {
    const r = c.getBoundingClientRect()
    return r.width >= 12 ? [{ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom, fixed: true }] : []
  })
  const all = [...boxes, ...drawn], moves = spreadTags(all)
  const at = all.map((b, i): TagBox => ({ ...b, x0: b.x0 + moves[i][0], x1: b.x1 + moves[i][0], y0: b.y0 + moves[i][1], y1: b.y1 + moves[i][1] }))
  const shown = at.map(() => true)
  tags.forEach((g, i) => {
    const [dx, dy] = moves[i]
    if (dx || dy) g.style.translate = `${dx}px ${dy}px`
    // Its arrow starts from where the box went.
    const arrow = g.closest(".annotation")!.querySelector<SVGPathElement>(".annotation-arrow-g path"), d = arrow && (arrow.dataset.d ??= arrow.getAttribute("d") ?? "")
    const m = d && /^M([-\d.e]+),([-\d.e]+)(L.*)$/.exec(d)
    const own = note(g)?.name, tip = d && /L([-\d.e]+),([-\d.e]+)$/.exec(d)
    if (tip && (own === WAITS || own === BENDS)) {
      const o = arrow.ownerSVGElement!.getBoundingClientRect()
      const b = { x0: at[i].x0 - o.left, x1: at[i].x1 - o.left, y0: at[i].y0 - o.top, y1: at[i].y1 - o.top }
      arrow.setAttribute("d", arrowTo(+tip[1], +tip[2], b, own === BENDS)); arrow.style.fill = "none"; arrow.style.strokeDasharray = "none"
    } else if (m) { arrow.setAttribute("d", `M${+m[1] + dx},${+m[2] + dy}${m[3]}`); if (dx || dy) arrow.style.strokeDasharray = "none" }
    // Zoomed far out there is no room for every order-flow note: one that fits nowhere waits for a closer zoom.
    shown[i] = !waits(g) || !outside(at[i]) && !at.some((o, j) => j !== i && shown[j] && (j < i || !waits(tags[j])) && hits(at[i], o))
    g.closest<SVGGElement>(".annotation")!.style.visibility = shown[i] ? "" : "hidden"  // its arrow with it
  })
  // A bar's percentage left under a tag would show in halves.
  gd.querySelectorAll<SVGElement>(".barlayer .bartext").forEach((c) => {
    const r = c.getBoundingClientRect(), box = { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }
    c.style.visibility = at.some((b, i) => i < tags.length && shown[i] && hits(b, box)) ? "hidden" : ""
  })
}
