// Mirrors api/schemas/backtest.py + api/strategy_registry.py

export interface StrategyParam {
  name: string
  label: string
  type: "int" | "float"
  min: number
  max: number
  step: number
  default: number
}

export interface StrategyMeta {
  id: string
  label: string
  params: StrategyParam[]
}

export interface DataSourceMeta {
  id: string
  label: string
  available: boolean
}

export interface DateWindow {
  /** YYYY-MM-DD */
  start: string
  /** YYYY-MM-DD */
  end: string
}

/** One live quote. Mirrors api/schemas/quotes.py. */
export interface Quote {
  symbol: string
  last: number
  change: number
  change_pct: number
  /** The contract a futures root resolved to — "/ESZ26" for ES. Schwab keys
   *  its reply by this, and a watchlist row is more honest naming it. */
  contract?: string
}

export interface QuotesResponse {
  /** False when Schwab has no tokens or the upstream failed. The panels show
   *  `reason` in that case rather than prices, because a 0.00 beside ES reads
   *  as a crash rather than as missing data. */
  connected: boolean
  quotes: Quote[]
  reason?: string | null
}

export interface SymbolMeta {
  symbol: string
  name: string
  /** False means no contract economics are configured, so the engine falls
   *  back to the E-mini default and the resulting P&L is not meaningful. */
  has_spec: boolean
  /** Venue the contract trades on — CME / CBOT / NYMEX / COMEX. Served from
   *  the download provider's own EXCHANGE_MAP, so the picker and a Rithmic
   *  request cannot disagree. Null for anything not in that map. */
  exchange?: string | null
  /** Date windows this symbol actually has data for, oldest first. Present
   *  only for file-backed sources. Several windows rather than one span
   *  because coverage is often not continuous — the bundled ES sample is
   *  2008 plus 2022–2025, with nothing in between. */
  coverage?: DateWindow[]
}

export interface BacktestRequest {
  data_source: string
  symbol: string
  timeframe: string
  strategy_id: string
  params: Record<string, number>
  initial_capital: number
  contracts_per_trade: number
  commission_per_contract: number
  start_date: string
  end_date: string
  session_start: string | null
  session_end: string | null
  zigzag_dev_3: number
  zigzag_dev_10: number
  zigzag_dev_1: number
}

export interface BacktestSummary {
  backtest_id: string
  symbol: string
  strategy_name: string
  timeframe: string
  start_date: string
  end_date: string
  session_start: string | null
  session_end: string | null
  data_source: string
  initial_capital: number
  final_capital: number
  total_pnl: number
  total_return_pct: number
  sharpe_ratio: number
  sortino_ratio: number
  max_drawdown_pct: number
  win_rate: number
  /** null when there is no finite profit factor: winners and no losers
   *  (unbounded), or nothing won and nothing lost (undefined). Read
   *  winning_trades / losing_trades to tell those two apart. */
  profit_factor: number | null
  avg_win: number
  avg_loss: number
  /** Mean price MOVE on that side, or null when there were no such trades. */
  avg_win_points: number | null
  avg_loss_points: number | null
  total_trades: number
  winning_trades: number
  losing_trades: number
  avg_trade_duration_min: number
  data_points: number
}

export interface TradeRecord {
  entry_time: string
  exit_time: string | null
  symbol: string
  direction: "LONG" | "SHORT"
  qty: number
  entry_price: number
  exit_price: number | null
  pnl: number
  commission: number
  duration_min: number | null
  strategy: string
  quality_score: number | null
  quality_grade: string | null
}

export interface OHLCVRecord {
  t: string
  o: number
  h: number
  l: number
  c: number
  v: number | null
  /** Volume Delta added up from the 1-minute candles (2026-12-01); absent = estimate from this candle. */
  delta?: number | null
}

