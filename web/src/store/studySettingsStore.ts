// Every study's own settings, edited in the Studies panel (user, 2026-11-27: "all the
// settings ... MFI settings ... CVD, CVD Divergence"). Defaults are what the chart drew
// before, sir's and thinkorswim's values; remembered per browser.
import type { VpRange } from "@/lib/vpExtras"
import type { CompositeOptions } from "@/lib/composite"
import { create } from "zustand"

/** A line's look: width in px and its dash. */
export type Dash = "solid" | "dash" | "dot"
/** An EMA line's own settings (user, 2026-12-18: TradingView's Inputs and Style tabs). precision -1 is
 *  the chart's own (2 places); priceLabel: its last value on the price scale; statusValue: in the legend. */
export type Source = "close" | "open" | "high" | "low" | "hl2" | "hlc3" | "ohlc4"
export interface LineSet { length: number; source: Source; offset: number; color: string; opacity: number; width: number; dash: Dash
                           precision: number; priceLabel: boolean; statusValue: boolean }
const line = (length: number, color: string): LineSet =>
  ({ length, source: "close", offset: 0, color, opacity: 85, width: 1, dash: "solid", precision: -1, priceLabel: false, statusValue: true })

/** source, maType / maLength / bbMult (TradingView's Smoothing), divergence and precision: RSI only (2026-12-20). */
export interface OscSet { length: number; overbought: number; oversold: number; color: string; width: number; dash: Dash
                          source: Source; maType: "none" | "sma" | "sma_bb" | "ema" | "smma" | "wma" | "vwma"; maLength: number; bbMult: number
                          maColor: string; bbColor: string; divergence: boolean; precision: number }
// TradingView's own colours for the MA and bands; off by default, so the chart is as it was.
const OSC_EXTRAS = { source: "close", maType: "none", maLength: 14, bbMult: 2, maColor: "#ffeb3b", bbColor: "#4caf50", divergence: false, precision: -1 } as const

/** The Composite (user, 2026-12-21: every group's formula, timeframes and look in its own tab). `Tfs` is a
 *  comma-separated list, `Share` a group's part of Global in percent, `Avg` how its POC is averaged. */
type GroupSet<K extends string> = Record<`${K}On`, boolean> & Record<`${K}Tfs` | `${K}Color`, string> & Record<`${K}Avg`, "equal" | "volume">
export type CompositeSet = { c: number; global: "tier" | "equal"; globalOn: boolean; globalColor: string
                             opacity: number } & GroupSet<"macro"> & GroupSet<"meso"> & GroupSet<"micro">

