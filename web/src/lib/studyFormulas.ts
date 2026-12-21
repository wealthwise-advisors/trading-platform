/** Every study's values with their standard formulas (user, 2026-12-21: "a separate ⓘ for each"). The
 *  settings windows list them, one ⓘ a value; a changed length or level changes the text at once.
 *  Each line says what the code computes -- change the calculation and its line here together. */
import { esZoneRow } from "./emaCluster"

export type FormulaLine = [name: string, formula: string]
// The window's draft values; a study shown without settings of its own passes none.
type Draft = Record<string, any>   // eslint-disable-line @typescript-eslint/no-explicit-any

const SOURCE: Record<string, string> = { close: "Close", open: "Open", high: "High", low: "Low", hl2: "(H + L) ÷ 2", hlc3: "(H + L + C) ÷ 3", ohlc4: "(O + H + L + C) ÷ 4" }
const TP = "(High + Low + Close) ÷ 3"
const BUYERS = "Volume × (Close − Low) ÷ (High − Low)"
const ATR: FormulaLine = ["ATR(14)", "Wilder average of the True Range over 14 candles. True Range = highest of High − Low, |High − previous Close|, |Low − previous Close|"]

const ema = (d: Draft): FormulaLine[] => [
  [`EMA ${d.length}`, `α × ${SOURCE[d.source] ?? "Close"} + (1 − α) × previous EMA`],
  ["α", `2 ÷ (${d.length} + 1)`],
]

const MA: Record<string, (n: number) => string> = {
  sma: (n) => `sum of the last ${n} RSI values ÷ ${n}`,
  ema: (n) => `α × RSI + (1 − α) × previous value, α = 2 ÷ (${n} + 1)`,
  smma: (n) => `(previous value × ${n - 1} + RSI) ÷ ${n}`,
  wma: (n) => `sum of RSI × weight ÷ sum of weights over ${n} candles, the newest weighs ${n}, the oldest 1`,
  vwma: (n) => `sum of RSI × Volume ÷ sum of Volume, over ${n} candles`,
}
const rsi = (d: Draft): FormulaLine[] => [
  ["RSI", "100 − 100 ÷ (1 + RS)"],
  ["RS", "Average gain ÷ Average loss"],
  ["Average gain", `(previous average × ${d.length - 1} + gain) ÷ ${d.length}, gain = rise of the ${SOURCE[d.source] ?? "Close"} from the previous candle, 0 when it fell`],
  ["Average loss", `(previous average × ${d.length - 1} + loss) ÷ ${d.length}, loss = fall of the ${SOURCE[d.source] ?? "Close"} from the previous candle, 0 when it rose`],
  ...(d.maType === "none" ? [] : [["RSI-based MA", (MA[d.maType] ?? MA.sma)(d.maLength)] as FormulaLine]),
  ...(d.maType === "sma_bb" ? [["Bollinger Bands", `RSI-based MA ± ${d.bbMult} × standard deviation of RSI over ${d.maLength} candles`] as FormulaLine] : []),
]

const ZONE_TFS = [1, 5, 10, 15, 20, 30, 45, 60]
const zones = (d: Draft): FormulaLine[] => {
  const atr = d.by === "atr", at = atr ? 5 : 1
  const gap = atr ? "|EMA 9 − EMA 20| ÷ ATR(14)" : "|EMA 9 − EMA 20| in points"
  const list = (f: (r: readonly (number | null)[]) => string) =>
    ZONE_TFS.map((m) => `${m === 60 ? "1h" : `${m}m`} ${f(esZoneRow(m)!)}`).join("\n")
  return [
    ["Compression", `${gap} below:\n${list((r) => `${r[at]}`)}`],
    ["Healthy trend", `${gap} between:\n${list((r) => `${r[at + 1]}–${r[at + 2]}`)}`],
    ["Overextended", `${gap} above:\n${list((r) => `${r[at + 3]}`)}`],
    ["Neutral", "between two of the zones above"],
    ["EMA spread", "(highest of EMA 9, 20, 50 − lowest) ÷ EMA 50"],
    ["Tight cluster", "EMA spread ≤ the threshold of the timeframe, where there are no zones"],
    ...(atr ? [ATR] : []),
  ]
}

