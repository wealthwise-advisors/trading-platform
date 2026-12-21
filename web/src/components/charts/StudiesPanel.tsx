// Every chart study behind ONE "Studies" button (user, 2026-11-27): groups, then the
// studies in each, then each study's own settings OPENED IN PLACE under it -- step by
// step, setting inside setting, no pop-up of their own.
//
// The checkboxes keep their "Show …" names and the gears their "… settings" names, so
// keyboard users, screen readers and the tests find the same controls as before.
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronDown, ChevronRight, Download, RotateCcw, Search, Settings as Gear, Upload, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { portalTarget } from "./portalTarget"
import { InfoDot } from "@/components/ui/info-dot"
import { StudySetsBar } from "./StudySetsBar"

export interface StudyItem {
  key: string
  label: string
  /** The checkbox's accessible name ("Show VWAP"). */
  aria: string
  checked: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
  title?: string
  /** A one-line summary of the current settings, shown under the name. */
  summary?: string
  /** The study's settings, opened under it by its "… settings" button. */
  settings?: React.ReactNode
  settingsLabel?: string
  /** `settings` is only to read: an ⓘ opens it, not a gear. */
  aboutOnly?: boolean
  /** Studies that belong under this one (RSI → RSI(2), RSI(13)). */
  children?: StudyItem[]
  /** Extra controls shown under the item when it is on (CVD bars / line). */
  extra?: React.ReactNode
  /** A short status line (how many divergences). */
  note?: string | null
  /** A setting, not a study: no on/off switch, not counted as "on". */
  noSwitch?: boolean
}

export interface StudyGroup { title: string; items: StudyItem[] }
/** How the CVD row is drawn: bars (sir, 2026-11-27) or the original line. */
export type CvdStyle = "bars" | "line" | "two"

function countOn(items: StudyItem[]): number {
  return items.reduce((n, i) => n + (i.children ? countOn(i.children) : i.checked && !i.noSwitch ? 1 : 0), 0)
}

function Row({ item, depth, expanded, onExpand }: {
  item: StudyItem; depth: number; expanded: string | null; onExpand: (k: string | null) => void
}) {
  const parent = !!item.children?.length
  const open = expanded === item.key
  return (
    <div className={cn(depth > 0 && "ml-4 border-l border-[color:var(--hairline-soft)] pl-3")}>
      <div className={cn("study-row", open && "study-row-open")}>
        <label className={cn("flex min-w-0 flex-1 items-center gap-2.5", item.disabled ? "opacity-50" : "cursor-pointer")}
               title={item.title}>
          {!item.noSwitch && (
            <input type="checkbox" className="study-switch" checked={item.checked} disabled={item.disabled}
                   aria-label={item.aria} onChange={(e) => item.onChange(e.target.checked)} />
          )}
          <span className="min-w-0">
            <span className={cn("block truncate", parent ? "font-semibold" : "font-medium")}>{item.label}</span>
            {item.summary && <span className="block truncate text-[11px] text-muted-foreground">{item.summary}</span>}
          </span>
        </label>
        {item.settings && (
          <button type="button" aria-label={item.settingsLabel ?? `${item.label} settings`} aria-expanded={open}
                  title={open ? "Close the settings" : "Open the settings"}
                  onClick={() => onExpand(open ? null : item.key)}
                  className={cn("study-open", open && "study-open-on")}>
            <span>Settings</span>
            {open ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
          </button>
        )}
      </div>
      {item.note && <p className="ml-11 -mt-1 mb-1 text-[11px] font-semibold text-amber-300">{item.note}</p>}
      {item.extra && item.checked && <div className="ml-11 mb-1.5">{item.extra}</div>}
      {open && item.settings && (
        <div className="study-settings" role="group" aria-label={item.settingsLabel ?? `${item.label} settings`}>
          {item.settings}
        </div>
      )}
      {item.children?.map((c) => <Row key={c.key} item={c} depth={depth + 1} expanded={expanded} onExpand={onExpand} />)}
    </div>
  )
}

/** The toolbar button: "Settings" with a gear (user, 2026-12-09: they are settings, not studies), with how many are on. */
export function StudiesButton({ open, onClick, active }: { open: boolean; onClick: () => void; active: number }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open} aria-haspopup="dialog"
            className={cn("studies-btn", open && "studies-btn-open")}>
      <Gear className="h-3.5 w-3.5" aria-hidden />
      <span>Settings</span>
      <span className="studies-count" aria-label={`${active} on`}>{active}</span>
      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden />
    </button>
  )
}