export interface StudySettings {
  ema9: LineSet
  ema20: LineSet
  ema50: LineSet
  rsi2: OscSet
  rsi13: OscSet
  mfi: OscSet
  stochrsi: { rsiLength: number; kPeriod: number; dPeriod: number; slowing: number
              overbought: number; oversold: number; kColor: string; dColor: string; width: number; dash: Dash }
  /** RSI drawn over its lines past overbought / oversold. */
  zones: { above: string; below: string }
  /** weakUp / weakDown (2026-12-02) replace up / down: bars under the filter are grey, not a
   *  signal colour (sir asked why small green bars showed under 60%). numbers: the value on
   *  each bar past the filter. */
  /** EMA Cluster (2026-12-03): tight when (max - min of EMA 9/20/50) / EMA 50 <= that timeframe's
   *  delta; on /ES 1m - 1h the zone table decides, by ATR(14) or points. */
  ema: { by: "atr" | "points"; d3m: number; d2h: number; d4h: number; d1d: number; d1w: number; delta: number; shade: string }
  delta: { filter: number; weakUp: string; weakDown: string; bigUp: string; bigDown: string; numbers: boolean; extras: boolean }
  /** marks: Peak / Low and "Buyers took over" / "Sellers took over" on the CVD row. */
  cvd: { up: string; down: string; confluence: string; line: string; marks: boolean; extras: boolean; boxes: boolean }
  div: { minStrength: number; strongAbove: number; swings: "10" | "3" | "1"
         regular: boolean; hidden: boolean; bull: string; bear: string }
  /** Economic events on the chart: high always, medium if this is on. */
  events: { medium: boolean }
  /** Sir's Composite (answers 2026-12-08): epsilon = c x ATR(14) 15m, c 0.15 / 0.20 / 0.25; Global
   *  tier-balanced 50 / 35 / 15 for the session, or the simple average of all 10 timeframes. */
  composite: CompositeSet
  /** VWAP's TradingView inputs and outputs (2026-12-20); the bands and line colours keep their own stores.
   *  bandMode "sd": bands at multiples of the standard deviation, "pct": at multiples of 1% of VWAP.
   *  fill: shade between each band pair at fillOpacity %. */
  vwap: { hideDaily: boolean; offset: number; bandMode: "sd" | "pct"; fill: boolean; fillColor: string; fillOpacity: number
          precision: number; priceLabel: boolean; statusValue: boolean }
  /** Volume Profile's TradingView options (2026-12-20), chart only: the exported report keeps the
   *  thinkorswim settings it has always drawn. placement "auto": as before. */
  vp: VpRange & { dayStart: "midnight" | "globex"; volume: "total" | "updown" | "delta"; totalColor: string; upColor: string; downColor: string
        vaUpColor: string; vaDownColor: string; placement: "auto" | "left" | "right"; widthPct: number; values: boolean
        extendPoc: boolean; extendVah: boolean; extendVal: boolean
        /** Developing POC / VA: the levels as they stood at each candle; box: an outline round each session profile. */
        devPoc: boolean; devPocColor: string; devVa: boolean; devVaColor: string; box: boolean; boxColor: string }
  /** Volume Footprint (2026-12-20), TradingView's inputs: row size auto (0.2 x ATR 14) or ticks per row;
   *  cells as sellers x buyers, delta or total; POC per candle; 300% diagonal imbalances, stacked levels. */
  fp: { rowMode: "auto" | "manual"; rowTicks: number; type: "bidask" | "delta" | "total"; numbers: boolean; poc: boolean
        imbalancePct: number; stacked: boolean; stackedLevels: number; minVolume: number; ignoreZeros: boolean; unfinished: boolean
        buyColor: string; sellColor: string; pocColor: string; opacity: number }
  /** Smart Money Concepts (2026-12-22): 10 Leg = swing, 3 Leg = internal; 0 order blocks = none. */
  smc: { swing: boolean; internal: boolean; swingBlocks: number; internalBlocks: number; equal: boolean; gaps: boolean; gapAuto: boolean; gapExtend: number
         zones: boolean; upColor: string; downColor: string; opacity: number
         /** 2026-12-26: liquidity, inverse gaps, CISD, points of interest, Asia / London / New York, Power of 3. */
         liquidity: boolean; inverse: boolean; cisd: boolean; poi: boolean; sessions: boolean; amd: boolean }
}

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  // The colours the chart has always drawn them in.
  ema9: line(9, "#ffab40"), ema20: line(20, "#a3e635"), ema50: line(50, "#c4b5fd"),
  rsi2: { length: 2, overbought: 94, oversold: 5, color: "#ffffff", width: 1.8, dash: "solid", ...OSC_EXTRAS },
  rsi13: { length: 13, overbought: 55, oversold: 45, color: "#ffffff", width: 1.8, dash: "solid", ...OSC_EXTRAS },
  mfi: { length: 9, overbought: 80, oversold: 20, color: "#e0a800", width: 1.6, dash: "solid", ...OSC_EXTRAS },
  stochrsi: { rsiLength: 14, kPeriod: 14, dPeriod: 3, slowing: 1, overbought: 80, oversold: 20,
              kColor: "#ff6b6b", dColor: "#e040fb", width: 1.5, dash: "solid" },
  zones: { above: "#ff5252", below: "#00c853" },
  ema: { by: "atr", d3m: 0.0005, d2h: 0.0005, d4h: 0.0005, d1d: 0.0005, d1w: 0.0005, delta: 0.0005, shade: "#22c55e" },
  delta: { filter: 60, weakUp: "#64748b", weakDown: "#64748b", bigUp: "#2979ff", bigDown: "#ff9100", numbers: true, extras: true },
  cvd: { up: "#22d3ee", down: "#f472b6", confluence: "#ffd54f", line: "#22d3ee", marks: true, extras: true, boxes: true },
  div: { minStrength: 1.5, strongAbove: 3, swings: "10", regular: true, hidden: true,
         bull: "#22c55e", bear: "#ef4444" },
  events: { medium: true },
  composite: { c: 0.2, global: "tier", macroOn: true, macroTfs: "1h,45m,30m", macroAvg: "equal", macroColor: "#fb923c",
               mesoOn: true, mesoTfs: "25m,20m,15m,10m", mesoAvg: "equal", mesoColor: "#22d3ee",
               microOn: true, microTfs: "5m,3m,1m", microAvg: "equal", microColor: "#84cc16",
               globalOn: true, globalColor: "#facc15", opacity: 85 },
  // As the chart drew VWAP before: shown on every timeframe, no shading, values in the legend.
  vwap: { hideDaily: false, offset: 0, bandMode: "sd", fill: false, fillColor: "#2962ff", fillOpacity: 8,
          precision: -1, priceLabel: false, statusValue: true },
  // Total volume in the chart's sky blue as before; Up / Down in TradingView's blue and yellow.
  vp: { range: "all", from: "", to: "", anchor: "session", dayStart: "midnight", volume: "total", totalColor: "#38bdf8", upColor: "#3179f5", downColor: "#fbc02d",
        vaUpColor: "#3179f5", vaDownColor: "#fbc02d", placement: "auto", widthPct: 90, values: false,
        extendPoc: false, extendVah: false, extendVal: false,
        devPoc: false, devPocColor: "#ff9800", devVa: false, devVaColor: "#00bcd4", box: false, boxColor: "#787b86" },
  // TradingView's defaults; buyers / sellers in the Delta study's blue and orange (sir tells hues apart, not shades).
  fp: { rowMode: "auto", rowTicks: 4, type: "bidask", numbers: true, poc: true, imbalancePct: 300, stacked: false, stackedLevels: 3,
        minVolume: 0, ignoreZeros: false, unfinished: false, buyColor: "#2979ff", sellColor: "#ff9100", pocColor: "#ffffff", opacity: 55 },
  smc: { swing: true, internal: true, swingBlocks: 2, internalBlocks: 3, equal: true, gaps: true, gapAuto: true, gapExtend: 20,
         zones: true, upColor: "#22d3ee", downColor: "#ff5cad", opacity: 18,
         liquidity: true, inverse: true, cisd: true, poi: true, sessions: true, amd: true },
}

