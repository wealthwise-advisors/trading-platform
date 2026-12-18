/**
 * The header's navigation, symbol search and account menu.
 *
 * EVERY ITEM GOES SOMEWHERE REAL. The reference design shows Chart, Strategy
 * Lab, Analytics and Reports beside Backtest and Market Grid. This app has no
 * separate "Strategy Lab" screen — it has a Strategy Optimizer tab, which is
 * the same thing under another name — so each link opens the view it names
 * rather than existing as decoration. A nav item that does nothing is worse
 * than one that is missing: it teaches the reader the app is broken.
 *
 * The one control from the reference that is NOT here is the light/dark
 * toggle. The palette, every panel surface, the rail cards and the Plotly
 * templates are all written for dark; a switch would produce a half-lit page,
 * and shipping a broken mode is worse than shipping one good one.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { BarChart3, CalendarDays, CandlestickChart, CalendarRange, FileText, FlaskConical, LayoutGrid, Radar, Search, TrendingUp, type LucideIcon } from "lucide-react"

import { api, type Me } from "@/lib/api"
import { useConfigStore } from "@/store/configStore"

type Page = "backtest" | "replay" | "export" | "scanner" | "calendar"

interface NavItem {
  label: string
  /** Its icon and colour in NAV_ICON (sir: clearly different colours, no look-alikes). */
  img: string
  page: Page
  /** Results tab to open with it, where the name refers to one. */
  tab?: string
  title: string
}

const NAV_ICON: Record<string, [LucideIcon, string]> = {
  chart: [CandlestickChart, "#2dd4bf"], backtest: [BarChart3, "#60a5fa"], "market-grid": [LayoutGrid, "#fb923c"],
  "strategy-lab": [FlaskConical, "#c084fc"], analytics: [TrendingUp, "#4ade80"], "monthly-returns": [CalendarRange, "#f472b6"],
  scanner: [Radar, "#fde047"], calendar: [CalendarDays, "#f87171"], reports: [FileText, "#cbd5e1"],
}

const NAV: NavItem[] = [
  { label: "Chart", img: "chart", page: "backtest", tab: "price",
    title: "The price chart with indicators, swings and trades" },
  { label: "Backtest", img: "backtest", page: "backtest",
    title: "Configure and run a backtest" },
  { label: "Market Grid", img: "market-grid", page: "replay",
    title: "Replay the market bar by bar across timeframes" },
  { label: "Strategy Lab", img: "strategy-lab", page: "backtest", tab: "optimizer",
    title: "Sweep a strategy's parameter grid and rank the runs" },
  { label: "Analytics", img: "analytics", page: "backtest", tab: "pnl",
    title: "P&L distribution across the trades" },
  // Named for what it opens. It was a second "Analytics", copied from the reference
  // header; two pills with one name read as a mistake (user, 2026-11-22).
  { label: "Monthly Returns", img: "monthly-returns", page: "backtest", tab: "monthly",
    title: "Monthly returns, month by month" },
  { label: "Scanner", img: "scanner", page: "scanner",
    title: "Scan the futures list for conditions on their newest bar" },
  { label: "Calendar", img: "calendar", page: "calendar",
    title: "Official US economic release dates: GDP, PCE, FOMC, CPI, jobs" },
  { label: "Reports", img: "reports", page: "export",
    title: "Export raw bars, or download a full backtest report" },
]

/** Initials for the avatar: a person's own, never a placeholder. */
function initials(user: Me): string {
  const source = (user.full_name || user.username || user.email || "").trim()
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : source.slice(0, 2)
  return letters.toUpperCase()
}