export interface IndicatorSeries {
  ema9: (number | null)[]
  ema21: (number | null)[]
  /** EMA 20 and 50, added 2026-10-26. Optional so an older cached response
   *  without them still type-checks; the chart then draws neither. */
  ema20?: (number | null)[]
  ema50?: (number | null)[]
  /** ATR(14) run through the candles before the chart. Absent from older servers. */
  atr14?: (number | null)[]
  rsi2: (number | null)[]
  rsi13: (number | null)[]
  /** StochRSI (RSI 14, K 3, D 3, Wilder's): FullK and FullD. */
  stochrsi_k: (number | null)[]
  stochrsi_d: (number | null)[]
  /** Money Flow Index (length 20). All-null when the dataset has no volume,
   *  like VWAP. Optional so a cached response from before it existed still
   *  type-checks. */
  mfi?: (number | null)[]
  /** Session VWAP and its ±2σ bands. All-null when the dataset has no volume
   *  column — VWAP is undefined without volume, so the chart draws nothing
   *  rather than a fabricated line. Optional so an older cached response
   *  without these keys still type-checks. */
  vwap?: (number | null)[]
  vwap_upper?: (number | null)[]
  vwap_lower?: (number | null)[]
  /** Volume Delta per bar, its % of the bar's volume, and the session's running
   *  total (CVD) -- sir's order-flow studies, 2026-11-26. */
  delta?: (number | null)[]
  delta_pct?: (number | null)[]
  cvd?: (number | null)[]
}

/** Volume traded at each price level, with the point of control and the
 *  value-area bounds. Empty / null throughout when the dataset has no volume —
 *  a profile without volume cannot be approximated, so nothing is drawn. */
export interface VolumeProfile {
  prices: number[]
  volumes: number[]
  /** Price level holding the most volume. */
  poc: number | null
  /** Value Area Low / High — bounds of the ~70% volume band around the POC. */
  val: number | null
  vah: number | null
  bin_size: number | null
}

export interface PriceDataResponse {
  /** Set by /live-refresh: the run still follows live data, and whether from the stream. */
  live?: boolean
  stream?: boolean
  /** The strategy's signals on bars that closed after the run (upgrade plan, Feature 2). */
  live_signals?: LiveSignal[]
  bars: OHLCVRecord[]
  indicators: IndicatorSeries
  volume_profile?: VolumeProfile
  /** Volumes outside the drawn bars, for VolumeAvg. Absent from older servers. */
  volume_context?: { t: string[]; v: (number | null)[] }
}

export interface EquityPoint {
  t: string
  equity: number
  drawdown_pct: number
}

export interface ZigZagPoint {
  t: string
  price: number
  type: "H" | "L"
  swing: number
  sub: number
  label: string
  /** HH / HL / LH / LL against the last point of its kind (H / L for the first). */
  structure?: string
}

/** A level everyone watches, on one trading day; `taken`: the minute price reached it. */
export interface KeyLevel { name: string; price: number; from: string; to: string; taken: string | null }

/** One end of a divergence: the minute of the low / high, and CVD at its candle's last minute. */
export interface CvdClusterEnd { t: string; price: number; cvd_t: string; cvd: number }

export interface CvdCluster {
  side: "Buy" | "Sell"
  /** The 1-minute low / high and its price. */
  t: string
  price: number
  score: number
  tfs: string[]
  /** Its last candle has closed; one minute after, entry is looked at. */
  closed: string
  enter: string
  /** Sir's stop: 6 points beyond its low (high for a Sell). */
  stop: number
  /** The nine parameters at the entry -- or, without one, when most of them agreed -- and that minute. */
  checks: { name: string; need: string; value: string; ok: boolean }[]
  checked?: string
  /** Sir's entry and exit (18 Dec 2026); null with `waiting` saying what never came. */
  trade: { enter: string; entry: number; stop: number; exit: string; exit_price: number; why: string; points: number; best: number; open: boolean } | null
  waiting: string | null
  /** The last swing point against it, and when a minute closed beyond it. */
  structure: { t: string; price: number; broken: string | null } | null
  /** Each timeframe's divergence, biggest first. */
  divergences: { tf: string; from: CvdClusterEnd; to: CvdClusterEnd }[]
}

export interface CvdClusterResponse {
  clusters: CvdCluster[]
  /** A long run's first day looked at; null when all of it was. */
  from_day: string | null
}

