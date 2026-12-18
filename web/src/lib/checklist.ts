/** The Parameter checklist in Chart Values, laid out as the table the user chose (2026-12-18): one row a
 *  reading, its direction in red or green, what does not agree in grey. */
import type { CvdCluster } from "./types"

/** `ok`: agrees (a tick) or not (a cross); left out on rows that only inform. */
export interface ChecklistRow { label: string; value: string; tone: "up" | "down" | "info" | "warn" | "plain" | "off"; ok?: boolean }
/** `agree`: how many of the parameters agree, drawn as dots (user, 2026-12-18: "Strong (8 of 9)" read badly). */
/** `look`: the checklist grid (default), or the pictures' signal box ("state") and striped CVD box ("stripes"). */
export interface Checklist { head: [string, string]; agree: [number, number] | null; rows: ChecklistRow[]; look?: "grid" | "state" | "stripes" }

const TIMEFRAMES = [["MTF 60", "1h"], ["MTF 30", "30m"], ["MTF 15", "15m"], ["MTF 5", "5m"], ["MTF 1", "1m"]] as const
/** Read against a level: said as a side of it, not as a direction. */
const SIDES = new Set(["VWAP band", "POC of the day"])

/** `minutes`: the entry check's Central time of day, for the session sir trades apart (7:30 AM - 3 PM CT). */
export function checklistRows(c: CvdCluster, instrument: string, minutes: number | null): Checklist {
  const buy = c.side === "Buy", tone = buy ? "up" : "down", way = buy ? "▲ Bull" : "▼ Bear"
  const agree = c.checks.filter((k) => k.ok).length, all = c.checks.length
  const rows: ChecklistRow[] = [
    { label: "Cluster", value: buy ? "▲ Buy" : "▼ Sell", tone },
    ...c.checks.map((k): ChecklistRow => ({ ...reading(k), ok: k.ok })),
    { label: "Score", value: `${c.score} of 12`, tone: "info" },
    ...(minutes == null ? [] : [{ label: "Session", value: minutes >= 450 && minutes < 900 ? "Day" : "Night", tone: "info" } as ChecklistRow]),
    ...TIMEFRAMES.map(([label, tf]): ChecklistRow => (c.tfs.includes(tf) ? { label, value: way, tone, ok: true } : { label, value: "None", tone: "off", ok: false })),
    { label: "Swing broken", value: c.structure?.broken ? `${buy ? "Above" : "Below"} ${c.structure.price.toFixed(2)}` : "Not yet", tone: c.structure?.broken ? tone : "off", ok: !!c.structure?.broken },
    { label: "Trade", value: c.trade ? "Taken" : "None", tone: c.trade ? "plain" : "off" },
  ]
  return { head: ["Parameter checklist", instrument], agree: all ? [agree, all] : null, rows }

  function reading(k: CvdCluster["checks"][number]): ChecklistRow {
    if (k.name === "Swing 10 Leg") return { label: "Swing struct", value: k.ok ? `${way} (${k.value.replace(" ", " / ")})` : `↔ Mixed (${k.value.replace(" ", " / ")})`, tone: k.ok ? tone : "warn" }
    if (k.name === "Volume") return { label: k.name, value: `${k.ok ? "High" : "Low"} (${k.value})`, tone: k.ok ? "up" : "warn" }
    if (k.name.startsWith("EMA")) return { label: "EMA trend", value: k.ok ? way : k.value === "mixed" ? "↔ Mixed" : k.value === "up" ? "▲ Bull" : "▼ Bear", tone: k.ok ? tone : "off" }
    const label = k.name === "POC of the day" ? "POC" : k.name === "VWAP band" ? "VWAP" : k.name
    if (SIDES.has(k.name)) return { label, value: k.ok === buy ? "Above" : "Below", tone: k.ok ? tone : "off" }
    return { label, value: k.ok ? `${way} (${k.value})` : `No (${k.value})`, tone: k.ok ? tone : "off" }
  }
}
