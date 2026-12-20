// Session-anchored Volume Profile geometry (time per profile = DAY / WEEK).
//
// Each profile is drawn inside its own session's x-range as filled rects,
// rather than on the right-hand overlay. Rects are used instead of bar traces
// because a horizontal bar on a date axis has no natural way to express
// "extend N milliseconds from this timestamp" per profile.
//
// Extracted from the chart component so the x-boundary handling is testable:
// these shapes are positioned with xref "x", so serializing a boundary as UTC
// would slide the whole per-session profile off the axis by the browser's UTC
// offset -- the same defect that made the candlestick trace disappear. See
// lib/isoTime.ts.

import type { Annotations, Shape } from "plotly.js"
import type { ProfileSlice } from "@/lib/volumeProfile"
import { formatterFor } from "@/lib/isoTime"
import type { PlotStyles } from "@/lib/vpPlotStyles"
import { compactVolume, rowParts, type VpLook } from "@/lib/vpExtras"

export interface ProfileLevelToggles {
  poc: boolean
  vah: boolean
  val: boolean
  profileHigh: boolean
  profileLow: boolean
}

export function buildSessionProfileShapes(
  slices: ProfileSlice[],
  opacityPct: number,
  show: ProfileLevelToggles,
  /** Per-plot colour, style and width from the study dialog. Omitted, the
   *  levels keep the colours they have always had. Draw as does not apply:
   *  these are shapes, which only draw as lines. */
  styles?: PlotStyles,
  /** TradingView's look (2026-12-20); omitted, drawn exactly as before. extendTo: the last bar's time. */
  look?: VpLook & { extendTo?: string; boxColor?: string },
): Partial<Shape>[] {
  if (!slices.length) return []
  const out: Partial<Shape>[] = []
  const a = opacityPct / 100
  const fmtX = formatterFor(slices[0].startT)

  for (const slice of slices) {
    const { profile: p, startT, endT } = slice
    const x0 = Date.parse(startT)
    const span = Math.max(Date.parse(endT) - x0, 60_000)
    const maxVol = Math.max(...p.volumes, 1)
    const half = (p.binSize ?? 0) / 2
    const inVA = (price: number) =>
      p.val != null && p.vah != null && price >= p.val && price <= p.vah

    // TradingView's Histogram Box: the session's time span by the profile's price span.
    if (look?.boxColor && p.prices.length) {
      out.push({ type: "rect", xref: "x", yref: "y", layer: "below", x0: fmtX(x0), x1: fmtX(x0 + span),
                 y0: p.prices[0] - half, y1: p.prices[p.prices.length - 1] + half, fillcolor: "rgba(0,0,0,0)",
                 line: { color: look.boxColor, width: 1 } } as Partial<Shape>)
    }
    if (look) {
      // Each row's pieces laid end to end, from the session's start, or back from its end (placement right).
      const parts = rowParts(p.prices, p.volumes, p.val, p.vah, slice.up, look, opacityPct)
      const longest = Math.max(...parts.map((r) => r.reduce((s, x) => s + x.len, 0)), 1)
      const room = span * Math.min(100, Math.max(1, look.widthPct)) / 100
      const fromRight = look.placement === "right"
      p.prices.forEach((price, i) => {
        let at = 0
        for (const part of parts[i]) {
          if (part.len <= 0) continue
          const a0 = (at / longest) * room, a1 = ((at + part.len) / longest) * room
          at += part.len
          out.push({ type: "rect", xref: "x", yref: "y", layer: "below",
                     x0: fmtX(fromRight ? x0 + span - a1 : x0 + a0), x1: fmtX(fromRight ? x0 + span - a0 : x0 + a1),
                     y0: price - half, y1: price + half, fillcolor: part.color, line: { width: 0 } } as Partial<Shape>)
        }
      })
    }
    p.prices.forEach((price, i) => {
      if (look) return
      const frac = p.volumes[i] / maxVol
      if (frac <= 0) return
      out.push({
        type: "rect", xref: "x", yref: "y", layer: "below",
        x0: fmtX(x0),
        x1: fmtX(x0 + span * frac * 0.9),
        y0: price - half, y1: price + half,
        fillcolor: inVA(price)
          ? `rgba(56,189,248,${(a * 0.68).toFixed(3)})`
          : `rgba(56,189,248,${(a * 0.26).toFixed(3)})`,
        line: { width: 0 },
      } as Partial<Shape>)
    })

    // Per-profile levels, each spanning only its own session.
    const levels: [keyof ProfileLevelToggles, number | null, string, string][] = [
      ["poc", p.poc, "#ffffff", "solid"],
      ["vah", p.vah, "#ff3b30", "dash"],
      ["val", p.val, "#2f80ff", "dash"],
      ["profileHigh", p.prices.length ? p.prices[p.prices.length - 1] + half : null, "#94a3b8", "dot"],
      ["profileLow", p.prices.length ? p.prices[0] - half : null, "#94a3b8", "dot"],
    ]
    for (const [key, value, color, dash] of levels) {
      if (!show[key] || value == null) continue
      const st = styles?.[key]
      out.push({
        type: "line", xref: "x", yref: "y",
        // Extend POC / VAH / VAL Right: on to the chart's last candle.
        x0: fmtX(x0), x1: look?.extendTo && (key === "poc" || key === "vah" || key === "val") && look.extend[key] ? look.extendTo : fmtX(x0 + span),
        y0: value, y1: value,
        // Width 1 keeps the thinner 1.1px these session levels have always used.
        line: {
          color: st ? st.color : color,
          width: st && st.width > 1 ? st.width : 1.1,
          dash: st ? st.style : dash,
        },
      } as Partial<Shape>)
    }
  }
  return out
}

/** TradingView's Values: each row's volume (or delta) beside it. shortcut: skipped past 400 rows in all,
 *  where the numbers would only bury the candles; upgrade by labelling only the visible profiles. */
export function sessionValueLabels(slices: ProfileSlice[], look: VpLook): Partial<Annotations>[] {
  if (!look.values || slices.reduce((n, s) => n + s.profile.prices.length, 0) > 400) return []
  const fmtX = slices.length ? formatterFor(slices[0].startT) : (x: number) => String(x)
  return slices.flatMap(({ profile: p, startT, endT, up }) => {
    const x0 = Date.parse(startT), span = Math.max(Date.parse(endT) - x0, 60_000)
    return p.prices.map((price, i) => {
      const u = up?.[i] ?? 0, v = look.volume === "delta" && up ? 2 * u - p.volumes[i] : p.volumes[i]
      return { x: fmtX(look.placement === "right" ? x0 + span : x0), y: price, xref: "x", yref: "y", showarrow: false,
               xanchor: look.placement === "right" ? "right" : "left", text: compactVolume(v), font: { size: 9, color: "#d1d4dc" } } as Partial<Annotations>
    })
  })
}