const FORMULAS: Record<string, (d: Draft) => FormulaLine[]> = {
  ema9: ema, ema20: ema, ema50: ema, rsi2: rsi, rsi13: rsi, emacluster: zones,
  vwap: (d) => {
    const k = [...d.levels].sort((a: number, b: number) => a - b).join(", ") || "none"
    const pct = d.set.bandMode === "pct"
    return [
      ["VWAP", "sum of (Typical price × Volume) ÷ sum of Volume, since the session opened"],
      ["Typical price", TP],
      ["Upper band", pct ? `VWAP + k% of VWAP, k = ${k}` : `VWAP + k × σ, k = ${k}`],
      ["Lower band", pct ? `VWAP − k% of VWAP, k = ${k}` : `VWAP − k × σ, k = ${k}`],
      ...(pct ? [] : [["σ", "√( sum of Volume × (Typical price − VWAP)² ÷ sum of Volume )"] as FormulaLine]),
    ]
  },
  vp: (d) => [
    ["Row volume", "each candle's Volume ÷ the rows its High to Low touches, added up"],
    ["POC", "price row with the most volume"],
    ["VAH", `top of the rows around the POC that hold ${d.valueArea}% of the volume, the bigger neighbour added first`],
    ["VAL", `bottom of the rows around the POC that hold ${d.valueArea}% of the volume, the bigger neighbour added first`],
  ],
  stochrsi: (d) => [
    ["RSI", `100 − 100 ÷ (1 + Average gain ÷ Average loss), length ${d.rsiLength}`],
    ["FullK", `100 × (RSI − lowest RSI) ÷ (highest RSI − lowest RSI), over ${d.kPeriod} candles${d.slowing > 1 ? `, averaged over ${d.slowing}` : ""}`],
    ["FullD", `sum of the last ${d.dPeriod} FullK values ÷ ${d.dPeriod}`],
  ],
  mfi: (d) => [
    ["MFI", `100 × Positive flow ÷ All flow, over ${d.length} candles`],
    ["Positive flow", "sum of Money flow of the candles whose Typical price rose"],
    ["All flow", "sum of Money flow of every candle"],
    ["Money flow", "Typical price × Volume"],
    ["Typical price", TP],
  ],
  vol: (d) => [
    ["VolumeAvg", `sum of the last ${d.length} Volumes ÷ ${d.length}`],
    ["Buyers", BUYERS],
    ["Sellers", "Volume − Buyers"],
  ],
  delta: (d) => [
    ["Delta", "Buyers − Sellers, added up from the 1-minute candles"],
    ["Buyers", BUYERS],
    ["Sellers", "Volume − Buyers"],
    ["Delta %", "Delta ÷ Volume × 100"],
    ["Strong bar", `Delta % past +${d.filter}% or −${d.filter}%`],
    ["Average line", "sum of the last 20 Deltas ÷ 20"],
  ],
  cvd: () => [
    ["CVD", "previous CVD + Delta, starting from 0 at 6 PM, 12 AM and 8 AM ET"],
    ["Delta", "Buyers − Sellers"],
  ],
  div: (d) => [
    ["Regular Bullish", "price makes a lower low, CVD makes a higher low"],
    ["Regular Bearish", "price makes a higher high, CVD makes a lower high"],
    ["Hidden Bullish", "price makes a higher low, CVD makes a lower low"],
    ["Hidden Bearish", "price makes a lower high, CVD makes a higher high"],
    ["Strength", "|CVD at the second point − CVD at the first| ÷ VolumeAvg(20) at the second point"],
    ["Shown", `Strength ≥ ${d.minStrength}`],
    ["Strong", `Strength > ${d.strongAbove}`],
  ],
  footprint: (d) => [
    ["Buyers", `${BUYERS} of each 1-minute candle, spread evenly over its rows`],
    ["Sellers", "Volume − Buyers of each 1-minute candle, spread evenly over its rows"],
    ["Delta", "Buyers − Sellers"],
    ["Total", "Buyers + Sellers"],
    ["POC", "price row of the candle with the highest Total"],
    ["Row size", d.rowMode === "auto" ? "0.2 × average True Range of the last 14 candles, in whole ticks; doubled, tripled … when zoomed out, so the numbers fit" : `${d.rowTicks} × tick size`],
    ["Buy imbalance", `Buyers at a row ≥ ${d.imbalancePct}% of Sellers one row below`],
    ["Sell imbalance", `Sellers at a row ≥ ${d.imbalancePct}% of Buyers one row above`],
    ["Stacked", `${d.stackedLevels} or more imbalances of one side in a row`],
  ],
  count: (d) => [
    ["High point", "highest wick of the move, once a red candle closes below the close of the last green candle"],
    ["Low point", "lowest wick of the move, once a green candle closes above the close of the last red candle"],
    ["10 Leg", `points at least ${d.zigzagDev10}% apart (1.5 times that on the 1-minute chart)`],
    ["3 Leg", `points at least ${d.zigzagDev3}% apart, inside each 10 Leg move`],
    ["1 Leg", `points at least ${d.zigzagDev1}% apart, between the 10 Leg and 3 Leg points`],
  ],
  tags: () => [
    ["HH", "high above the previous high"], ["LH", "high below the previous high"],
    ["HL", "low above the previous low"], ["LL", "low below the previous low"],
    ["EH", "high equal to the previous high"], ["EL", "low equal to the previous low"],
  ],
  labels: () => [
    ["Dominant: Buyers %", "sum of Buyers ÷ sum of Volume × 100, over the swing"],
    ["Dominant: Sellers %", "100 − Buyers %"],
    ["Buyers", BUYERS],
  ],
  levels: () => [
    ["Volume Breakeven", `sum of (Typical price × Volume) ÷ sum of Volume, over the swing`],
    ["Typical price", TP],
    ["50% Equilibrium", "(highest High of the swing + lowest Low of the swing) ÷ 2"],
    ["Buyer Control", "sum of Buyers over the swing; its % = that ÷ sum of Volume × 100"],
    ["Buyers", BUYERS],
  ],
  ribbon: () => [
    ["Green", "EMA 20 > EMA 50"], ["Red", "EMA 20 < EMA 50"],
    ["EMA n", "α × Close + (1 − α) × previous EMA, α = 2 ÷ (n + 1), n = 9, 20, 50"],
  ],
  keylevels: () => [
    ["Previous day high", "highest High of the day before, 6 PM to 6 PM ET"],
    ["Previous day low", "lowest Low of the day before, 6 PM to 6 PM ET"],
    ["Week open", "Open of the week's first minute"],
    ["Overnight high", "highest High from 6 PM to 9:30 AM ET"],
    ["Overnight low", "lowest Low from 6 PM to 9:30 AM ET"],
  ],
  trend: () => [
    ["EMA", "up: EMA 9 > EMA 20 > EMA 50; down: EMA 9 < EMA 20 < EMA 50"],
    ["RSI 13", "green above 60, red below 40"],
    ["VWAP", "Close above or below the session VWAP"],
    ["Swing", "tag of the last 10 Leg point: HH, HL, LH or LL"],
  ],
  boxes: () => [
    ["Points, long trade", "Exit price − Entry price"],
    ["Points, short trade", "Entry price − Exit price"],
  ],
  cluster: () => [
    ["Buy", "price makes a lower low, Cluster CVD makes a higher low, on 1h or 30m, and on 15m, 5m and 1m"],
    ["Sell", "price makes a higher high, Cluster CVD makes a lower high, on 1h or 30m, and on 15m, 5m and 1m"],
    ["Cluster CVD", "previous Cluster CVD + Delta, starting from 0 once a day at 6 PM ET"],
    ["Score", "1h 4 + 30m 3 + 15m 2.5 + 5m 1.5 + 1m 1, of the timeframes that agree (highest 12)"],
    ["Entry", "a 1-minute close beyond the last 10 Leg point against the cluster, and at least 8 of the 9 parameters"],
    ["Stop", "Buy: cluster low − 6 points; Sell: cluster high + 6 points"],
    ["Exit", "Buy: Entry + 5 points; Sell: Entry − 5 points"],
  ],
  checklist: () => [
    ["Swing 10 Leg", "Buy: HH and HL; Sell: LH and LL"],
    ["VWAP band", "Buy: Close > VWAP − 1σ; Sell: Close < VWAP + 1σ"],
    ["EMA 9 · 20 · 50", "Buy: EMA 9 > EMA 20 > EMA 50; Sell: EMA 9 < EMA 20 < EMA 50"],
    ["POC of the day", "Buy: Close > POC; Sell: Close < POC"],
    ["RSI 13", "Buy: above 60; Sell: below 40"],
    ["RSI 2", "Buy: above 94; Sell: below 5"],
    ["StochRSI", "Buy: above 80; Sell: below 20"],
    ["MFI", "Buy: above 55; Sell: below 45"],
    ["Volume", "Volume > average of the last 20 Volumes"],
  ],
}

/** Economic events and the Composite have none here: the first has no formula, the second lists its own by tab. */
export const studyFormulas = (key: string, draft: Draft = {}): FormulaLine[] => FORMULAS[key]?.(draft) ?? []