export const STUDY_SETTINGS_KEY = "autotrader.studies.settings"
type Section = keyof StudySettings

/** Stored settings over the defaults, section by section, so a new field gets its default. */
export function mergeSettings(saved: unknown): StudySettings {
  const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>
  return Object.fromEntries((Object.keys(DEFAULT_STUDY_SETTINGS) as Section[]).map((k) => {
    const def = DEFAULT_STUDY_SETTINGS[k] as Record<string, unknown>
    const got = (s[k] && typeof s[k] === "object" ? s[k] : {}) as Record<string, unknown>
    // Only a value of the default's own type is taken: an imported file is not trusted.
    const ok = (f: string) => typeof got[f] === typeof def[f] && (typeof got[f] !== "number" || Number.isFinite(got[f]))
    return [k, Object.fromEntries(Object.keys(def).map((f) => [f, ok(f) ? got[f] : def[f]]))]
  })) as unknown as StudySettings
}

function read(): StudySettings {
  try { return mergeSettings(JSON.parse(localStorage.getItem(STUDY_SETTINGS_KEY) ?? "{}")) }
  catch { return mergeSettings({}) }
}

interface StudySettingsState {
  s: StudySettings
  update: <K extends Section>(k: K, patch: Partial<StudySettings[K]>) => void
  reset: (k: Section) => void
  /** Every study back to its default. */
  resetAll: () => void
  /** Replace everything with saved settings (an imported file); unknown keys are ignored. */
  importAll: (saved: unknown) => void
}

export const useStudySettings = create<StudySettingsState>((set, get) => {
  const save = (s: StudySettings) => {
    try { localStorage.setItem(STUDY_SETTINGS_KEY, JSON.stringify(s)) } catch { /* still applies this session */ }
    set({ s })
  }
  return {
    s: read(),
    update: (k, patch) => save({ ...get().s, [k]: { ...get().s[k], ...patch } }),
    reset: (k) => save({ ...get().s, [k]: { ...DEFAULT_STUDY_SETTINGS[k] } }),
    resetAll: () => save(mergeSettings({})),
    importAll: (saved) => save(mergeSettings(saved)),
  }
})

/** The timeframes a Composite group can hold, biggest first. */
export const COMPOSITE_TFS = ["1h", "45m", "30m", "25m", "20m", "15m", "10m", "5m", "3m", "1m"]
/** The saved Composite as the calculation takes it. */
export function compositeOptions(v: CompositeSet): Required<Pick<CompositeOptions, "c" | "globalWeighting" | "groups" | "averages">> {
  const list = (tfs: string) => COMPOSITE_TFS.filter((tf) => tfs.split(",").includes(tf))
  return { c: v.c, globalWeighting: v.global,
           groups: { macro: list(v.macroTfs), meso: list(v.mesoTfs), micro: list(v.microTfs) },
           averages: { macro: v.macroAvg, meso: v.mesoAvg, micro: v.microAvg } }
}
