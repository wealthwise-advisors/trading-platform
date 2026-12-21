// The Indicators library (user, 20 Dec 2026, design picture 1, after TradingView's Indicators window):
// search, categories on the left, sub-tab pills, one row per study with its switch, name, a short
// description and a gear that opens the study's own settings page (an ⓘ where there is nothing to set).
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Info, Search, Settings as Gear, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { CATEGORIES, libraryRows, subTabs, type Category } from "@/lib/indicatorLibrary"
import { portalTarget } from "./portalTarget"
import type { StudyGroup } from "./StudiesPanel"

export function IndicatorsLibrary({ groups, onSettings, onClose }: {
  groups: StudyGroup[]
  /** Opens the settings window on the group holding the study, at that study. */
  onSettings: (group: string, key: string) => void
  onClose: () => void
}) {
  const [cat, setCat] = useState<Category | "All">("All")
  const [sub, setSub] = useState("All")
  const [q, setQ] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => { searchRef.current?.focus() }, [])
  // A search looks through every category, as TradingView's does.
  const rows = libraryRows(groups, q.trim() ? "All" : cat, q.trim() ? "All" : sub, q)
  const headOf = (r: (typeof rows)[number]) => (cat === "All" || q.trim() ? r.entry.category : r.entry.sub ?? r.entry.category)
  const heads = [...new Set(rows.map(headOf))]
  const pick = (c: Category | "All") => { setCat(c); setSub("All"); setQ("") }
  return createPortal(
    <div className="il-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label="Indicators" className="il-window"
           onKeyDown={(e) => { if (e.key === "Escape") onClose() }}>
        <header className="il-head">
          <h2>Indicators</h2>
          <button type="button" className="il-close" aria-label="Close indicators" onClick={onClose}><X className="h-5 w-5" aria-hidden /></button>
        </header>
        <label className="il-search">
          <Search className="h-4 w-4" aria-hidden />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search indicators" />
        </label>
        <div className="il-body">
          <nav className="il-cats" aria-label="Categories">
            {(["All", ...CATEGORIES] as const).map((c) => (
              <button key={c} type="button" className={cn("il-cat", !q.trim() && cat === c && "il-cat-on")}
                      aria-current={!q.trim() && cat === c ? "true" : undefined} onClick={() => pick(c)}>{c}</button>
            ))}
          </nav>
          <section className="il-list" aria-label="Indicators list">
            {!q.trim() && subTabs(cat).length > 2 && (
              <div className="il-tabs" role="tablist" aria-label={`${cat} groups`}>
                {subTabs(cat).map((s) => (
                  <button key={s} type="button" role="tab" aria-selected={sub === s}
                          className={cn("il-tab", sub === s && "il-tab-on")} onClick={() => setSub(s)}>{s}</button>
                ))}
              </div>
            )}
            {!rows.length && <p className="il-empty">Nothing matches “{q}”.</p>}
            {heads.map((h) => (
              <div key={h}>
                <div className="il-sect">{h}</div>
                {rows.filter((r) => headOf(r) === h).map(({ item, group, entry }) => (
                  <div key={item.key} className={cn("il-row", item.checked && "il-row-on")}>
                    <input type="checkbox" className="study-switch" checked={item.checked} disabled={item.disabled}
                           aria-label={item.aria} onChange={(e) => item.onChange(e.target.checked)} />
                    <button type="button" className="il-name" onClick={() => item.onChange(!item.checked)} disabled={item.disabled}>
                      {item.label}
                    </button>
                    <span className="il-desc">{entry.description}</span>
                    {item.settings ? (
                      <button type="button" className="il-gear" aria-label={item.settingsLabel ?? `${item.label} settings`}
                              onClick={() => onSettings(group, item.key)}>
                        {item.aboutOnly ? <Info className="h-4 w-4" aria-hidden /> : <Gear className="h-4 w-4" aria-hidden />}
                      </button>
                    ) : <span className="il-gear-gap" aria-hidden />}
                  </div>
                ))}
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>,
    portalTarget(),
  )
}
