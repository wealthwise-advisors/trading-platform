// A block of the setup form (Market Grid). Since 2026-12-18 a platform's plain panel: a thin border,
// a header with the section's icon in line and its title; no numbered 1-2-3 badges, tiles, rings or
// springing ticks (the user: the app "looks AI-made"). `n` and `done` stay in the props so callers
// keep compiling; nothing draws them.

import type { Check } from "lucide-react"
import type { ReactNode } from "react"
import { Reveal } from "@/components/motion/primitives"

export function StepSection({
  title, hint, Icon, delay = 0, children,
}: {
  n: number
  title: string
  /** Right-aligned summary, rendered as a chip. */
  hint?: ReactNode
  /** The section's icon, drawn in line before the title. */
  Icon?: typeof Check
  /** Kept for callers; not drawn. */
  done?: boolean
  delay?: number
  children: ReactNode
}) {
  return (
    <Reveal delay={delay}>
      <section className="step-section rounded-md border border-[color:var(--hairline-soft)] bg-[var(--surface-1)] overflow-hidden">
        <header className="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-4 py-2
                           border-b border-[color:var(--hairline-soft)]">
          {Icon && <Icon size={16} strokeWidth={1.9} className="shrink-0 text-muted-foreground" aria-hidden />}

          {/* h2, not h3: the page's only heading above these is the h1, so an h3
              skipped a level and left anyone navigating by heading unable to tell
              whether a step was nested inside something they had missed. */}
          <h2 className="text-[14px] font-semibold text-foreground">
            {title}
          </h2>

          {hint && (
            <span className="ml-auto flex items-center gap-2 rounded border border-[color:var(--hairline-soft)]
                             px-2.5 py-1 text-[12px] font-medium text-foreground">
              {hint}
            </span>
          )}
        </header>

        <div className="px-4 py-2.5">{children}</div>
      </section>
    </Reveal>
  )
}