export interface ZigZagResponse {
  zigzag_10: ZigZagPoint[]
  zigzag_3: ZigZagPoint[]
  /** The finest level, 1 Leg: a, b, c ... between the 10 Leg / 3 Leg points. */
  zigzag_1?: ZigZagPoint[]
}

export interface WinLoss {
  wins: number
  losses: number
  win_rate: number
}

// ── Elliott Wave ────────────────────────────────────────────────────────────
// Mirrors api/schemas/elliott_wave.py. Two absences are deliberate and must
// stay absent: there is no confidence/score/probability field (SRS FR-7.4 --
// the reference states no weighting function), and no valid/violated_rules
// field (a candidate failing an implementable gate is never created).

export interface EWPivot {
  index: number
  /** Bar at which the reversal confirmed this pivot; always > index.
   *  A consumer at bar t may only use pivots with confirm_index <= t. */
  confirm_index: number
  t: string
  price: number
  kind: "H" | "L"
  /** Ladder index, NOT an Elliott degree -- degree naming is OQ-17, open. */
  scale: number
}

/** gated = passed every implementable gate. undecidable = passed everything
 *  evaluable, but acceptance depends on a rule blocked by an open question. */
export type EWState = "enumerated" | "gated" | "measured" | "undecidable"

export type EWStructureType =
  | "impulse"
  | "leading_diagonal"
  | "ending_diagonal"
  | "zigzag"
  | "flat"
  | "flat_running"

export interface EWWave {
  id: string
  scale: number
  state: EWState
  label: string | null
  structure_type: EWStructureType | null
  direction: "up" | "down" | null
  start_t: string
  start_price: number
  end_t: string
  end_price: number
  parent_id: string | null
  child_ids: string[]
  /** Raw guideline ratios. Recorded, never "matched" -- OQ-05 is open. */
  measurements: Record<string, number | string | boolean | null>
  /** Rule / open-question ids that prevented a decision. */
  blocked_by: string[]
}

export interface EWBlockedRule {
  rules: string[]
  oq: string
  reason: string
}

export interface ElliottWaveResponse {
  engine_version: string
  config: Record<string, unknown>
  pivots: EWPivot[]
  waves: EWWave[]
  blocked_rules: EWBlockedRule[]
  notes: string[]
  counts: {
    pivots: number
    waves: number
    structures: number
    structures_by_type: Record<string, number>
    structures_by_state: Record<string, number>
    blocked_rule_ids: number
  }
}

export interface CandlestickPatternRecord {
  timestamp: string
  pattern: string
  direction: string
  confidence: number
}

export interface ChartPatternRecord {
  pattern: string
  direction: string
  start: string
  end: string
  neckline: number
  metrics: Record<string, number>
}

export interface MonthlyReturns {
  years: string[]
  months: string[]
  values: (number | null)[][]
}

export interface ReplayCreateRequest {
  commission_per_contract?: number
  session_start?: string | null
  session_end?: string | null
  /** Swing turn sizes as fractions (0.001 = 0.1%), the chart's own; omitted = the defaults. */
  zigzag_dev_10?: number
  zigzag_dev_3?: number
  /** Multi-timeframe grid; omit for the legacy single-timeframe session. */
  timeframes?: string[]
  data_source?: string
  symbol: string
  timeframe: string
  strategy_id: string
  params: Record<string, number>
  initial_capital: number
  contracts_per_trade: number
  start_date: string
  end_date: string
}

export interface ReplayCreateResponse {
  timeframes: string[]
  base_timeframe: string
  /** Set when an overnight session made the fetch reach back a day earlier than
   *  asked, so its first session is whole. Null when unchanged. */
  fetch_start_date?: string | null
  /** Resolution the bars were fetched at. Anything finer needs a new session. */
  data_timeframe?: string
  bar_counts: Record<string, number>
  data_source: string
  replay_id: string
  total_bars: number
  symbol: string
  strategy_name: string
  initial_capital: number
}

