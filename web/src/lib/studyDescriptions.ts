// What each study is, in one or two plain sentences, shown at the top of its page in
// the settings window (user, 2026-11-27: "Economic events -- I don't know why it is
// there"). Keyed by the study's key in the Studies and Market Grid settings trees.
export const STUDY_DESCRIPTIONS: Record<string, string> = {
  range: "How much history each bar interval loads: 1m and 5m load 2 days, 1h loads 25 days, and so on. Pick an interval to switch the chart to it.",
  events: "Marks official US economic releases (FOMC, CPI, PCE, GDP, jobs reports) as dotted lines at their release time, so a sudden move can be read against the news behind it. Amber is high impact, sky is medium.",
  vwap: "Volume-Weighted Average Price: the average price paid in the session, weighted by volume, restarting at the session open. The bands are standard deviations around it. Changes redraw at once.",
  vp: "Volume Profile: how much volume traded at each price. POC is the busiest price, VA High and VA Low bound the value area (70% of volume by default). Every control redraws at once. Draw as applies to the whole-chart profile; day and week profiles draw their levels as lines in the same colour, style and width.",
  count: "Swing count: 10 Leg swings (A, B, C), the 3 Leg moves inside them (1, 2, 3) and the 1 Leg moves inside those (i, ii, iii), with HH / HL / LH / LL tags. The deviations apply on the next Run Backtest or Load Data, the same everywhere: sidebar, chart and Market Grid.",
  levels: "Each swing's Volume Breakeven, 50% Equilibrium and Buyer Control, shown in the Data Window when the cursor is on the swing.",
  rsi: "Relative Strength Index, two lengths: RSI(2) for very short-term extremes, RSI(13) for the trend's momentum.",
  rsi2: "RSI over 2 bars, Wilder's smoothing. Past overbought it is drawn red, past oversold green.",
  rsi13: "RSI over 13 bars, Wilder's smoothing, with its own overbought / oversold lines.",
  stochrsi: "Stochastic RSI: where RSI sits within its own recent range. FullK is the fast line, FullD its average.",
  mfi: "Money Flow Index: RSI that weighs each bar by its volume, from the typical price (H+L+C)/3. Needs volume.",
  vol: "Volume bars with their moving average, and each bar's buyers and sellers estimated from where the candle closed in its range. VolumeAvg length defaults to 20.",
  flow: "Order-flow studies: Volume Delta, Cumulative Volume Delta and CVD Divergence.",
  emacluster: "Shades the price chart where EMA 9, 20 and 50 squeeze together, which often comes before a breakout. On /ES and /MES from 1m to 1h the zone table decides, from EMA 9 - EMA 20 as a multiple of ATR(14) (or in points): Compression, Neutral, Healthy trend or Overextended. On 3m and above 1h there are no zones: the three EMAs are a tight cluster when (highest - lowest) divided by EMA 50 is at or under that timeframe's δ, 0.05% by default.",
  delta: "Buyers minus sellers in each candle, measured on every 1-minute candle and added up into larger candles (Schwab gives bars, not bid / ask, so each minute is split by where it closed in its range). Grey bar: under the 60% filter, not a signal. Blue bar: buyers took over that candle, shown as \"Buyers 86%\" = 86% of its contracts were buyers. Orange bar: sellers took over, \"Sellers 90%\". The number at the right edge is the latest candle: + buyers ahead, - sellers ahead.",
  cvd: "Buying minus selling, added up candle after candle through the session; it starts again at 6 PM, midnight and 8 AM Eastern. Rising means buyers in control, falling means sellers. Peak and Low mark the strongest buying and selling on screen; Buyers took over / Sellers took over mark where CVD crossed zero and stayed, so control changed hands.",
  div: "Price and CVD disagree at two swing points in a row. Bearish: price makes a higher high but CVD (buyers minus sellers, added up) does not -- buyers are fading. Bullish: price makes a lower low but CVD does not -- sellers are fading. Regular means a possible turn, Hidden a possible continuation. Under each one: the next timeframe up's trend (e.g. 15m trend up) and whether it agrees -- context only, no divergence is hidden. Strength is the CVD change divided by VolumeAvg; under the minimum it is skipped. Find them in the Data panel, each with Show.",
  cluster: "CVD divergence the same way on several timeframes at one place: 1h or 30m, and 15m, 5m and 1m, each newest point inside the bigger timeframe's candle. Buy: price makes a lower low while CVD makes a higher low. Sell: price makes a higher high while CVD makes a lower high. It uses 10 Leg points, and CVD counted once a day from 5 PM CT. Score: 1h 4, 30m 3, 15m 2.5, 5m 1.5, 1m 1, at most 12. It appears the minute its last candle closes and stays, even when price goes on; entry is looked at one minute later, with the other parameters. Every cluster is listed in the CVD Divergences tab.",
  // Market Grid
  volume: "Volume, its average over the VolumeAvg length, and buyers / sellers for each timeframe's newest bar.",
  swing: "Each timeframe's newest swing and its levels, counted with the same deviations as the chart.",
  gdelta: "The newest bar's Volume Delta and Delta %, coloured past the filter.",
  gcvd: "The running CVD for each timeframe, restarting at 6 PM, midnight and 8 AM Eastern.",
  gdiv: "The newest CVD divergence between each timeframe's recent 10 Leg swing points.",
}