/** Studies ▾: the sets, then every setting by name with how many are on; each opens on its own. */
export function StudiesMenu({ groups, onPick, onClose }: {
  groups: StudyGroup[]; onPick: (title: string) => void; onClose: () => void
}) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (!t.isConnected || t.closest(".studies-btn")) return
      if (box.current && !box.current.contains(t)) onClose()
    }
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    document.addEventListener("mousedown", away)
    document.addEventListener("keydown", esc)
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc) }
  }, [onClose])
  return (
    <nav ref={box} className="studies-menu" aria-label="Settings list">
      <StudySetsBar groups={groups} />
      {groups.filter((g) => g.items.length).map((g) => (
        <button key={g.title} type="button" className="studies-menu-item" onClick={() => onPick(g.title)}>
          <span>{g.title}</span>
          {g.items.some((i) => !i.noSwitch) && <span className="studies-menu-n">{countOn(g.items)} on</span>}
        </button>
      ))}
    </nav>
  )
}

export function studiesOn(groups: StudyGroup[]): number {
  return groups.reduce((n, g) => n + countOn(g.items), 0)
}

export function StudiesPanel({ groups, expanded, onExpand, onClose, className, title = "Settings", inline = false }: {
  groups: StudyGroup[]
  title?: string
  /** Sits in the page (Market Grid columns): no outside-click close. */
  inline?: boolean
  expanded: string | null
  onExpand: (key: string | null) => void
  onClose: () => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inline) return
    const away = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      // Native colour pickers and selects open outside the panel's box.
      if (!t.isConnected || t.closest(".studies-btn")) return
      if (box.current && !box.current.contains(t)) onClose()
    }
    document.addEventListener("mousedown", away)
    return () => document.removeEventListener("mousedown", away)
  }, [onClose, inline])
  return (
    <div ref={box} role="dialog" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") onClose() }}
         className={cn("studies-panel", className)}>
      <div className="flex items-center justify-between border-b border-[color:var(--hairline-soft)] px-4 py-3">
        <div>
          <div className="text-sm font-semibold">{title}</div>
          <div className="text-[11px] text-muted-foreground">{studiesOn(groups)} on{inline ? "" : " · Settings opens each one in place"}</div>
        </div>
        <button type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`}
                className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-[color:var(--raise-4)] hover:text-foreground">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="studies-body">
        {/* Always open: a folded group showed a heading with nothing under it (user, 2026-11-27). */}
        {groups.filter((g) => g.items.length).map((g) => (
          <section key={g.title} className="study-group" aria-label={g.title}>
            <div className="study-group-head">
              <span>{g.title}</span>
              {g.items.some((i) => !i.noSwitch) && (
                <span className="text-[11px] font-normal normal-case tracking-normal text-muted-foreground">{countOn(g.items)} on</span>
              )}
            </div>
            <div className="pb-2">
              {g.items.map((i) => <Row key={i.key} item={i} depth={0} expanded={expanded} onExpand={onExpand} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

// ── The settings window (user, 2026-11-27: "like thinkorswim, but more professional") ──
// A proper window, not a dropdown: the studies on the left, grouped, each with its
// switch; the selected one's page on the right -- what it is, then its settings in
// sections, then Reset. The controls keep their names ("Show VWAP", "VWAP settings").

function flatten(items: StudyItem[]): StudyItem[] {
  return items.flatMap((i) => [i, ...flatten(i.children ?? [])])
}

function WindowRow({ item, depth, selected, onSelect }: {
  item: StudyItem; depth: number; selected: string | null; onSelect: (k: string) => void
}) {
  const on = selected === item.key
  return (
    <>
      <div className={cn("sw-row", on && "sw-row-on")} style={{ paddingLeft: 10 + depth * 18 }}>
        {item.noSwitch ? <span className="sw-switch-gap" aria-hidden /> : (
          <input type="checkbox" className="study-switch" checked={item.checked} disabled={item.disabled}
                 aria-label={item.aria} onChange={(e) => item.onChange(e.target.checked)} />
        )}
        <button type="button" className="sw-pick" aria-current={on ? "true" : undefined}
                aria-label={item.settings ? (item.settingsLabel ?? `${item.label} settings`) : `${item.label} details`}
                onClick={() => onSelect(item.key)}>
          <span className={cn("block truncate", item.children?.length ? "font-semibold" : "font-medium")}>{item.label}</span>
        </button>
        {/* No sentences in the list (user, 2026-11-30): the summary and status sit behind the ⓘ. */}
        {(item.summary || item.note) && (
          <InfoDot label={item.label} align="left">
            <span data-testid={`study-note-${item.key}`}>
              {item.summary && <span className="block">{item.summary}</span>}
              {item.note && <span className="block">{item.note}</span>}
            </span>
          </InfoDot>
        )}
        {item.settings && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
      </div>
      {item.children?.map((c) => <WindowRow key={c.key} item={c} depth={depth + 1} selected={selected} onSelect={onSelect} />)}
    </>
  )
}

/** The items whose name (or a child's) contains the search text; their children filtered the same way. */
function matching(items: StudyItem[], q: string): StudyItem[] {
  if (!q) return items
  return items.flatMap((i) => {
    if (i.label.toLowerCase().includes(q)) return [i]
    const kids = matching(i.children ?? [], q)
    return kids.length ? [{ ...i, children: kids }] : []
  })
}

export function SettingsWindow({ title, groups, selected, onSelect, onClose, descriptions = {},
                                 onResetAll, exportData, onImport, fileName = "autotrader-settings.json" }: {
  title: string
  groups: StudyGroup[]
  selected: string | null
  onSelect: (key: string | null) => void
  onClose: () => void
  descriptions?: Record<string, string>
  /** Footer actions; each shows only when given. */
  onResetAll?: () => void
  exportData?: () => unknown
  onImport?: (data: unknown) => void
  fileName?: string
}) {
  const [q, setQ] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const shown = groups.map((g) => ({ ...g, items: matching(g.items, q.trim().toLowerCase()) }))
  const all = groups.flatMap((g) => flatten(g.items))
  const current = all.find((i) => i.key === selected) ?? all.find((i) => i.settings) ?? all[0]
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus() }, [])
  const desc = current ? descriptions[current.key] ?? current.title : undefined
  // At the page's top level (or the full-screen chart's): inside the chart card a blur or transform would trap a fixed window.
  return createPortal(
    <div className="sw-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="sw-window"
           onKeyDown={(e) => {
             // An open ⓘ takes the first Escape for itself.
             if (e.key === "Escape" && !(e.currentTarget as HTMLElement).querySelector('[aria-expanded="true"]')) onClose()
           }}>
        <header className="sw-head">
          <div>
            <div className="text-[15px] font-semibold">{title}</div>
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {studiesOn(groups)} on
              <InfoDot label={title} align="left">Changes apply at once and are remembered.</InfoDot>
            </div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className="sw-close">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </header>
        <div className="sw-body">
          <nav className="sw-list" aria-label={`${title} list`}>
            <label className="sw-search">
              <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label={`Search ${title.toLowerCase()}`} />
            </label>
            {shown.every((g) => !g.items.length) && <p className="px-3 py-4 text-[12px] text-muted-foreground">Nothing matches “{q}”.</p>}
            {shown.filter((g) => g.items.length).map((g) => (
              <section key={g.title} aria-label={g.title}>
                <div className="sw-group">
                  <span>{g.title}</span>
                  {g.items.some((i) => !i.noSwitch) && <span className="sw-group-n">{countOn(g.items)} on</span>}
                </div>
                {g.items.map((i) => <WindowRow key={i.key} item={i} depth={0} selected={current?.key ?? null} onSelect={onSelect} />)}
              </section>
            ))}
          </nav>
          {current && (
            <section className="sw-page" aria-label={`${current.label} page`}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="flex items-center gap-2 text-[17px] font-semibold leading-tight">
                  {current.label}
                  {(desc || current.note) && (
                    <InfoDot label={`${current.label} details`} align="left">
                      {desc && <span className="block">{desc}</span>}
                      {current.note && <span className="block">{current.note}</span>}
                    </InfoDot>
                  )}
                </h3>
                {!current.noSwitch && (
                  <span className={cn("sw-state", current.checked && "sw-state-on")}>{current.checked ? "On" : "Off"}</span>
                )}
              </div>
              {current.extra && current.checked && <div>{current.extra}</div>}
              {current.settings ? (
                <div className="sw-settings" role="group" aria-label={current.settingsLabel ?? `${current.label} settings`}>
                  {current.settings}
                </div>
              ) : null}
            </section>
          )}
        </div>
        <footer className="sw-foot">
          <div className="flex items-center gap-2">
            {onResetAll && (
              <button type="button" className="ui-link-btn gap-1.5"
                      onClick={() => { if (window.confirm("Put every setting here back to its default?")) { onResetAll(); setNote("Every setting is back to its default.") } }}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset all
              </button>
            )}
            {exportData && (
              <button type="button" className="ui-link-btn gap-1.5" onClick={() => {
                const url = URL.createObjectURL(new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" }))
                const a = Object.assign(document.createElement("a"), { href: url, download: fileName })
                a.click(); URL.revokeObjectURL(url); setNote(`Saved as ${fileName}.`)
              }}>
                <Download className="h-3.5 w-3.5" aria-hidden /> Export
              </button>
            )}
            {onImport && (
              <>
                <button type="button" className="ui-link-btn gap-1.5" onClick={() => fileRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" aria-hidden /> Import
                </button>
                <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Settings file to import"
                       onChange={async (e) => {
                         const f = e.target.files?.[0]
                         e.target.value = ""
                         if (!f) return
                         try { onImport(JSON.parse(await f.text())); setNote(`Loaded ${f.name}.`) }
                         catch { setNote(`${f.name} is not a settings file.`) }
                       }} />
              </>
            )}
            {note && <span role="status" className="text-[12px] text-muted-foreground">{note}</span>}
          </div>
          <button type="button" className="btn-solid sw-done" onClick={onClose}>Done</button>
        </footer>
      </div>
    </div>,
    portalTarget(),
  )
}
