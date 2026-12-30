/** Every study's values: what each is and its standard formula (user, 2026-12-21: "a separate ⓘ for each").
 *  The About tab lists them, one ⓘ a value; a changed length or level changes the text at once.
 *  Each line says what the code computes -- change the calculation and its line here together. */
import { esZoneRow } from "./emaCluster"

export type FormulaLine = [name: string, formula: string, about?: string]
// The window's draft values; a study shown without settings of its own passes none.
type Draft = Record<string, any>   // eslint-disable-line @typescript-eslint/no-explicit-any

const SOURCE: Record<string, string> = { close: "Close", open: "Open", high: "High", low: "Low", hl2: "(H + L) ÷ 2", hlc3: "(H + L + C) ÷ 3", ohlc4: "(O + H + L + C) ÷ 4" }
const TP = "(High + Low + Close) ÷ 3"
const BUYERS = "Volume × (Close − Low) ÷ (High − Low)"
const ATR: FormulaLine = ["ATR(14)", "Wilder average of the True Range over 14 candles. True Range = highest of High − Low, |High − previous Close|, |Low − previous Close|"]

const ema = (d: Draft): FormulaLine[] => [
  [`EMA ${d.length}`, `α × ${SOURCE[d.source] ?? "Close"} + (1 − α) × previous EMA`, `Exponential Moving Average: the average price of about the last ${d.length} candles, the newest counting most.`],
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
    ZONE_TFS.map((m) => `${m === 60 ? "1h" : `${m}m`} ${f(esZoneRow(m)!)}`).reduce((s, x, i) => s + (i % 2 ? "   ·   " : "\n") + x)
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
    ["HH", "a candle closes above the last 10 Leg high, at the point or after it before the last low breaks"], ["LH", "high below the last 10 Leg high, or only a wick above it"],
    ["HL", "low above the last 10 Leg low, or only a wick below it"], ["LL", "a candle closes below the last 10 Leg low, at the point or after it before the last high breaks"],
    ["EH", "high equal to the last 10 Leg high"], ["EL", "low equal to the last 10 Leg low"],
    ["HH, 3 and 1 Leg", "also after a 10 Leg LL: a candle closes above the high that fall began from (change of character)"],
    ["LL, 3 and 1 Leg", "also after a 10 Leg HH: a candle closes below the low that rise began from (change of character)"],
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
  smc: (d) => [
    ["BOS", "Close beyond the last 10 Leg (swing) or 3 Leg (internal) high in an up trend, or low in a down trend"],
    ["CHoCH", "the same Close against the trend: it turns the trend"],
    ["Order block", "High to Low of the last down candle before the move that broke up (up candle before a break down), from the lowest (highest) candle back; the candle before it must have a smaller High - Low"],
    ["Fair value gap", `Low of candle 3 > High of candle 1 (up), High of candle 3 < Low of candle 1 (down)${d.gapAuto ? "; body of candle 2, in %, > 2 × the average body so far" : ""}`],
    ["EQH / EQL", "two 3 Leg highs, or lows, in a row within 0.1 × ATR(14)"],
    ["Premium", "top 5% of the last 10 Leg high to low range"],
    ["Equilibrium", "middle 5% of the same range"],
    ["Discount", "bottom 5% of the same range"],
    ["BSL / SSL", "a line from each 10 Leg high (BSL) or low (SSL), and each EQH / EQL, to the first candle whose High is above it (Low below it); Sweep = that candle Closes back below it (above it)"],
    ["IFVG", "a fair value gap a candle Closed through (below an up gap, above a down gap), until a Close back through its other side"],
    ["CISD", "Open of the first of the down candles running into a 10 Leg low; the first Close above it before a Low under the point (mirrored for a high)"],
    ["POI", "the open order block or gap nearest the last Close: below it and under the middle of the 10 Leg range (buy), above it and over the middle (sell)"],
    ["Sessions", "High to Low of the candles starting 8 PM - midnight (Asia), 2 - 5 AM (London), 8:30 - 11 AM (New York), New York time"],
    ["AMD", "Accumulation = the Asia range; Manipulation = the extreme of the first move beyond it; Distribution = the first Close beyond its other side"],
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
    ["StochRSI", "%D: green above 80, red below 20"],
    ["MFI", "green above 55, red below 45"],
    ["Buy or sell count", "timeframes where RSI 13, StochRSI and MFI are all green, or all red"],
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

const RSI_LEVEL = "A Buy needs strong upward momentum, a Sell strong downward momentum."
/** What each value is, by its name; `study.name` where the same name means something else in one study. */
const ABOUT: Record<string, string> = {
  "BOS": "Break of structure: the trend goes on",
  "CHoCH": "Change of character: the first sign that the trend may turn",
  "Order block": "Where the breaking move started; price often reacts when it comes back",
  "Fair value gap": "Prices passed so fast that one side hardly traded; price often comes back to fill them",
  "EQH / EQL": "Equal highs or lows, where many stop orders usually wait",
  "BSL / SSL": "Buy-side and sell-side liquidity: stop orders resting above a high and below a low; a wick through it that closes back is a sweep",
  "IFVG": "Inverse fair value gap: a gap price closed through, now working the other way",
  "CISD": "Change in State of Delivery: price closing back through where the last run started, an early turn",
  "POI": "Point of interest: the zone price is most likely to react from next",
  "Sessions": "The Asia, London and New York kill zones, when most orders come in",
  "AMD": "Power of 3: the range builds (Accumulation), one side is taken (Manipulation), then the real move (Distribution)",
  "Premium": "The dear end of the range",
  "Equilibrium": "The fair middle of the range",
  "Discount": "The cheap end of the range",
  "α": "How much the newest candle counts: a shorter length gives a bigger share.",
  "ATR(14)": "Average True Range: how far price usually moves in one candle.",
  RSI: "Relative Strength Index: how strong the rises are against the falls, from 0 to 100.",
  RS: "Relative Strength: the average rise against the average fall.",
  "Average gain": "The usual size of a rise.", "Average loss": "The usual size of a fall.",
  "RSI-based MA": "A smoother line drawn through RSI.",
  "Bollinger Bands": "The usual range of RSI around its average.",
  Compression: "The EMAs are squeezed together: price is resting, often before a breakout.",
  "Healthy trend": "The EMAs are apart by a normal amount: a steady trend.",
  Overextended: "The EMAs are too far apart: price has run far and may pull back.",
  Neutral: "Neither squeezed nor trending clearly.",
  "EMA spread": "How far apart the three EMAs are, as a share of price.",
  "Tight cluster": "The three EMAs are close enough to count as one.",
  VWAP: "Volume-Weighted Average Price: the average price paid in the session.",
  "Typical price": "One price that stands for the whole candle.",
  "Upper band": "How far above VWAP price usually goes.", "Lower band": "How far below VWAP price usually goes.",
  "σ": "Standard deviation: how far price usually is from VWAP.",
  "Row volume": "How much was traded at each price row: the length of its bar.",
  POC: "Point of Control: the price with the most volume.",
  VAH: "Value Area High: the top of the area where most of the volume traded.",
  VAL: "Value Area Low: the bottom of the area where most of the volume traded.",
  FullK: "The fast line: where RSI sits in its own recent range, 0 to 100.",
  FullD: "The slow line: the average of FullK.",
  MFI: "Money Flow Index: how much of the money traded went in while price rose, 0 to 100.",
  "Positive flow": "The money traded while price rose.", "All flow": "All the money traded.",
  "Money flow": "The money traded in one candle.",
  VolumeAvg: "The usual volume of a candle, to see whether the newest is high or low.",
  Buyers: "Estimated contracts bought: a close near the high means more buyers.",
  Sellers: "Estimated contracts sold: a close near the low means more sellers.",
  Delta: "Who was ahead and by how many contracts: plus = buyers, minus = sellers.",
  "Delta %": "Delta as a share of all contracts traded.",
  "Strong bar": "One side clearly in control; drawn in its strong colour.",
  "Average line": "The usual Delta lately: above zero buyers lead, below zero sellers.",
  CVD: "Cumulative Volume Delta: Delta added up candle after candle. Rising = buyers in control.",
  "Regular Bullish": "Selling is running out: a possible turn up.",
  "Regular Bearish": "Buying is running out: a possible turn down.",
  "Hidden Bullish": "Selling is absorbed: the rise may go on.",
  "Hidden Bearish": "Buying is absorbed: the fall may go on.",
  Strength: "How big the disagreement is against a normal candle's volume.",
  Shown: "Weaker ones are left out as noise.", Strong: "Marked strong on the chart.",
  Total: "All contracts traded at a price.",
  "Row size": "How many points of price one row covers.",
  "Buy imbalance": "Buyers far ahead of sellers at that price.", "Sell imbalance": "Sellers far ahead of buyers at that price.",
  Stacked: "Several imbalances together: one side pushing hard over a whole price area.",
  "High point": "A top where price turned down.", "Low point": "A bottom where price turned up.",
  "10 Leg": "The big swings.", "3 Leg": "The smaller moves inside a big swing.", "1 Leg": "The smallest turns.",
  HH: "Higher High: the rise goes on.", HL: "Higher Low: buyers come in earlier than before.",
  LH: "Lower High: sellers come in earlier than before.", LL: "Lower Low: the fall goes on.",
  "HH, 3 and 1 Leg": "The fall may be over: buyers took back the high it started from.",
  "LL, 3 and 1 Leg": "The rise may be over: sellers took back the low it started from.",
  EH: "Equal High: price stopped at the same top.", EL: "Equal Low: price stopped at the same bottom.",
  "Dominant: Buyers %": "The buyers' share of the swing; shown when it is above 50%.",
  "Dominant: Sellers %": "The sellers' share of the swing; shown when it is above 50%.",
  "Volume Breakeven": "The average price paid in the swing.",
  "50% Equilibrium": "The middle of the swing.",
  "Buyer Control": "How much of the swing's volume was buyers.",
  Green: "Up trend.", Red: "Down trend.", "EMA n": "The three lines that make the ribbon.",
  "Previous day high": "Yesterday's top.", "Previous day low": "Yesterday's bottom.",
  "Week open": "The first price of the week.",
  "Overnight high": "The top before the market opens.", "Overnight low": "The bottom before the market opens.",
  "trend.EMA": "The trend by the order of the three EMAs.", "trend.RSI 13": "The momentum of the trend.",
  "trend.StochRSI": "How close RSI is to its own high or low.", "trend.MFI": "Momentum with volume in it.",
  "Buy or sell count": "How many timeframes support a side.",
  "trend.VWAP": "Above: buyers have paid up; below: sellers lead.", Swing: "What the last big turn was.",
  "Points, long trade": "What a bought trade won or lost.", "Points, short trade": "What a sold trade won or lost.",
  Buy: "Sellers push price down but lose strength on several timeframes at once.",
  Sell: "Buyers push price up but lose strength on several timeframes at once.",
  "Cluster CVD": "CVD counted once for the whole day.",
  Score: "How many timeframes agree; the bigger ones count more.",
  Entry: "When a trade is opened, at the next minute's open.", Stop: "Where a losing trade is closed.", Exit: "Where a winning trade is closed.",
  "Swing 10 Leg": "The big swings must point the same way as the trade.",
  "VWAP band": "Price must not have fallen too far under VWAP for a Buy, nor risen too far over it for a Sell.",
  "EMA 9 · 20 · 50": "The three EMAs must be in the order of the trade.",
  "POC of the day": "Price must be on the trade's side of the day's busiest price.",
  "RSI 13": RSI_LEVEL, "RSI 2": RSI_LEVEL, "checklist.StochRSI": RSI_LEVEL,
  "checklist.MFI": "Money must be flowing the same way as the trade.",
  Volume: "More contracts than usual must be trading.",
}

/** Economic events and the Composite have none here: the first has no formula, the second lists its own by tab. */
export const studyFormulas = (key: string, draft: Draft = {}): FormulaLine[] =>
  (FORMULAS[key]?.(draft) ?? []).map(([n, f, about]) => [n, f, about ?? ABOUT[`${key}.${n}`] ?? ABOUT[n]])
