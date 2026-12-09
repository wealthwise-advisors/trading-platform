// Multi-timeframe Volume Profile composite (sir's email "COMPOSITE / GLOBAL", 2026-12-08).
//
// Every timeframe's POC / VAH / VAL (profiled over one session) is grouped into
// three tiers, averaged into tier and Global composites, and compared:
//   - Macro vs Meso POC convergence against an ATR threshold -> Institutional Anchor Zone
//   - Metric A: spread of the three tier POCs, and how tightly every POC sits around Global
//   - Metric B: the price zone shared by the Macro, Meso and Global value areas
//   - Skew: Micro POC against Macro POC, in 15m ATRs
//   - the market regime those conditions add up to
// Pure: profiles in, numbers out. compositeSessions.ts feeds it per session for the chart;
// composite.test.ts holds the formulas.

/** Sir 2026-12-08 (email + WhatsApp): 3m added to Micro, 25m to Meso. */
export const TIERS = {
  macro: ["1h", "45m", "30m"],
  meso: ["25m", "20m", "15m", "10m"],
  micro: ["5m", "3m", "1m"],
} as const

export type TierName = keyof typeof TIERS

export interface TfLevels {
  poc: number | null | undefined
  vah: number | null | undefined
  val: number | null | undefined
  /** Volume in the POC bucket, V(POC) in Option B. */
  pocVolume?: number | null
}

export interface TierComposite {
  tfs: string[]
  /** Option A, equal-weighted. */
  poc: number
  vah: number
  val: number
  /** Option B, POC weighted by the volume at each POC; null when no volume. */
  pocVolume: number | null
  /** The POC this tier contributes downstream, per `tierWeighting`. */
  used: number
  /** Population standard deviation of the tier's POCs. */
  sigma: number
}

export type Regime = "anchor" | "bullish" | "bearish" | "choppy" | "transition" | "incomplete"

export interface CompositeOptions {
  /** epsilon = c x ATR(14) of 15m; sir's range 0.15-0.25. */
  c?: number
  tierWeighting?: "equal" | "volume"
  globalWeighting?: "equal" | "tier"
}

export interface CompositeResult {
  tiers: Record<TierName, TierComposite | null>
  global: { poc: number; vah: number; val: number; tfs: string[] } | null
  atr15: number | null
  epsilon: number | null
  anchor: { deltaPoc: number; converged: boolean | null; core: number; low: number; high: number; tight: boolean | null } | null
  spread: { deltaPocTiers: number; mad: number; aligned: boolean | null } | null
  overlap: { vah: number; val: number; valid: boolean; ratio: number | null } | null
  skew: number | null
  regime: Regime
}

/** The chart's Composite lines: clearly different hues (sir tells colours apart by hue, not shade). */
export const COMPOSITE_COLORS = { poc: "#facc15", anchor: "#3b82f6", overlap: "#c084fc",
                                  macro: "#fb923c", meso: "#22d3ee", micro: "#84cc16" }

/** What each line is, for the key in the Composite settings. */
export const COMPOSITE_KEY: { color: string; name: string; look: "dash" | "line" | "band" | "dot"; tfs: string }[] = [
  { color: COMPOSITE_COLORS.poc, name: "Global POC", look: "dash", tfs: "all 10" },
  { color: COMPOSITE_COLORS.macro, name: "Macro POC", look: "line", tfs: "1h · 45m · 30m" },
  { color: COMPOSITE_COLORS.meso, name: "Meso POC", look: "line", tfs: "25m · 20m · 15m · 10m" },
  { color: COMPOSITE_COLORS.micro, name: "Micro POC", look: "line", tfs: "5m · 3m · 1m" },
  { color: COMPOSITE_COLORS.anchor, name: "Anchor zone", look: "band", tfs: "Macro ≈ Meso" },
  { color: COMPOSITE_COLORS.overlap, name: "Value overlap", look: "dot", tfs: "Macro ∩ Meso ∩ Global VA" },
]

export const DEFAULT_C = 0.2
/** Sir's optional tier-balanced Global: keeps 1m/5m noise from steering it. */
export const TIER_BALANCE: Record<TierName, number> = { macro: 0.5, meso: 0.35, micro: 0.15 }
export const OVERLAP_HIGH = 0.65
export const OVERLAP_LOW = 0.3

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const ok = (l: TfLevels | undefined): l is { poc: number; vah: number; val: number; pocVolume?: number | null } =>
  !!l && l.poc != null && l.vah != null && l.val != null

function tier(levels: Record<string, TfLevels>, name: TierName, weighting: "equal" | "volume"): TierComposite | null {
  const tfs = TIERS[name].filter((tf) => ok(levels[tf]))
  if (!tfs.length) return null
  const ls = tfs.map((tf) => levels[tf] as { poc: number; vah: number; val: number; pocVolume?: number | null })
  const poc = mean(ls.map((l) => l.poc))
  const vol = ls.reduce((a, l) => a + (l.pocVolume ?? 0), 0)
  const pocVolume = vol > 0 ? ls.reduce((a, l) => a + l.poc * (l.pocVolume ?? 0), 0) / vol : null
  return {
    tfs, poc, pocVolume,
    vah: mean(ls.map((l) => l.vah)),
    val: mean(ls.map((l) => l.val)),
    used: weighting === "volume" && pocVolume != null ? pocVolume : poc,
    sigma: Math.sqrt(mean(ls.map((l) => (l.poc - poc) ** 2))),
  }
}

