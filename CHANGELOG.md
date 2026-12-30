# Changelog

Format loosely follows [Keep a Changelog](https://keepachangelog.com/);
versioning follows [Semantic Versioning](https://semver.org/). Entries
before v1.0.0 summarize development milestones rather than individual
commits — this is the first release with a formal changelog process.

## [Unreleased]

### Added

- **One screen, 2026-12-30.** A new study set: Focus view, every study, and the All timeframes table at the top of Chart
  Values, so a 1m chart fits one screenshot. The table now covers 12 timeframes (Macro, Meso, Micro) with StochRSI %D and
  MFI beside EMA, RSI 13, VWAP and the last swing, and counts how many of each group say buy or sell.
- **40-minute timeframe, 2026-12-26.** 40m is offered between 35m and 45m in Backtest, the chart, Export Data and Market
  Grid (sir's 12-timeframe study uses it). Like 35m it has no fixed day count, so choosing it leaves the date range alone.
- **Smart Money Concepts: six more on the chart, 2026-12-26.** Buy-side / sell-side liquidity (BSL / SSL) above every
  10 Leg high and equal high and below every low, the 3 nearest untaken on each side, and every **sweep** (a wick
  through that closed back) named where it happened; **inverse FVG** (a gap a candle closed through, working the
  other way); **CISD** (the first close back through the open of the run into a 10 Leg point); **POI** (the open
  order block or gap nearest price in the half of the range it should hold from); the **Asia, London and New York**
  kill zones on New York time whatever zone the chart shows; and **Power of 3** (Accumulation = the Asia range,
  Manipulation, Distribution). Each has its own switch and ⓘ; sessions and Power of 3 show on 1 hour and below.

### Changed

- **Small swings show the change of character, 2026-12-30.** After a 10 Leg LL, a 3 or 1 Leg high whose candle closes above
  the high that fall began from is HH, even while it is under the last 10 Leg high; the mirror after a HH is LL. The
  10 Leg tags, the numbers, the lines and the CVD Cluster checklist are unchanged.
- **HH / HL / LH / LL against the last big swing, by the close, 2026-12-30.** Every 10, 3 and 1 Leg point is compared
  with the last 10 Leg high or low instead of the last point of its own size. A candle must close past it for HH or LL;
  only a wick past it is LH or HL, unless a candle then closes past it before the last low (for a high) or high (for a low) breaks. The numbers and lines are unchanged. The CVD Cluster checklist reads the same tags.
- **Order block = the last opposite candle, 2026-12-26.** The block before a break up is the last down candle before
  the move (up candle before a break down), not simply the lowest candle; a block whose candle before it is bigger
  is not drawn.

### Added

- **Smart Money Concepts, 2026-12-22.** A new study read off the swing count: the 10 Leg gives the swing structure
  (solid BOS / CHoCH), the 3 Leg the internal one (dashed), with order blocks, fair value gaps, equal highs / lows and
  the premium, equilibrium and discount zones. Off by default; its settings and About tab are like every study's.
- **Volume Profile types, 2026-12-22.** Sessions also offers Visible range (the candles on screen), Fixed range
  (between two times) and Auto anchored (from the newest session or week, the highest high, the lowest low or the
  highest volume). Chart Values shows the newest profile's POC, VAH and VAL for every type; it said N/A for days
  and weeks. The exported report draws these three as the whole chart.

- **Indicators library, 2026-12-20.** A new Indicators button beside Settings opens
  a TradingView-style window: search (names and descriptions), categories on the
  left, sub-tab pills, and one row per study with its switch, a short description
  and a gear that opens that study's settings page. The Composite is left off the
  list (it stays on the chart), and there are no Personal or Strategies groups.

- **Study windows, 2026-12-20.** The library's gear opens that one study in its own
  TradingView-style window (name, Inputs / Style / Visibility, Defaults / Cancel / Ok);
  Ok applies and closes, Cancel closes.
- **VWAP, TradingView's settings.** Hide VWAP on 1D or above, Offset, Bands Calculation
  Mode (Standard Deviation or Percentage), Background fill between bands, Precision,
  Labels on price scale, Values in status line. Anchor stays Session and source HLC3,
  the engine's own. Defaults draw the chart as before.
- **RSI(2) / RSI(13), TradingView's settings.** Source, Calculate Divergence (pivots 5
  bars each side, previous pivot 5 to 60 bars back, regular only), Smoothing (None, SMA,
  SMA + Bollinger Bands, EMA, SMMA, WMA, VWMA) with Length and BB StdDev, MA and band
  colours, Precision. All off by default.

- **Volume Profile, TradingView's layout.** Inputs: Sessions (whole chart / each day /
  each week), Day starts (midnight or the 18:00 ET Globex open, so a session is no
  longer cut at midnight), Multiplier, Profiles, Volume (Total, Up/Down, Delta),
  Value Area Volume, Rows Layout and Row Size, Extend POC / VAH / VAL Right, Save as
  default. Style: Show, Values, Width (% of the box), Placement, Opacity, Up / Down /
  Value Area colours, the level lines, Labels on price scale, Inputs in status line,
  price scale on the left. Its Visibility tab now hides it on the chosen timeframes.
  Up/Down splits each row by whether the candle closed at or above its open. The new
  options draw on the chart only; the exported report keeps the profile it drew before.

- **Volume Profile: Developing POC, Developing VA, Histogram Box.** Step lines showing
  where each profile's POC and value area stood at every candle (they end exactly on
  the finished profile's levels), and an outline round each session profile. Off by default.

- **Footprint, 2026-12-21.** Settings > Order Flow > Footprint draws every candle as
  numbers: sellers on the left, buyers on the right, at each price. The candle bodies
  are hidden while it is on. Rows merge so the numbers stay readable. A cell is coloured when one side is at least
  3 times the other, one row diagonally; a white box marks the busiest price. Built from
  the run's 1-minute bars, so on 1m every row of a candle holds the same numbers.

### Changed

- **CVD Divergence, 2026-12-21.** The price stands in a box above each point, where the
  divergence starts and where it ends. Its name is below the graph, with an arrow out of
  the foot of the bar, and "(Strong)" in brackets.
- **Composite, 2026-12-21.** The bands over the candles are gone. Macro, Meso, Micro and Global
  are a dotted line each at their POC, across the session on screen, ending in a box right of
  the price scale with the name and price; one off the screen waits at the edge with an arrow.
  Every number is still in Chart Values.
- **Composite settings, 2026-12-21.** A tab each for Macro, Meso, Micro, Global and Zones
  besides Style and Visibility, the standard formulas behind an ⓘ. A group has its
  show switch, its timeframes and its average (equal or by volume); Global its 50 / 35 / 15
  or all timeframes; Zones sir's c. Rows (48) and value area (70%) are the Composite's own
  and no longer follow the Volume Profile's settings. Style sets the colours
  and opacity. The Composite is back in the Indicators list.
- **One time zone everywhere, 2026-12-22.** With the chart on Central, Mountain or Pacific the tabs under it
  (Trade Log, Positions, Orders, Order History, Equity Curve, Balance, Journal, patterns, Elliott Wave) and the
  Scanner still read Eastern. They now follow the chart's zone.
- **Economic events back to 2008, 2026-12-22.** CPI, jobs, PPI, GDP, PCE, Fed statements and the medium
  releases of 2008-2024 (1,880), each checked against the volume in its minute. Old charts now show their
  news, and the CVD Cluster takes no trade around it on those years too.
- **CVD Divergences tab faster, 2026-12-21.** The CVD Cluster and the Market Grid no longer work out
  3 Leg points they never read: 27 s became 4 s on 19 Oct 2022, with the same clusters.
- **3 Leg lines, 2026-12-21.** In a chart's open last leg, two falls (or rises) with a higher bounce
  between them are no longer joined into one 3 Leg line: the five-wave rule is judged on the waves
  themselves, not on lines already joined (3 Jul 2008 10m; 15-year check).
- **Settings and information apart, 2026-12-21.** Inputs, Style and Visibility hold only what can
  be changed; a new About tab in every study's window, Market Grid's too, holds what the study is
  and each value with an ⓘ: its meaning and its formula. The nine studies with nothing to set
  open from an ⓘ in the Indicators list instead of a gear. The Composite keeps its own tabs.
- **Vite 8.3.8, 2026-12-21.** Security update of the development server (Dependabot alert 638,
  fixed from 8.3.7); held to 8.3.x.
- **A formula for every value, 2026-12-21.** Each study's settings list its values, each with
  an ⓘ of its own holding the standard formula (Macro POC, Macro VAH and Macro VAL are three);
  a changed length, level or timeframe changes the text at once. The studies that had no
  settings (EMA ribbon, Key levels, All timeframes, Trade boxes, Swing tags, labels and
  levels, CVD Cluster, Parameter checklist) now open a window with theirs.
- **Footprint opens readable, 2026-12-21.** Switching it on zooms to where the numbers fit;
  zoomed out past that, the ordinary candles return with a note instead of empty boxes.
- **Labels no longer cover each other, 2026-12-21.** Every label is measured after a draw
  and moved clear of the others and of the swing numbers; its arrow follows it. A price
  line's name slides along its own line. Order-flow notes with no room wait for a closer zoom.
- **Volume Delta labels** are on one line ("Buyers 86%") and in their bar's own colour.
- **Swing count on 1m** may take up to the long time limit; it stopped at 30 seconds
  with "server not reachable".
- **Every study window in the same tabs.** Swing count, Composite, Economic events and
  Volume now use Inputs / Style / Visibility with Defaults / Cancel / Ok, like the rest;
  changes wait for Ok.
- **Study windows fit the screen.** A long page (Volume Profile) scrolls inside the window;
  Ok and Cancel were pushed off the bottom of a short screen.
- **Chart settings grid lines.** Now one list (Vert and horz, Vert only, Horz only,
  None) with separate vertical and horizontal colours. A grid switched off before
  this still loads as off.

- **CVD Cluster, 2026-12-17.** Settings > Order Flow > CVD Cluster marks a Buy or
  Sell where CVD divergence agrees on 1h or 30m, and on 15m, 5m and 1m, between
  10 Leg points, with its score of 12. CVD is counted once a day from 5 PM CT for
  it. Judged on closed candles at each minute, so a mark never disappears later.
  The CVD Divergences tab lists every cluster; a live chart updates on each new candle.
  Redrawn 2026-12-18: solid BUY / SELL tags, ENTRY and EXIT on the candles, an
  EMA 9 / 20 / 50 ribbon and a Cluster CVD row with Delta bars and the divergence
  line. Every number is in the panel beside the chart, now named Chart Values.
- **Entry, stop and exit on a CVD cluster, 2026-12-18.** Enter once a minute closes
  beyond the last swing point and 8 of 9 parameters agree; stop 6 points past the
  cluster's low / high; exit at 5 points of profit, the stop or the day's end (sir, 18 Dec:
  the change-of-character exit of his first answers replaced by the 5-point target).
  Chart Values lists every parameter with YES or NO, as a table with its own
  switch at the top of the panel and in Settings.
- **New chart designs, 2026-12-18**, each with its own switch in Settings: key levels
  (previous day, week open, overnight), a table of five timeframes, an EMA ribbon,
  trade boxes, a box per CVD session and a gold / red CVD. RSI fills the area past
  its levels. The swing volume profile and the "New designs" set were removed.
- **CVD Cluster redesigned, 2026-12-18**, after the user's chosen pictures: the two
  divergence points ringed with a BUY / SELL score tag; the trade drawn as a position
  box (stop zone, move zone, Entry / SL / Exit tags); the Cluster CVD row ringed with
  its CVD values and a BEAR / BULL score tag. Chart Values shows a SIGNAL box (state,
  last signal, setup, swing broken, entry, stop, exit, move, best move) and a striped
  CVD CLUSTER box (delta, CVD value and slope, last divergence, CVD at the two points,
  score per timeframe, total clusters). The parameter checklist shows a tick or a
  cross per parameter and how many agree as dots.
- **Study settings in TradingView's layout, 2026-12-18**, for EMA 9 / 20 / 50, VWAP, RSI(2),
  RSI(13), StochRSI, MFI, Volume Delta, CVD, CVD Divergence and EMA Cluster. EMA 9 / 20 / 50 have
  an Inputs tab (length, source, offset), a Style tab (colour, opacity, thickness, line
  style, precision, label on the price scale, value in the status line) and a
  Visibility tab (on or off per minutes, hours, days, weeks and months, each from a
  lowest to a highest count). Changes wait for Ok; Cancel drops them; Defaults puts
  the study's own values back. At the defaults the lines are exactly as before.
  Every other study keeps its own fields, split into Inputs and Style, with the same
  Visibility tab (Market Grid shows no Visibility tab: it has no chart timeframe).
- **Chart settings in TradingView's window, 2026-12-18** (the Style button): Symbol
  (body colours, borders and wick, chart type, precision, extended-hours shading,
  compare), Status line (title, chart values, bar change), Scales and lines (last
  price line, high and low), Canvas (background, grid lines, crosshair, scale text,
  right margin) and Events (economic events). Template / Cancel / Ok; nothing changes
  until Ok. Replaces the small Style panel.
- **A clean chart with the CVD Cluster, 2026-12-18:** while it is on, the strategy's own trade
  marks (green ▲, red ▼, ✖) are not drawn, only the cluster's Entry and Exit; the Trade Log and
  Trade boxes keep every trade.
- **A trading platform's look, not an "AI-made" one, 2026-12-18:** the neon run dial and its
  "Backtest Console" are gone: before a run, an empty area with the setup in one line and one
  Run Backtest button; while running, grey placeholders and a thin progress line at the top
  (and only that line over a chart being re-run). Buttons flat (one solid blue action, grey keys
  with a thin border), no cut corners, capitals or glow; selected pills a lighter grey; no
  pulsing cards. Numbers in one clean sans with even digits (was Times New Roman). Headings in
  plain words ("Total Return", "Watchlist", "Chart Values"). Section tabs with a line icon in
  each tab's own colour instead of filled tiles. The sidebar without numbered 1-6 circles. No
  tagline under the logo.
  The KPI row is one flat strip, as TradingView's Strategy Tester (label over value, thin
  dividers, no icons or cards). The page ground is plain (no grid or haze) and panels are flat
  (no glass, lit edge or deep shadow). Market Grid: plain panels without numbered badges, grey
  field labels, a plain period read-out, the chosen session in blue instead of a lit teal card.
