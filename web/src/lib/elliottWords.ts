/**
 * The Elliott Wave hover in plain words (2026-12-03: "Elliott Wave is not done"). The engine was
 * complete as far as its rules go, but the hover said "state: undecidable · Blocked by: IMP-02,
 * OQ-24" and never showed the Fibonacci ratios it had measured. Same facts, readable.
 */
import type { EWWave } from "./types"

const NAMES: Record<string, [string, number]> = {
  impulse: ["Impulse", 5], leading_diagonal: ["Leading Diagonal", 5], ending_diagonal: ["Ending Diagonal", 5],
  zigzag: ["Zigzag", 3], flat: ["Flat", 3], flat_running: ["Running Flat", 3],
}

/** Why a structure is not fully checked, per rule / open question the engine could not settle. */
const WHY: Record<string, string> = {
  "IMP-02": "waves 1, 3 and 5 are too small to check for 5 waves of their own",
  "IMP-06": "RSI(13) is not available to check wave 5's momentum",
  "OQ-24": "whether a wave is extended is not judged (the reference gives no number)",
  "FLR-01": "Regular or Expanded flat is not decided (the reference gives no number)",
  "FLR-02": "Regular or Expanded flat is not decided (the reference gives no number)",
  "FLE-02": "Regular or Expanded flat is not decided (the reference gives no number)",
  "OQ-09": "", "OQ-10": "",   // same reason as FLR / FLE above: said once
  "OQ-25": "its sub-waves are counted loosely (the reference is unclear)",
  "OQ-26": "the reference contradicts itself on its swing count",
}

/** Guideline values per measured ratio, as the reference states them (docs/ELLIOTT_WAVE.md). */
const RATIOS: [key: string, words: string, guide: number[], note?: string][] = [
  ["IMP-F01_wave2_over_wave1", "Wave 2 = {}% of wave 1", [50, 61.8, 76.4, 85.4]],
  ["IMP-F03_wave4_over_wave3", "Wave 4 = {}% of wave 3", [14.6, 23.6, 38.2]],
  ["IMP-F04_wave5_over_wave1", "Wave 5 = {}% of wave 1", [100]],
  ["IMP-F04_wave5_over_net_1_3", "Wave 5 = {}% of waves 1–3", [61.8]],
  ["ZZ-F01_waveB_over_waveA", "Wave B = {}% of wave A", [50, 61.8, 76.4, 85.4]],
  ["ZZ-F02_waveC_over_waveA", "Wave C = {}% of wave A", [61.8, 100, 123.6]],
]

const money = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function ewHover(s: EWWave, time: (t: string) => string): string {
  const [name, waves] = NAMES[s.structure_type ?? ""] ?? [s.structure_type ?? "Wave", 0]
  const move = s.end_price - s.start_price
  const lines = [
    `<b>${name}${waves ? `, ${waves} waves ${s.direction ?? ""}` : ""}</b>`,
    `${time(s.start_t)} → ${time(s.end_t)}`,
    `${money(s.start_price)} → ${money(s.end_price)} (${move >= 0 ? "+" : "−"}${money(Math.abs(move))})`,
  ]
  if (s.state === "undecidable") {
    const why = [...new Set(s.blocked_by.map((b) => WHY[b] ?? (b in WHY ? "" : `rule ${b} is not checked`)).filter(Boolean))]
    lines.push(`<b>Not fully checked</b>${why.length ? `: ${why.join("; ")}` : ""}`)
  } else {
    lines.push("Confirmed: every rule checked")
  }
  for (const [key, words, guide] of RATIOS) {
    const v = s.measurements?.[key]
    if (typeof v !== "number" || !Number.isFinite(v)) continue
    const pct = v * 100
    const nearest = guide.reduce((a, b) => (Math.abs(b - pct) < Math.abs(a - pct) ? b : a))
    const guideText = guide.length > 1 ? ` (guide ${guide.join(" · ")}%, nearest ${nearest}%)` : ` (guide ${guide[0]}%)`
    lines.push(words.replace("{}", String(Math.round(pct))) + guideText)
  }
  return lines.join("<br>")
}