export function computeComposite(
  levels: Record<string, TfLevels>,
  atr15: number | null | undefined,
  { c = DEFAULT_C, tierWeighting = "equal", globalWeighting = "equal" }: CompositeOptions = {},
): CompositeResult {
  const tiers = {
    macro: tier(levels, "macro", tierWeighting),
    meso: tier(levels, "meso", tierWeighting),
    micro: tier(levels, "micro", tierWeighting),
  }
  const all = (Object.keys(TIERS) as TierName[]).flatMap((t) => [...TIERS[t]]).filter((tf) => ok(levels[tf]))
  const atr = atr15 != null && atr15 > 0 ? atr15 : null
  const epsilon = atr != null ? c * atr : null

  let global: CompositeResult["global"] = null
  if (globalWeighting === "tier") {
    const parts = (Object.keys(TIERS) as TierName[]).filter((t) => tiers[t])
    if (parts.length === 3) {
      const w = (f: (t: TierComposite) => number) => parts.reduce((a, t) => a + TIER_BALANCE[t] * f(tiers[t]!), 0)
      global = { poc: w((t) => t.used), vah: w((t) => t.vah), val: w((t) => t.val), tfs: all }
    }
  } else if (all.length) {
    const ls = all.map((tf) => levels[tf] as { poc: number; vah: number; val: number })
    global = { poc: mean(ls.map((l) => l.poc)), vah: mean(ls.map((l) => l.vah)), val: mean(ls.map((l) => l.val)), tfs: all }
  }

  const { macro, meso, micro } = tiers
  const within = (x: number, eps: number | null) => (eps == null ? null : x <= eps)

  const anchor = macro && meso ? (() => {
    const deltaPoc = Math.abs(macro.used - meso.used)
    const converged = within(deltaPoc, epsilon)
    return {
      deltaPoc, converged,
      core: (macro.used + meso.used) / 2,
      low: Math.min(macro.used, meso.used),
      high: Math.max(macro.used, meso.used),
      tight: epsilon == null ? null : macro.sigma <= epsilon && meso.sigma <= epsilon,
    }
  })() : null

  const spread = macro && meso && micro && global ? (() => {
    const pocs = [macro.used, meso.used, micro.used]
    const deltaPocTiers = Math.max(...pocs) - Math.min(...pocs)
    const mad = mean(all.map((tf) => Math.abs((levels[tf].poc as number) - global!.poc)))
    return {
      deltaPocTiers, mad,
      aligned: epsilon == null ? null : deltaPocTiers <= epsilon && mad <= 0.5 * epsilon,
    }
  })() : null

  const overlap = macro && meso && global ? (() => {
    const vah = Math.min(macro.vah, meso.vah, global.vah)
    const val = Math.max(macro.val, meso.val, global.val)
    const width = global.vah - global.val
    return { vah, val, valid: vah > val, ratio: width > 0 ? Math.max(0, vah - val) / width : null }
  })() : null

  const skew = micro && macro && atr != null ? (micro.used - macro.used) / atr : null

  let regime: Regime = "incomplete"
  if (spread && overlap && overlap.ratio != null && epsilon != null && micro && meso && macro && global) {
    if (spread.deltaPocTiers <= epsilon && overlap.ratio >= OVERLAP_HIGH) regime = "anchor"
    else if (micro.used > meso.used && meso.used > macro.used && micro.val > global.poc) regime = "bullish"
    else if (micro.used < meso.used && meso.used < macro.used && micro.vah < global.poc) regime = "bearish"
    else if (spread.deltaPocTiers > epsilon && overlap.ratio < OVERLAP_LOW) regime = "choppy"
    else regime = "transition"
  }

  return { tiers, global, atr15: atr, epsilon, anchor, spread, overlap, skew, regime }
}

/** Each regime's name, colour (clearly different hues for sir) and what it means. */
export const REGIMES: Record<Regime, { name: string; color: string; meaning: string }> = {
  anchor: { name: "Institutional Anchor (Balance)", color: "#3b82f6", meaning: "All timeframes agree on fair value; expect mean reversion around the Global POC." },
  bullish: { name: "Bullish Value Migration", color: "#22c55e", meaning: "Short-term buyers accept prices above long-term fair value; trend continuation up." },
  bearish: { name: "Bearish Value Migration", color: "#ef4444", meaning: "Short-term sellers accept prices below long-term fair value; trend continuation down." },
  choppy: { name: "Divergent / Choppy", color: "#f59e0b", meaning: "Timeframes are disconnected; avoid breakout trades until Global dispersion contracts." },
  transition: { name: "Transition", color: "#94a3b8", meaning: "None of the four conditions holds." },
  incomplete: { name: "Not enough data", color: "#64748b", meaning: "Needs at least one timeframe in every tier and the 15m ATR(14)." },
}