export interface ReplayBar {
  t: string
  o: number
  h: number
  l: number
  c: number
  v: number | null
}

export interface ReplayTrade {
  direction: "LONG" | "SHORT"
  qty: number
  entry_time: string
  entry_price: number
  exit_time: string | null
  exit_price: number | null
  pnl: number
  commission: number
  duration_min: number | null
}

export interface ReplaySignal {
  type: "BUY" | "SELL" | "CLOSE"
  reason: string
}

export interface ReplayFrameMessage {
  type: "frame"
  bar: ReplayBar
  signal: ReplaySignal | null
  /** The pane's most recent signal on any bar so far -- survives a seek,
   *  which sends only the final frame. Optional for older servers. */
  last_signal?: ReplaySignal | null
  position: number
  portfolio_value: number
  equity_point: { t: string; equity: number } | null
  completed_trades: ReplayTrade[]
  open_trade: ReplayTrade | null
  bars_processed: number
  total_bars: number
  /** Session VWAP and its +/-2 sigma bands. Always shipped at 2 sigma so the
   *  client can recover sigma as (upper - vwap) / 2 and re-scale to whatever
   *  deviation the user selects without another round trip. */
  vwap: number | null
  vwap_upper: number | null
  vwap_lower: number | null
}

/** One clock tick: every pane that produced a new bar, sent together so the
 *  grid can never paint half-updated. Panes that did not advance are absent. */
export interface ReplayFramesMessage {
  type: "frames"
  market_time: string | null
  ticks_processed: number
  total_ticks: number
  frames: Record<string, ReplayFrameMessage>
}

/** History for a pane added part-way through a session.
 *
 *  `bars` are the pane's already-closed bars (capped server-side, hence
 *  `truncated`); `state` is the ONE frame that settles every scalar, because
 *  position / portfolio value / completed trades are all carried cumulatively
 *  in a frame rather than as deltas. `state` is null when the pane has not
 *  closed a bar yet -- e.g. a 1h pane added four minutes into the session. */
export interface ReplayBackfill {
  /** Each bar carries its own VWAP triple, so a timeframe added part-way
   *  through has real band values on its historical rows rather than blanks. */
  bars: (ReplayBar & {
    vwap?: number | null
    vwap_upper?: number | null
    vwap_lower?: number | null
  })[]
  bars_closed: number
  truncated: boolean
  state: ReplayFrameMessage | null
}

/** Reply to `add_timeframes`. `rejected` lists timeframes FINER than the
 *  resolution the session's data was loaded at -- they cannot be resampled out
 *  of what is in memory, so they need a fresh session rather than a pane. */
export interface ReplayTimeframesMessage {
  type: "timeframes"
  timeframes: string[]
  base_timeframe: string
  data_timeframe: string
  bar_counts: Record<string, number>
  added: string[]
  rejected: string[]
  backfill: Record<string, ReplayBackfill>
}

/** Reply to `extend` -- the result of polling the provider for bars that have
 *  printed since the session loaded.
 *
 *  `added` counts SOURCE bars, which are always one-minute. `total_ticks` counts
 *  BASE bars. On a 5m session ten new minutes are two new ticks, so the two
 *  numbers legitimately disagree and neither is a progress figure for the other.
 *
 *  `reason` is null when the poll simply found nothing new, which is the normal
 *  state between bar closes. It carries text only when there is something the
 *  user could act on -- a still-forming bar, a past date, an unreachable
 *  provider. */
export interface ReplayExtendedMessage {
  type: "extended"
  added: number
  reason: string | null
  total_ticks: number
  bar_counts: Record<string, number>
  /** Where the REPLAY has reached. */
  market_time: string | null
  /** Where the DATA now reaches, which runs ahead of the replay. */
  data_time: string | null
  is_done: boolean
}

/** A timeframe's newest swing and its 10 Leg stretch (first point to last point),
 *  as current_swing_stretch() in src/analysis/swing_count.py reports it. */
export interface SwingStretch {
  swing: number
  name: string
  up: boolean
  label: string
  from: string
  to: string
  /** The newest 10 Leg points, for the CVD Divergence column (2026-11-26). */
  points?: { t: string; price: number; type: "H" | "L"; label: string }[]
}

