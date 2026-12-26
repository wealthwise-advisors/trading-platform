/** The Indicators library (user, 20 Dec 2026, picture 1 approved): every chart study in one searchable
 *  list, grouped the way TradingView groups its built-ins. Only studies the chart really has are listed;
 *  the Composite too (back on it 2026-12-21, the user looked for it here); no Personal or
 *  Strategies group (user). The studies themselves, and their switches, still come from the chart. */
import type { StudyGroup, StudyItem } from "@/components/charts/StudiesPanel"

export const CATEGORIES = ["Trend", "Momentum", "Volatility", "Volume", "Order Flow", "Structure & Swings", "Levels & Sessions", "Trades"] as const
export type Category = (typeof CATEGORIES)[number]

interface Entry { category: Category; sub?: string; description: string; sir?: boolean }

export const LIBRARY: Record<string, Entry> = {
  ema9: { category: "Trend", sub: "Moving averages", description: "9-period EMA on price" },
  ema20: { category: "Trend", sub: "Moving averages", description: "20-period EMA on price" },
  ema50: { category: "Trend", sub: "Moving averages", description: "50-period EMA on price" },
  ribbon: { category: "Trend", sub: "Moving averages", description: "EMA 9 / 20 / 50 as one band, green or red" },
  emacluster: { category: "Trend", sub: "Moving averages", description: "EMA 9 / 20 / 50 squeezing together", sir: true },
  trend: { category: "Trend", sub: "Multi-timeframe", description: "EMA, RSI 13, VWAP and swing on 1m to 1h" },
  rsi2: { category: "Momentum", description: "RSI with length 2, 94 / 5 levels", sir: true },
  rsi13: { category: "Momentum", description: "RSI with length 13, 55 / 45 levels", sir: true },
  stochrsi: { category: "Momentum", description: "Stochastic of RSI, K and D lines" },
  mfi: { category: "Momentum", description: "Money Flow Index, length 9" },
  vwap: { category: "Volatility", description: "Session VWAP with standard-deviation bands" },
  vol: { category: "Volume", sub: "Volume", description: "Volume bars with the 20-candle average" },
  composite: { category: "Volume", sub: "Profiles", description: "Macro, Meso, Micro and Global POC of ten timeframes", sir: true },
  vp: { category: "Volume", sub: "Profiles", description: "POC, VA High and VA Low of the chart, each day, the visible or a fixed range" },
  delta: { category: "Order Flow", sub: "Delta & CVD", description: "Buyers minus sellers on each candle", sir: true },
  cvd: { category: "Order Flow", sub: "Delta & CVD", description: "Running total of Delta, by session", sir: true },
  div: { category: "Order Flow", sub: "Delta & CVD", description: "CVD divergence, regular and hidden, 10 / 3 / 1 Leg", sir: true },
  cluster: { category: "Order Flow", sub: "Cluster", description: "Divergence on 1h or 30m, 15m, 5m and 1m together", sir: true },
  checklist: { category: "Order Flow", sub: "Cluster", description: "The cluster's nine entry parameters as a table", sir: true },
  footprint: { category: "Order Flow", sub: "Footprint", description: "Buyers and sellers at each price inside every candle, imbalances" },
  count: { category: "Structure & Swings", description: "10 / 3 / 1 Leg numbers and the zigzag", sir: true },
  tags: { category: "Structure & Swings", description: "HH / HL / LH / LL beside each point", sir: true },
  labels: { category: "Structure & Swings", description: "Each swing's title and who dominated it", sir: true },
  levels: { category: "Structure & Swings", description: "Volume Breakeven and 50% Equilibrium per swing", sir: true },
  smc: { category: "Structure & Swings", description: "BOS and CHoCH, CISD, order blocks, fair value gaps and inverse gaps, liquidity, points of interest, Asia / London / New York, Power of 3" },
  keylevels: { category: "Levels & Sessions", description: "Previous day high / low, week open, overnight high / low" },
  events: { category: "Levels & Sessions", description: "FOMC, CPI, jobs and other releases on the chart" },
  boxes: { category: "Trades", description: "Each trade from entry to exit, won or lost" },
}

export interface LibraryRow { item: StudyItem; group: string; entry: Entry }

function flatten(items: StudyItem[]): StudyItem[] {
  return items.flatMap((i) => (i.children?.length ? flatten(i.children) : [i]))
}

/** The rows shown for a category ("All" for every one), a sub-tab and a search text. */
export function libraryRows(groups: StudyGroup[], category: Category | "All", sub: string, search: string): LibraryRow[] {
  const q = search.trim().toLowerCase()
  const rows: LibraryRow[] = []
  for (const g of groups) for (const item of flatten(g.items)) {
    const entry = LIBRARY[item.key]
    if (!entry) continue                                   // chart settings
    if (category !== "All" && entry.category !== category) continue
    if (sub !== "All" && entry.sub !== sub) continue
    if (q && !item.label.toLowerCase().includes(q) && !entry.description.toLowerCase().includes(q)) continue
    rows.push({ item, group: g.title, entry })
  }
  // The left menu's order, then the catalogue's, not the chart's group order.
  const keys = Object.keys(LIBRARY)
  const rank = (r: LibraryRow) => CATEGORIES.indexOf(r.entry.category) * 1000 + keys.indexOf(r.item.key)
  return rows.sort((a, b) => rank(a) - rank(b))
}

/** "All" and the category's own sub-tabs, in catalogue order. */
export function subTabs(category: Category | "All"): string[] {
  if (category === "All") return ["All"]
  return ["All", ...new Set(Object.values(LIBRARY).filter((e) => e.category === category && e.sub).map((e) => e.sub!))]
}