export function HeaderNav() {
  const page = useConfigStore((s) => s.page)
  const resultsTab = useConfigStore((s) => s.resultsTab)
  const navSection = useConfigStore((s) => s.navSection)
  const goTo = useConfigStore((s) => s.goTo)

  // EXACTLY ONE PILL IS LIT, and it is the one you pressed.
  //
  // This used to be derived from (page, tab) alone, most-specific-wins. That
  // is right when you arrive somewhere by clicking a RESULTS tab, but wrong
  // when you click a SECTION: "Backtest" selects the results page without
  // naming a tab, so with resultsTab still "price" the derived rule lit
  // "Chart" instead -- pressing Backtest lit a different button, and Backtest
  // could never light at all while the price chart was open. The reference has
  // Backtest lit with the Chart tab active, which the derived rule cannot
  // produce.
  //
  // So an explicit choice wins while it still describes where we are, and the
  // derivation is the fallback for arriving by any other route.
  const navKey = (n: NavItem) => `${n.label}-${n.tab ?? n.page}`
  const chosen = NAV.find((n) => navKey(n) === navSection)
  const chosenStillFits = chosen
    && chosen.page === page
    && (chosen.tab === undefined || chosen.tab === resultsTab)
  const current = (chosenStillFits ? chosen : undefined)
    ?? NAV.find((n) => n.page === page && n.tab === resultsTab)
    ?? NAV.find((n) => n.page === page && !n.tab)
    ?? NAV.find((n) => n.page === page)

  return (
    <nav className="nav-track flex items-center gap-0.5 min-w-0 overflow-x-auto tabs-scroll" aria-label="Sections">
      {NAV.map((n) => (
        <button
          key={navKey(n)}
          type="button"
          title={n.title}
          aria-current={n === current ? "page" : undefined}
          onClick={() => goTo(n.page, n.tab, navKey(n))}
          className={`nav-pill${n === current ? " nav-pill-on" : ""}`}
        >
          {/* A line icon in the tab's own colour (2026-12-18: the filled tiles looked "AI-made"); the colours stay
              clearly apart for sir, who cannot tell close shades apart. */}
          {(() => { const [Icon, hue] = NAV_ICON[n.img]; return <Icon size={16} strokeWidth={1.9} color={hue} className="shrink-0" aria-hidden /> })()}
          <span className="hidden lg:inline">{n.label}</span>
        </button>
      ))}
    </nav>
  )
}

/**
 * Symbol search. Filters the instruments the CURRENT data source actually
 * serves and selects one — searching a list the backtest cannot run would be
 * a search box that lies.
 */
export function SymbolSearch() {
  const dataSource = useConfigStore((s) => s.dataSource)
  const setField = useConfigStore((s) => s.setField)
  const [q, setQ] = useState("")
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const symbolsQ = useQuery({
    queryKey: ["symbols", dataSource],
    queryFn: () => api.symbols(dataSource),
    staleTime: 5 * 60_000,
  })

  const matches = useMemo(() => {
    const needle = q.trim().toUpperCase()
    if (!needle) return []
    return (symbolsQ.data ?? [])
      .filter((s) => s.symbol.toUpperCase().includes(needle) ||
                     s.name.toUpperCase().includes(needle))
      .slice(0, 8)
  }, [q, symbolsQ.data])

  // Clicking away closes the list; without this it hangs over the chart.
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", away)
    return () => document.removeEventListener("mousedown", away)
  }, [])

  const choose = (symbol: string) => {
    setField("symbol", symbol)
    setQ("")
    setOpen(false)
  }

  return (
    <div ref={box} className="relative hidden md:block">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/75"
              aria-hidden />
      <input
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false)
          if (e.key === "Enter" && matches.length) choose(matches[0].symbol)
        }}
        placeholder="Search symbol (e.g., ES, NQ)…"
        aria-label="Search for an instrument"
        className="w-40 xl:w-52 rounded-lg border border-[color:var(--hairline-mid)] bg-[color:var(--raise-2)] py-1.5 pl-8 pr-3
                   text-xs text-foreground placeholder:text-muted-foreground/75 outline-none
                   focus:border-[color:var(--hairline-focus)]"
      />
      {open && q.trim() && (
        <ul className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-[color:var(--hairline-mid)]
                       bg-[var(--surface-1)] shadow-xl">
          {matches.map((s) => (
            <li key={s.symbol}>
              <button type="button" onClick={() => choose(s.symbol)}
                      className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left
                                 text-xs hover:bg-[color:var(--raise-3)]">
                <span className="font-semibold text-foreground">{s.symbol}</span>
                <span className="truncate text-muted-foreground">{s.name}</span>
              </button>
            </li>
          ))}
          {!matches.length && (
            <li className="px-3 py-2 text-xs text-muted-foreground/75">
              {symbolsQ.isLoading ? "Loading instruments…" : "No instrument matches that."}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

/**
 * The workspace badge: the account's initials, where the reference puts the
 * avatar.
 *
 * It used to open a menu holding "Account settings" and "Sign out". Both went
 * with sign-in on 2026-10-16 -- there is no account to manage and no session
 * to end -- so this is a badge now, not a button. It stays because the
 * header's design has it, and it still says whose workspace this is.
 */
export function WorkspaceBadge({ user }: { user: Me }) {
  return (
    <span
      role="img"
      aria-label={`Workspace: ${user.full_name || user.username}`}
      title={user.full_name || user.username}
      className="grid h-8 w-8 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),#0f766e)]
                 text-[11px] font-bold text-white ring-1 ring-[color:var(--hairline-firm)] select-none"
    >
      {initials(user)}
    </span>
  )
}
