// The "Sets" strip at the top of the Studies window (2026-11-30): built-in sets plus the
// user's own, saved in this browser. One click shows exactly that set.
import { useState } from "react"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import type { StudyGroup } from "./StudiesPanel"
import { useLayoutStore } from "@/store/layoutStore"
import { applySet, BUILT_IN_SETS, keysOn, matchesSet, type StudySet } from "./studySets"

const STORE_KEY = "autotrader.chart.studysets"

function load(): StudySet[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((s) => typeof s?.name === "string" && Array.isArray(s?.keys)) : []
  } catch { return [] }
}
function store(sets: StudySet[]) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(sets)) } catch { /* private window: kept for this visit only */ }
}

export function StudySetsBar({ groups }: { groups: StudyGroup[] }) {
  const [mine, setMine] = useState(load)
  const [name, setName] = useState("")
  const save = () => {
    const n = name.trim()
    if (!n) return
    const next = [...mine.filter((s) => s.name !== n), { name: n, keys: keysOn(groups) }]
    setMine(next); store(next); setName("")
  }
  const remove = (n: string) => { const next = mine.filter((s) => s.name !== n); setMine(next); store(next) }
  const labels = new Map<string, string>()
  const walk = (items: StudyGroup["items"]) => items.forEach((i) => { labels.set(i.key, i.label); walk(i.children ?? []) })
  groups.forEach((g) => walk(g.items))
  const chip = (s: StudySet, own: boolean) => {
    const on = matchesSet(groups, s.keys)
    const names = s.keys.map((k) => labels.get(k) ?? k).join(", ")
    return (
      <span key={`${own ? "m" : "b"}:${s.name}`} className={cn("set-chip", on && "set-chip-on")}>
        <button type="button" aria-pressed={on} onClick={() => { applySet(groups, s.keys); if (s.focus) useLayoutStore.getState().setFocus(true) }}
                title={s.keys.length ? `Shows only: ${names}` : "Turns every study off"}>{s.name}</button>
        {own && (
          <button type="button" className="set-chip-x" aria-label={`Delete set ${s.name}`} onClick={() => remove(s.name)}>
            <X className="h-3 w-3" aria-hidden />
          </button>
        )}
      </span>
    )
  }
  return (
    <div className="study-sets" role="group" aria-label="Study sets">
      <span className="study-sets-k">Sets</span>
      {BUILT_IN_SETS.map((s) => chip(s, false))}
      {mine.map((s) => chip(s, true))}
      <form className="study-sets-new" onSubmit={(e) => { e.preventDefault(); save() }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this set"
               aria-label="New set name" maxLength={24} />
        <button type="submit" disabled={!name.trim()}>Save set</button>
      </form>
    </div>
  )
}
