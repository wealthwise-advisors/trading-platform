// A study's settings as TradingView lays them out (user, 2026-12-18): Inputs, Style and Visibility tabs,
// and About to read what it is;
// changes held until Ok; Cancel drops them, Defaults puts the study's own values back in the boxes.
import { useContext, useEffect, useState, type ReactNode } from "react"
import { CloseStudyDialog } from "./StudyDialog"
import { StudyAbout } from "./StudyFields"
import { DEFAULT_VISIBILITY, UNITS, useVisibility, type Visibility } from "@/lib/studyVisibility"

export function StudyTabs<T extends object>({ name, visKey, value, defaults, onOk, inputs, pages, style, noVisibility = false }: {
  name: string
  /** No chart timeframe where it is used (Market Grid): no Visibility tab. */
  noVisibility?: boolean
  /** The study's key for its Visibility. */
  visKey: string
  value: T
  defaults: T
  onOk: (v: T) => void
  inputs?: (d: T, set: (p: Partial<T>) => void) => ReactNode
  /** A study with a tab for each of its parts has these in place of Inputs. */
  pages?: { tab: string; body: (d: T, set: (p: Partial<T>) => void) => ReactNode }[]
  /** Omitted for a study with nothing to colour: no Style tab. */
  style?: (d: T, set: (p: Partial<T>) => void) => ReactNode
}) {
  const savedVis = useVisibility((s) => s.by[visKey]) ?? DEFAULT_VISIBILITY
  // In its own window (StudyDialog) Ok and Cancel also close it, as TradingView's do.
  const close = useContext(CloseStudyDialog)
  const saveVis = useVisibility((s) => s.set)
  const tabs = [...(pages?.map((p) => p.tab) ?? ["Inputs"]), ...(style ? ["Style"] : []), ...(noVisibility ? [] : ["Visibility"]), ...(pages ? [] : ["About"])]
  const [tab, setTab] = useState(tabs[0])
  const [draft, setDraft] = useState(value)
  const [vis, setVis] = useState(savedVis)
  // Another study picked, or the values changed elsewhere: the boxes show them.
  // By content: a caller may build `value` afresh on every render.
  const valueKey = JSON.stringify(value), visKeyed = JSON.stringify(savedVis)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the objects
  useEffect(() => { setDraft(value) }, [valueKey])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setVis(savedVis) }, [visKeyed])
  const set = (p: Partial<T>) => setDraft((d) => ({ ...d, ...p }))
  const changed = JSON.stringify(draft) !== JSON.stringify(value) || JSON.stringify(vis) !== JSON.stringify(savedVis)

  return (
    <div className="st-wrap">
      <div className="st-tabs" role="tablist" aria-label={`${name} settings`}>
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "st-tab-on" : undefined} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tab} className="st-panel space-y-1.5">
        {pages?.find((p) => p.tab === tab)?.body(draft, set)}
        {!pages && tab === "Inputs" && inputs?.(draft, set)}
        {!pages && tab === "About" && <StudyAbout study={visKey} name={name} draft={draft} />}
        {tab === "Style" && style?.(draft, set)}
        {tab === "Visibility" && <VisibilityRows vis={vis} onChange={setVis} />}
      </div>
      <div className="st-foot">
        <button type="button" className="st-btn" onClick={() => { setDraft(defaults); setVis(DEFAULT_VISIBILITY) }}>Defaults</button>
        <span className="flex-1" />
        {/* Always enabled, as TradingView's: a button that greys out under the click drops the
            focus out of the window, and Escape then no longer closed it (2026-12-18). */}
        <button type="button" className="st-btn" onClick={() => { setDraft(value); setVis(savedVis); close?.() }}>Cancel</button>
        <button type="button" className="st-btn st-ok" data-changed={changed || undefined} onClick={() => { if (changed) { onOk(draft); saveVis(visKey, vis) } close?.() }}>Ok</button>
      </div>
    </div>
  )
}

/** One row a unit: on or off, and from which count to which, as TradingView's Visibility tab. */
function VisibilityRows({ vis, onChange }: { vis: Visibility; onChange: (v: Visibility) => void }) {
  return (
    <>
      {UNITS.map(([u, label, top]) => {
        const r = vis[u], put = (p: Partial<typeof r>) => onChange({ ...vis, [u]: { ...r, ...p } })
        const num = (v: number, which: "min" | "max") => (
          <input type="number" className="sf-input st-num" min={1} max={top} value={v} aria-label={`${label} ${which === "min" ? "from" : "to"}`} disabled={!r.on}
                 onChange={(e) => {
                   const n = Math.round(e.target.valueAsNumber)
                   if (!Number.isFinite(n)) return
                   const k = Math.min(top, Math.max(1, n))
                   put(which === "min" ? { min: Math.min(k, r.max) } : { max: Math.max(k, r.min) })
                 }} />
        )
        return (
          <div key={u} className="st-vis">
            <label className="flex items-center gap-2">
              <input type="checkbox" className="study-switch" checked={r.on} aria-label={`Show on ${label.toLowerCase()}`} onChange={(e) => put({ on: e.target.checked })} />
              <span className="sf-label">{label}</span>
            </label>
            {num(r.min, "min")}
            <span className="st-track" aria-hidden>
              <span style={{ left: `${((r.min - 1) / Math.max(1, top - 1)) * 100}%`, right: `${100 - ((r.max - 1) / Math.max(1, top - 1)) * 100}%`, opacity: r.on ? 1 : 0.35 }} />
            </span>
            {num(r.max, "max")}
          </div>
        )
      })}
    </>
  )
}
