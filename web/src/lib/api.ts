import type { EconEvent } from "@/lib/econCalendar"
import type { ScanRow } from "@/features/scanner/scanText"
import type { MonteCarloResult, ResearchJob, RunSummary } from "@/lib/research"
import type { AlertEvent } from "@/lib/alertEvents"
// Typed fetch client for the FastAPI backend. Always calls relative /api/...
// paths — Vite's dev server proxies these to uvicorn (see vite.config.ts);
// in production the same relative paths work if FastAPI serves the built
// frontend directly.

import type {
  StrategyMeta, DataSourceMeta, SymbolMeta, BacktestRequest, BacktestSummary, OrderTicket,
  TradeRecord, PriceDataResponse, EquityPoint, ZigZagResponse, CvdClusterResponse, KeyLevel, WinLoss,
  CandlestickPatternRecord, ChartPatternRecord, MonthlyReturns,
  ReplayCreateRequest, ReplayCreateResponse, SchwabStatus,
  OptimizeRequest, OptimizeResponse, ElliottWaveResponse, QuotesResponse,
  LiveStatus, LiveStartRequest, OHLCVRecord,
} from "./types"
import type { TrendSeries } from "./chartDesigns"
import type { ChartExportSettings } from "./chartExportSettings"

const BASE = "/api"

/**
 * How long a request may take before it is abandoned.
 *
 * A fetch with no timeout does not fail when the server stops answering -- it
 * waits, and the panel that fired it spins forever with no error and no way
 * back. The browser's own limit is minutes, which is indistinguishable from
 * hung to anyone watching.
 *
 * Two values, because one number cannot serve both: a metadata read that has
 * not answered in 30s is broken, while a backtest legitimately spends minutes
 * loading bars and running an engine. A single short timeout would cancel real
 * work; a single long one would leave a dead panel spinning.
 */
export const TIMEOUT_MS = 30_000
export const LONG_TIMEOUT_MS = 300_000

/** Thrown when we gave up waiting, as opposed to the server saying no. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`The server did not respond within ${Math.round(ms / 1000)}s. It may be busy or unreachable.`)
    this.name = "TimeoutError"
  }
}

/**
 * Deliberately NO automatic retry.
 *
 * Every mutation here creates something -- a backtest, a replay session, an
 * account closure -- and none is idempotent. A transparent retry on a request
 * that actually succeeded but whose response was lost would run it twice, and
 * the user would never know which of the two they were looking at. Retrying is
 * the caller's decision, offered as a button, not taken on their behalf.
 */
async function request<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs = TIMEOUT_MS, ...rest } = init ?? {}

  // AbortSignal.timeout() would be shorter, but it reports as a plain
  // AbortError, indistinguishable from a caller who navigated away. An
  // explicit controller lets the two be told apart below.
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      signal: controller.signal,
      ...rest,
    })
  } catch (e) {
    if (timedOut) throw new TimeoutError(timeoutMs)
    // fetch rejects with a bare "Failed to fetch" for DNS failure, a refused
    // connection and an offline machine alike. That sentence tells the user
    // nothing they can act on, so say which of those it most likely is.
    if (!navigator.onLine) {
      throw new Error("You appear to be offline. Check your connection and try again.")
    }
    throw new Error(`Could not reach the server. ${(e as Error)?.message ?? ""}`.trim())
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    // FastAPI puts the human-readable reason in `detail`. Surfacing the whole
    // response instead meant the UI showed
    // `400 Bad Request: {"detail":"No bars found for ES between …"}` --
    // the useful sentence wrapped in JSON and a status line. Unwrap it when
    // it's there, and only fall back to the raw body when it isn't.
    let detail = ""
    try {
      const parsed = JSON.parse(body)
      if (typeof parsed?.detail === "string") detail = parsed.detail
      else if (Array.isArray(parsed?.detail)) {
        // Pydantic validation errors arrive as a list of {loc, msg}.
        detail = parsed.detail
          .map((d: { loc?: (string | number)[]; msg?: string }) =>
            `${(d.loc ?? []).filter((p) => p !== "body").join(".")}: ${d.msg ?? ""}`.trim())
          .join("; ")
      }
    } catch {
      /* not JSON — fall through to the raw body */
    }
    throw new Error(detail || body || `${res.status} ${res.statusText}`)
  }
  return res.json() as Promise<T>
}

/**
 * The account the app runs as. There is no sign-in (removed 2026-10-16): the
 * server attributes every request to one workspace account, and this is it.
 * Used for the header's initials and the first-run introduction.
 */
