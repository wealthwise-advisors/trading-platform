// Study sets (2026-11-30): one click turns a named group of studies on and every other
// one off. Works on the Studies list itself, so a new study joins sets with no extra code.
import type { StudyGroup, StudyItem } from "./StudiesPanel"

export interface StudySet { name: string; keys: string[] }

export const BUILT_IN_SETS: StudySet[] = [
  // The divergences sit on 10 Leg points, so the swing count comes with them.
  { name: "Order flow", keys: ["count", "delta", "cvd", "div"] },
  { name: "Momentum", keys: ["rsi2", "rsi13", "stochrsi", "mfi"] },
  // "New designs" removed (user, 2026-12-18): each design has its own switch in Settings.
  { name: "Candles only", keys: [] },
]

/** The studies with their own switch: children, not their parents; no settings rows. */
function switches(items: StudyItem[]): StudyItem[] {
  return items.flatMap((i) => (i.children?.length ? switches(i.children) : i.noSwitch ? [] : [i]))
}
const all = (groups: StudyGroup[]) => groups.flatMap((g) => switches(g.items))

export function keysOn(groups: StudyGroup[]): string[] {
  return all(groups).filter((i) => i.checked).map((i) => i.key)
}

export function applySet(groups: StudyGroup[], keys: string[]): void {
  for (const i of all(groups)) {
    const on = keys.includes(i.key)
    if (i.checked !== on) i.onChange(on)
  }
}

export function matchesSet(groups: StudyGroup[], keys: string[]): boolean {
  const on = keysOn(groups)
  return on.length === keys.length && keys.every((k) => on.includes(k))
}
