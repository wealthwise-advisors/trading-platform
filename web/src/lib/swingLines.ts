// Each swing line joins only the points of its own level (user, 2026-12-12): the 10 Leg line the
// 10 Leg points, the 3 Leg line the 3 Leg points, the 1 Leg line the 1 Leg points. A finer line
// runs inside one stretch of the coarser level and breaks at its points -- drawn through them it
// lay on the coarser line, and across them it joined two lows over the high between.

/** The points in time order with a null (a break in the line) wherever a coarser point lies
 *  between two neighbours. */
export function joinWithin<T extends { t: string }>(pts: ReadonlyArray<T>, coarse: ReadonlyArray<{ t: string }>): (T | null)[] {
  const cuts = coarse.map((c) => c.t).sort()
  const sorted = [...pts].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0))
  const out: (T | null)[] = []
  let k = 0
  sorted.forEach((q, i) => {
    if (i) {
      let crossed = false
      while (k < cuts.length && cuts[k] < q.t) { if (cuts[k] > sorted[i - 1].t) crossed = true; k++ }
      if (crossed) out.push(null)
    } else {
      while (k < cuts.length && cuts[k] < q.t) k++
    }
    out.push(q)
  })
  return out
}