export interface Me {
  username: string
  full_name: string
  email: string
  country: string
  /** Whether the introduction has already been shown. */
  onboarded: boolean
}

export const auth = {
  /** The workspace account. Never null: there is no signed-out state. */
  whoami: () => request<Me>("/auth/me"),

  /** Mark the introduction as seen. Server-side, so it holds across devices. */
  finishOnboarding: () =>
    request<{ ok: boolean }>("/auth/onboarded", { method: "POST", body: "{}" }),
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  // Served since v1.0 and never shown to anyone. It is what turns
  // "it broke" into a report somebody can act on.
  version: () => request<{ version: string; api: string; commit: string }>("/version"),
  strategies: () => request<StrategyMeta[]>("/strategies"),

  // ── paper trading ───────────────────────────────────────────────────────
  liveStatus: () => request<LiveStatus>("/live/status"),
  liveStart: (body: LiveStartRequest) =>
    request<LiveStatus>("/live/start", { method: "POST", body: JSON.stringify(body) }),
  liveStop: () => request<LiveStatus>("/live/stop", { method: "POST" }),
  /** A manual paper order, with an optional bracket or trailing stop (Feature 5). */
  livePlaceOrder: (t: OrderTicket) =>
    request<LiveStatus>("/live/orders", { method: "POST", body: JSON.stringify(t) }),
  liveCancelOrder: (id: string) =>
    request<LiveStatus>(`/live/orders/${encodeURIComponent(id)}`, { method: "DELETE" }),
  liveHeartbeat: () => request<LiveStatus>("/live/heartbeat", { method: "POST" }),
  liveBar: (b: OHLCVRecord) =>
    request<LiveStatus>("/live/bar", {
      method: "POST",
      body: JSON.stringify({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 }),
    }),
  dataSources: () => request<DataSourceMeta[]>("/data-sources"),
  contracts: () => request<Record<string, unknown>>("/contracts"),
  // Symbols the given data source can actually serve. For external_csv this
  // is derived from the files on disk, so the dropdown cannot offer a symbol
  // with no data behind it.
  symbols: (dataSource: string) =>
    request<SymbolMeta[]>(`/symbols?data_source=${encodeURIComponent(dataSource)}`),

  /** Live quotes. `connected` is false when Schwab has no tokens — the caller
   *  shows `reason`, never a zero standing in for a price. */
  quotes: (symbols: string[]) =>
    request<QuotesResponse>(`/quotes?symbols=${encodeURIComponent(symbols.join(","))}`),

  // Loading bars and running an engine legitimately takes minutes on a wide
  // date range, so this gets the long budget rather than the default 30s.
  runBacktest: (req: BacktestRequest) =>
    request<BacktestSummary>("/backtests", {
      method: "POST", body: JSON.stringify(req), timeoutMs: LONG_TIMEOUT_MS,
    }),
  getBacktest: (id: string) => request<BacktestSummary>(`/backtests/${id}`),
  getTrades: (id: string) => request<TradeRecord[]>(`/backtests/${id}/trades`),
  getPriceData: (id: string, timeframe = "") =>
    request<PriceDataResponse>(`/backtests/${id}/price-data${timeframe ? `?timeframe=${timeframe}` : ""}`),
  /** Another symbol's closes over a run's dates, timeframe and session. */
  compareSymbol: (id: string, symbol: string) =>
    request<{ symbol: string; t: string[]; c: number[] }>(`/backtests/${id}/compare?symbol=${encodeURIComponent(symbol)}`),
  /** New bars since the last poll, for a run still inside its date range. */
  refreshPriceData: (id: string) =>
    request<PriceDataResponse & { live: boolean }>(`/backtests/${id}/live-refresh`, { method: "POST" }),
  getEquityCurve: (id: string) => request<EquityPoint[]>(`/backtests/${id}/equity-curve`),
  getZigZag: (id: string, dev3: number, dev10: number, dev1 = 0, timeframe = "") =>
    request<ZigZagResponse>(`/backtests/${id}/zigzag?dev_3=${dev3}&dev_10=${dev10}&dev_1=${dev1}${timeframe ? `&timeframe=${timeframe}` : ""}`,
      // 1m over two weeks takes ~40 s (2026-12-20), past the 30 s default.
      { timeoutMs: LONG_TIMEOUT_MS }),
  /** Sir's CVD divergence clusters, as each was seen when it completed. */
  getCvdClusters: (id: string, dev3: number, dev10: number) =>
    request<CvdClusterResponse>(`/backtests/${id}/cvd-clusters?dev_3=${dev3}&dev_10=${dev10}`, { timeoutMs: LONG_TIMEOUT_MS }),
  getKeyLevels: (id: string) => request<KeyLevel[]>(`/backtests/${id}/key-levels`, { timeoutMs: LONG_TIMEOUT_MS }),
  getTimeframeTrend: (id: string, dev3: number, dev10: number) =>
    request<Record<string, TrendSeries>>(`/backtests/${id}/timeframe-trend?dev_3=${dev3}&dev_10=${dev10}`, { timeoutMs: LONG_TIMEOUT_MS }),
  // Elliott Wave. The three params are the pivot ladder's D-13 values -- the
  // only knobs the backend actually exposes. Defaults intentionally omitted so
  // the server's own defaults apply and the two cannot drift (SRS FR-1e.4).
  getElliottWave: (id: string, opts?: { thetaBase?: number; ratio?: number; scales?: number }) => {
    const q = new URLSearchParams()
    if (opts?.thetaBase !== undefined) q.set("theta_base", String(opts.thetaBase))
    if (opts?.ratio !== undefined) q.set("ratio", String(opts.ratio))
    if (opts?.scales !== undefined) q.set("scales", String(opts.scales))
    const qs = q.toString()
    return request<ElliottWaveResponse>(`/backtests/${id}/elliott-wave${qs ? `?${qs}` : ""}`)
  },
  getWinLoss: (id: string) => request<WinLoss>(`/backtests/${id}/win-loss`),
  getCandlestickPatterns: (id: string, minConfidence = 70) =>
    request<CandlestickPatternRecord[]>(`/backtests/${id}/candlestick-patterns?min_confidence=${minConfidence}`),
  getChartPatterns: (id: string) =>
    request<ChartPatternRecord[]>(`/backtests/${id}/chart-patterns`),
  getMonthlyReturns: (id: string) =>
    request<MonthlyReturns>(`/backtests/${id}/monthly-returns`),
  /** `chart`: the price chart's current settings, so the report is drawn the same way.
   *  `tzOffset`: the sidebar's "Times in" zone, so the report's clock is the chart's. */
  reportUrl: (id: string, format: string = "html", chart?: ChartExportSettings, tzOffset = 0) =>
    `${BASE}/backtests/${id}/report?format=${format}`
    + (chart ? `&chart=${encodeURIComponent(JSON.stringify(chart))}` : "")
    + (tzOffset ? `&tz_offset=${tzOffset}` : ""),
  /** `chart`: the app's session hours and swing settings, and "Times in" zone, so the
   *  file's VWAP, swing points and clock are the chart's (null session = 24 hours). */
  dataExportUrl: (params: { symbol: string; timeframe: string; start: string; end: string; dataSource: string; format: string },
                  chart?: { sessionStart: string | null; sessionEnd: string | null; dev3: number; dev10: number; tzOffset: number;
                            /** The EMA Cluster gear (2026-12-03): zone basis and this timeframe's delta. */
                            emaBy?: "atr" | "points"; emaDelta?: number }) =>
    `${BASE}/data/export?symbol=${params.symbol}&timeframe=${params.timeframe}&start=${params.start}&end=${params.end}&data_source=${params.dataSource}&format=${params.format}`
    + (chart ? (chart.sessionStart ? `&session_start=${chart.sessionStart}&session_end=${chart.sessionEnd}` : "")
      + `&dev_3=${chart.dev3 / 100}&dev_10=${chart.dev10 / 100}&tz_offset=${chart.tzOffset}`
      + (chart.emaBy ? `&ema_by=${chart.emaBy}` : "") + (chart.emaDelta ? `&ema_delta=${chart.emaDelta}` : "") : ""),

  createReplay: (req: ReplayCreateRequest) =>
    request<ReplayCreateResponse>("/replay", {
      method: "POST", body: JSON.stringify(req), timeoutMs: LONG_TIMEOUT_MS,
    }),
  replayWsUrl: (id: string) => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:"
    return `${proto}//${window.location.host}${BASE}/replay/ws/${id}`
  },

  schwabStatus: () => request<SchwabStatus>("/schwab/status"),
  schwabAuthUrl: () => request<{ auth_url: string }>("/schwab/auth-url"),
  schwabCompleteAuth: (redirect_url: string) =>
    request<SchwabStatus>("/schwab/complete-auth", { method: "POST", body: JSON.stringify({ redirect_url }) }),

  // A sweep runs one backtest per combination; it is the slowest call here.
  // ── the account's own saved configurations ────────────────────────────────
  // Every one of these is scoped server-side by the session's user id; there is
  // no parameter here that names an account.
  listConfigs: () =>
    request<{ name: string; saved_at: string; config: Record<string, unknown> }[]>(
      "/account/configs"),
  saveConfig: (name: string, config: Record<string, unknown>) =>
    request<{ name: string; saved_at: string; config: Record<string, unknown> }>(
      `/account/configs/${encodeURIComponent(name)}`,
      { method: "PUT", body: JSON.stringify({ config }) }),
  deleteConfig: (name: string) =>
    request<{ ok: boolean }>(`/account/configs/${encodeURIComponent(name)}`,
      { method: "DELETE" }),

  // ── settings document and chart templates (upgrade plan, Feature 10) ───────
  // Saving the settings goes through lib/accountSettings.ts, which needs the 409
  // status to tell "changed elsewhere" apart from a failure.
  /** Price alerts the server saw reached, after event `after` (Feature 4). */
  getAlertEvents: (after = 0) => request<AlertEvent[]>(`/alerts/events?after=${after}`),
  getSettings: () =>
    request<{ settings: Record<string, unknown>; version: number; updated_at: string | null }>("/account/settings"),
  listTemplates: () => request<ChartTemplate[]>("/account/templates"),
  saveTemplate: (name: string, template: Record<string, unknown>) =>
    request<ChartTemplate>(`/account/templates/${encodeURIComponent(name)}`,
      { method: "PUT", body: JSON.stringify({ template }) }),
  deleteTemplate: (name: string) =>
    request<{ ok: boolean }>(`/account/templates/${encodeURIComponent(name)}`, { method: "DELETE" }),
  setDefaultTemplate: (name: string) =>
    request<{ ok: boolean }>(`/account/templates/${encodeURIComponent(name)}/default`, { method: "POST" }),
  clearDefaultTemplate: () => request<{ ok: boolean }>("/account/templates/default", { method: "DELETE" }),

  runOptimizer: (req: OptimizeRequest) =>
    request<OptimizeResponse>("/optimize", {
      method: "POST", body: JSON.stringify(req), timeoutMs: LONG_TIMEOUT_MS,
    }),

  // ── strategy research (Feature 6) ──────────────────────────────────────
  /** The futures scanner (Feature 7). One request per symbol on the server, 25 at most. */
  runScan: (body: Record<string, unknown>) =>
    request<{ rows: ScanRow[]; scanned_at: string }>("/scan", { method: "POST", body: JSON.stringify(body), timeoutMs: LONG_TIMEOUT_MS }),
  listBacktests: () => request<RunSummary[]>("/backtests"),
  // -- economic calendar (Feature 8) --
  calendar: (start: string, end: string, impact?: string) =>
    request<{ events: EconEvent[]; sources: Record<string, { ok: boolean; events: number; fetched_at: string; error: string | null }> }>(
      `/calendar?start=${start}&end=${end}${impact ? `&impact=${impact}` : ""}`),
  addCalendarEvent: (body: { title: string; at: string; impact: string; note?: string }) =>
    request<{ uid: string }>("/calendar", { method: "POST", body: JSON.stringify(body) }),
  deleteCalendarEvent: (uid: string) =>
    request<{ ok: boolean }>(`/calendar/${encodeURIComponent(uid)}`, { method: "DELETE" }),
  monteCarlo: (id: string, body: { runs: number; seed?: number; loss_threshold?: number }) =>
    request<MonteCarloResult>(`/backtests/${id}/monte-carlo`, { method: "POST", body: JSON.stringify(body) }),
  startWalkForward: (req: OptimizeRequest & { folds: number; train_blocks: number }) =>
    request<{ job_id: string }>("/research/walk-forward", { method: "POST", body: JSON.stringify(req) }),
  researchJob: (id: string) => request<ResearchJob>(`/research/jobs/${id}`),
  cancelResearchJob: (id: string) => request<ResearchJob>(`/research/jobs/${id}`, { method: "DELETE" }),
}

/** A named chart setup saved on the server (Save menu -> Templates). */
export interface ChartTemplate {
  name: string
  saved_at: string
  is_default: boolean
  template: Record<string, unknown>
}