- **CVD Cluster on live data, 2026-12-18:** tags close together step apart; the CVD tag near the
  right edge reads leftwards; stepping to a cluster also frames its trade; the Entry and
  Exit / Now tags sit on opposite sides of their lines.
### Fixed
- **Strategy Optimizer and Walk-forward, 2026-12-23.** Each day runs over the chosen session, as a backtest does
  (Globex opens 6 PM the evening before). They ran midnight to 23:59, so every ranked row differed from the
  backtest of the same settings.
- **PDF and Word exports, 2026-12-22.** An empty cell is blank; it printed `None`, `NaT` or `nan`.
- **Dollar amounts, 2026-12-22.** A loss reads `-$758` everywhere; the reports, the Trade Log, the chart's hovers,
  the Average Loss cards, the Market Grid's P&L and Paper Trading wrote `$-758`.
- **Dependencies, 2026-12-22.** probe-image-size 7.5.0 (Plotly's; one high, two low advisories) and parse5 8.1.1
  (jsdom's, tests only); npm audit reports none.
- **CVD Cluster after a pause in trading, 2026-12-22.** A candle closes by the clock even when no trades come: the cluster
  stood a minute late after a pause (4 Sep 2008: 16:31, not 16:30, after the old 16:15-16:30 break; today 17:00-18:00).
- **Export Data volume, 2026-12-22.** A large volume is exported whole: rounded to the cent while still float32,
  801,119 contracts read 801,119.06 (1h, 8 Jan 2008).
- **Export Data and Export Report, 2026-12-22.** When the server refuses (no candles on those days, an expired run),
  the page says why; the download used to save the error as a file named export.json.
- **Live Delta and CVD, 2026-12-22.** On a live chart of 3m and up, each new candle's Delta was estimated from
  the whole candle instead of added up from its minutes, so Delta and CVD differed from the same chart loaded
  afresh (-3,777 against -351 on /ES, 21 Dec 15:10). With RTH hours the minutes are now cut to the session before
  the candles are built, as on a fresh load.
- **Live chart after a server restart, 2026-12-22.** With the page left open, the EMAs, RSI, StochRSI, MFI and ATR
  started again from the chart's first candle; they keep their earlier candles now.
- **Volume Profile, Each week, 2026-12-22.** A week runs from Sunday's evening open to Friday, on the chart and in
  the exported report; it was cut between Wednesday and Thursday.
- **Price alerts, 2026-12-22.** The header's bell opens the list of alerts, each with its own remove; it did
  nothing with none set. A new alert shows in the side panel at once, and a removed one leaves the chart at once.
- **Study settings Ok / Cancel (2026-12-18):** always clickable, as TradingView's; after Ok the
  greyed button dropped the focus out of the window and Escape no longer closed it.
- **Light theme, Chart Values (2026-12-18):** Open / High / Low / Close, Range and POC were white on
  white; they read dark now. The CVD Cluster's rings take the theme's ink, so they show on light too.

- **Swing count, 2026-12-16.** A pullback never protected by a close moves to its
  leg's real high / low, and a swing closed through its held level at the chart's
  end shows as ended. A wiggle beside a point no longer hides the next 3 Leg dip.
- **Swing count, from the check of every trading day since 2008.** An even point
  closed through before the next odd point was confirmed is no point; two points
  less than a 10 Leg move apart are no turn; a swing closed through after its
  newest point, or by that point's own candle, shows as ended; waves after a
  merged 3 Leg line in the open last leg keep their numbers. The swing also ends
  when a candle closes through its held point before the next odd point comes, and
  a 3 Leg wave on the chart's last candles needs its confirming close. CVD restarts
  at midnight when a Globex day's data starts late.
- **Studies.** EMA, RSI, StochRSI, MFI and ATR use the 250 candles before the
  chart; VWAP uses each candle's minute-built price, and its session follows the
  candle's last minute; a 4h RTH chart over a weekend keeps its VWAP; a price on a
  Volume Profile row's edge goes into the row above, on the server as in the
  browser; StochRSI is empty while price stands still; Composite and CVD sessions
  follow the candle that holds the open.
- **One value everywhere.** Scanner, alerts, Replay and Export Data build their
  candles and history as the chart does.
- **Backtest totals.** A trade closed at the end of the run pays commission;
  Sharpe and Sortino are annualised per candle of the timeframe.
- **Patterns.** Morning / Evening Star need a middle body under half the first.
- **Data.** Large CSV files are read from the date asked for, not from line one.

### Removed

- **Sign-in, 2026-10-16.** The app now opens straight from its link; every
  request runs as one workspace account (`db.users.workspace_user` — the owner
  account when there is one, so Schwab live data keeps working). Removed: the
  sign-in and sign-up pages, login, logout, registration, password reset,
  username reminder, email and phone verification, code sign-in, data export,
  account deletion over HTTP, Google / GitHub / LinkedIn / X sign-in, the
  Turnstile CAPTCHA, the login throttles, and the account-settings screen.
  Seventeen API routes went (52 → 35); `/api/auth/me` and `/api/auth/onboarded`
  remain. `api/oauth.py`, `api/captcha.py`, `api/sms.py`, `api/verification.py`
  and `api/routers/oauth.py` are deleted, as is the `argon2-cffi` dependency.
  The deploy no longer passes the OAuth, mail, SMS or CAPTCHA secrets to the
  container. **Kept:** the cross-origin refusal on every state-changing request
  and on the replay WebSocket, per-account isolation in the data layer, and the
  `is_owner` Schwab entitlement. The `sessions` and `oauth_*` tables remain in
  the schema, unused. **Access is now controlled by who can reach the URL.**
- The entire Elliott Wave analysis engine (`src/analysis/elliott_wave.py`,
  `wave_analysis.py`, `wave_numbering.py`, `diagonal_waves.py`,
  `recursive_structure.py`, `structure_classification.py`,
  `complex_corrections.py`, `corrective_waves.py`, `fibonacci.py`),
  its FastAPI endpoint (`api/routers/elliott_wave.py`, `/api/backtests/{id}/elliott-wave`),
  its static-report chart layout (`api/report/wave_layout.py`), its React
  UI (`ElliottWavePanel.tsx`, `ElliottWaveChart.tsx`, `WaveNotesPanel.tsx`,
  the "Elliott Wave" results tab), its independent benchmark (`benchmark/`),
  its expert chart-validation framework (`validation/`), the `elliott`
  production CLI (`cli/`), and its regression suite (`tests/elliott/`).
- `swing_identification.py` is retained (also used by
  `src/backtesting/trade_quality.py`); its docstrings/comments were
  reworded to drop Elliott-specific phrasing.
- The from-scratch replacement Elliott Wave engine that had been built
  after the above removal is itself now removed, in full: the six-layer
  package (`src/analysis/elliott_wave/` — `models.py`, `hierarchy.py`,
  `impulse.py`, `correction.py`, `advanced.py`, `scoring.py`,
  `pipeline.py`), its API surface (`GET /api/backtests/{id}/elliott-wave`,
  `api/serializers.py::elliott_wave_to_records()`, the `show_elliott_wave`
  / `ew_beam_width` / `ew_max_depth` report query parameters and the
  matching `generate_html_report()` / `_candlestick_chart()` parameters,
  `api/report/report.py::_add_elliott_wave_overlay()`), its React UI (the
  `🌊 Elliott Wave` results tab, `ElliottWaveChart.tsx`, `api.getElliottWave()`,
  and the `ElliottWaveResponse` / `ElliottWaveStructure` / `ScoringEvidence` /
  `TargetZoneRecord` TypeScript interfaces), its 196-test suite
  (`tests/test_elliott_wave_*.py`, 7 files), and its design documentation
  (`docs/ELLIOTT_WAVE.md`, `docs/ELLIOTT_WAVE.md`,
  `docs/ELLIOTT_WAVE_V1_RELEASE.md`). No replacement was built.
- Dead `COPY cli/ benchmark/ validation/` lines dropped from the
  `Dockerfile` — all three directories were Elliott-only and had already
  been deleted, so the image build referenced paths that no longer existed.
- `src/analysis/swing_identification.py`, `src/analysis/zigzag.py`, the
  Swing (10-Leg) / 3-Leg Deviation overlay, and
  `tests/test_swing_zigzag_regression.py` are all untouched by this
  removal — the Elliott engine consumed `identify_swings()`/`atr()`, it
  never owned them.

## [1.0.0] — Version 1.0 Gold

Full production release audit: repository/code-quality audit, packaging
(`pyproject.toml`, corrected dependency list), FastAPI audit (added
`/api/version`, fixed a Schwab-availability bug, added CORS), the
`elliott` production CLI, Docker deployment assets, GitHub Actions CI/CD,
a full documentation set, a performance audit, and a security audit. Full
detail: [docs/RELEASE.md](docs/RELEASE.md#audit).

### Added
- `pyproject.toml`, corrected `requirements.txt`, `.env.example`
- `elliott` CLI (`cli/`): analyze, benchmark, validate, export, version, config
- `Dockerfile`, `web/Dockerfile`, `web/nginx.conf`, `docker-compose.yml`, `.dockerignore`
- `.github/workflows/ci.yml`
- `GET /api/version`; CORS middleware (`AUTOTRADER_CORS_ORIGINS`)
- Full `docs/` set, `CHANGELOG.md`, `LICENSE`, `CONTRIBUTING.md`

### Fixed
- `requirements.txt` missing `fastapi`/`uvicorn`/`pydantic`/`openpyxl`/`reportlab`/`python-docx`
- Stale `streamlit`/`scipy` dependencies removed (zero remaining imports)
- `Pillow` pinned to `>=12.3.0` (8 known CVEs in the transitively-installed 12.2.0)
- `/api/data-sources` unconditionally reported Schwab as available (no-op check)
- 24 unused imports removed (outside the Elliott engine and vendored Schwab client)

## Elliott Wave engine development (pre-1.0.0)

- **Independent industry benchmark, gold-standard expansion** — grew the
  benchmark from 13 to 473 cases (104 synthetic archetype variants + 369
  real-market robustness cases across 5 symbols × 5 timeframes), a
  five-way disagreement taxonomy, 95% confidence intervals, Cohen's Kappa,
  and a 100%-reproducible determinism harness.
- **Independent industry benchmark** — first version: 13 textbook
  archetype cases, rule-level comparison against an open-source
  TradingView Pine script, an honest access-status audit of every
  requested reference source (MotiveWave/ELWAVE/ElliottWaveForecast/Neely
  confirmed inaccessible, documented rather than faked).
- **Expert chart validation framework** — SQLite-backed review pipeline,
  369 real charts (ES/NQ/SPY/GC/CL × 5m/15m/1h/4h/1d), scorecards, exports,
  dashboards.
- **Production regression & validation suite** — 56 pytest tests across
  `tests/elliott/`: canonical cases per pattern type, prior-bugfix
  regressions, performance bounds, determinism, API regression.
- **Diagonal detection — production-quality pass** — forward-context
  leading/ending position classification replacing a heuristic measured at
  2.5% real-world agreement.
- **Leading & ending diagonal detection**.
- **Triangle & complex correction integration — calibration pass** —
  evidence-driven recalibration of corrective-completion scoring bonuses
  (triangle bonus lowered from 0.9 to 0.55 based on measured win-rate
  across 15 dataset/timeframe combinations).
- **Triangle & complex correction detection** — `detect_triangle`,
  `find_combinations` (WXY/WXYXZ), `find_triangle_candidates`.
- **Recursive structural subdivision engine — production-quality pass** —
  LRU cache tuning based on measured working-set size; recursion into all
  qualifying sub-windows, not just the largest.
- **Recursive structural subdivision engine** — generic, detector-agnostic
  recursive verification with explicit UNKNOWN on any miss.
- **Unified structure classification** — `classify_structure_detailed`
  scores impulse/correction/triangle/complex-correction/diagonal
  hypotheses together per swing position, replacing separate per-pattern
  silos.
- **Core Elliott Wave engine** — swing identification, impulse validation
  (three hard rules), Fibonacci confidence scoring, zigzag/flat correction
  classification.

## Platform (pre-1.0.0, undated)

- FastAPI + React/TypeScript platform built out (`api/`, `web/`) alongside
  the original Streamlit UI.
- Streamlit UI fully retired (2026-07-15); FastAPI + React became the sole
  application. `ui/report.py` and `ui/components/charts.py` survived the
  migration (no Streamlit dependency) as `api/report/report.py` and
  `api/report/charts.py`.
- Backtesting engine, replay engine, paper broker, four built-in
  strategies (MA Crossover, RSI Mean Reversion, Breakout, RSI Divergence).
- Schwab OAuth2 data provider; Rithmic historical/live data provider
  (stub broker, not wired to live trading).
