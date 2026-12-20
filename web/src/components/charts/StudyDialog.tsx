// One study's settings in its own window, as TradingView opens them from the chart (2026-12-20):
// the study's name, its Inputs / Style / Visibility tabs, and Ok / Cancel that close the window.
import { createContext, useEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { X } from "lucide-react"
import { portalTarget } from "./portalTarget"

/** Set inside a StudyDialog: StudyTabs calls it after Ok or Cancel. */
export const CloseStudyDialog = createContext<(() => void) | null>(null)

export function StudyDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus() }, [])
  return createPortal(
    <div className="sd-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="sd-window"
           onKeyDown={(e) => { if (e.key === "Escape" && !(e.currentTarget as HTMLElement).querySelector('[aria-expanded="true"]')) onClose() }}>
        <header className="sd-top">
          <span>{title}</span>
          <button ref={closeRef} type="button" aria-label={`Close ${title} settings`} onClick={onClose}><X className="h-5 w-5" aria-hidden /></button>
        </header>
        <div className="sd-body">
          <CloseStudyDialog.Provider value={onClose}>{children}</CloseStudyDialog.Provider>
        </div>
      </div>
    </div>,
    portalTarget(),
  )
}