export type ReplayWsMessage =
  | ReplayFramesMessage
  | ReplayFrameMessage
  | ReplayTimeframesMessage
  | ReplayExtendedMessage
  | { type: "reset" }
  | { type: "done" }
  // Acknowledges a fast-forward after a session was rebuilt; see the seek
  // action in api/routers/replay.py.
  | { type: "seeked"; ticks_processed: number }
  // Sent between the fast-forward's frame and "seeked": every pane's WHOLE
  // history, so a rebuilt session shows what it showed before (2026-10-27).
  | { type: "restored"; backfill: Record<string, ReplayBackfill> }
  // Reply to the `swings` action: each timeframe's newest swing.
  | { type: "swings"; swings: Record<string, SwingStretch> }
  // Reply to `volume_context`: each timeframe's Vol Avg warm-up volumes.
  | { type: "volume_context"; context: Record<string, { t: string[]; v: (number | null)[]; warm?: { h: number; l: number; c: number }[] }> }
  | { type: "error"; message: string }

export interface SchwabStatus {
  available: boolean
  authenticated: boolean
  needs_reauth: boolean
  hours_remaining: number
  error: string | null
}

export interface OptimizeRequest {
  data_source: string
  symbol: string
  timeframe: string
  strategy_id: string
  initial_capital: number
  contracts_per_trade: number
  commission_per_contract: number
  start_date: string
  end_date: string
  session_start: string | null
  session_end: string | null
  metric: "sharpe_ratio" | "total_return_pct" | "profit_factor"
}

export interface OptimizeCombo {
  params: Record<string, number>
  total_return_pct: number
  sharpe_ratio: number
  win_rate: number
  total_trades: number
  /** null for a combination with no finite profit factor — see BacktestSummary. */
  profit_factor: number | null
  max_drawdown_pct: number
}

export interface OptimizeResponse {
  metric: string
  combos_tested: number
  results: OptimizeCombo[]
  best_backtest_id: string | null
}




// ── paper trading ──────────────────────────────────────────────────────────

export interface LiveStartRequest {
  strategy_id: string
  symbol: string
  params: Record<string, number | string | boolean>
  contracts: number
  initial_capital?: number
  commission?: number
}

export interface LiveEvent {
  at: string
  kind: "signal" | "order" | "fill" | "rejected" | "info" | string
  text: string
}

export interface LiveStatus {
  running: boolean
  /** "paper" today. The dashboard keys its banner off this rather than
   *  assuming -- if a live mode ever exists, the label must come from the
   *  server that knows, not from the page that hopes. */
  mode: string
  strategy: string
  symbol: string
  contracts: number
  started_at: string | null
  stopped_at: string | null
  bars_seen: number
  position: number
  cash: number
  fills: number
  orders_sent: number
  orders_remaining: number
  halted: boolean
  halt_reason: string | null
  duplicates_ignored: number
  last_bar_at: string | null
  events: LiveEvent[]
  /** Orders waiting to fill, bracket legs included (Feature 5). */
  working_orders?: WorkingOrder[]
}

export type PaperOrderType = "MARKET" | "LIMIT" | "STOP" | "STOP_LIMIT"

export interface WorkingOrder {
  id: string
  side: "BUY" | "SELL"
  quantity: number
  order_type: PaperOrderType
  limit_price: number | null
  stop_price: number | null
  trail_ticks: number | null
  /** A bracket leg: waits for this entry to fill. */
  parent_id: string | null
  oco_group: string | null
}

export interface OrderTicket {
  side: "BUY" | "SELL"
  quantity: number
  order_type: PaperOrderType
  limit_price?: number
  stop_price?: number
  target_ticks?: number
  stop_ticks?: number
  trail_ticks?: number
}

/** A signal the run's strategy gave on a live bar after the backtest; t is the bar's time. */
export interface LiveSignal {
  t: string
  side: "BUY" | "SELL" | "CLOSE"
  price: number
  reason: string
}
