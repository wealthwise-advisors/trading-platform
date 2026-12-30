<div align="center">

<img src="docs/assets/brand-banner.png" alt="AutoTrader: Automate, Analyze, Execute, Succeed" width="100%">

### Futures research that charges you for every fill

Read the market · Test the idea bar by bar · Follow the live tape

[![CI](https://img.shields.io/badge/CI-passing-22c55e?style=for-the-badge&logo=githubactions&logoColor=white)](../../actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/tests-3%2C579-22c55e?style=for-the-badge&logo=pytest&logoColor=white)](#-testing--quality)
[![Coverage](https://img.shields.io/badge/coverage-90.4%25-2dd4bf?style=for-the-badge)](#-testing--quality)
[![Python](https://img.shields.io/badge/python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)](#-getting-started)
[![License](https://img.shields.io/badge/license-proprietary-64748b?style=for-the-badge)](LICENSE)

**[🚀 Live app](https://3-218-23-37.sslip.io)** &nbsp;·&nbsp; **[⚡ Quickstart](#-getting-started)** &nbsp;·&nbsp; **[🏗 Architecture](#-architecture)** &nbsp;·&nbsp; **[📈 Charting](docs/CHARTING.md)** &nbsp;·&nbsp; **[🔌 API](#-api-reference)**

</div>

```mermaid
flowchart LR
    A[("Market data")] --> B["Resample<br/>one aggregator"]
    B --> C["Analyze<br/>structure, order flow"]
    C --> D["Strategy<br/>arm, then trigger"]
    D --> E["Paper broker<br/>slippage + commission"]
    E --> F(["Scored, reproducible result"])
```

---

## 👀 Quick Look

The dashboard on real ES data (6 Jan 2025, 5m) — price with the swing count, HH / HL
tags, EMAs and VWAP bands, then RSI(2), StochRSI, RSI(13) and MFI beneath it, all on
one shared time axis and matched to thinkorswim to four decimals.
Entries, exits and every labelled swing are drawn by the same code the backtest scored.

<div align="center">
<img src="docs/assets/analysis-engine.png" alt="The AutoTrader dashboard: backtest metric cards, the ES 5-minute chart with swings F, G and H numbered and tagged HH / HL / LH / LL, EMAs and VWAP bands above RSI(2), StochRSI, RSI(13) and MFI rows, the Data panel, watchlist, market summary and trade statistics" width="100%">
</div>

<br>

<div align="center">

| | | | |
|:---:|:---:|:---:|:---:|
| **3,579** | **90.4%** | **3.12** | **5** |
| tests passing | coverage | Python | strategies |

<sub>Verified by the runners, not typed from memory — see [Testing & Quality](#-testing--quality).</sub>

</div>

---

## 📑 Table of Contents

| Understand | How it works | Work with it |
|---|---|---|
| [Quick Look](#-quick-look) | [Architecture](#-architecture) | [Getting Started](#-getting-started) |
| [About](#-about-the-platform) | [Live Replay](#-live-replay) | [Testing & Quality](#-testing--quality) |
| [Why It Exists](#-why-it-exists) | [Strategy Engine](#-strategy-engine) | [Deployment](#-deployment) |
| [Highlights](#-highlights) | [Backtesting & Execution](#-backtesting--execution) | [Documentation](#-documentation) |

---

## 🎯 About the Platform

Most trading tools tell you what to buy. This one tells you whether you should have believed the last thing that told you what to buy.

**AutoTrader** measures trading ideas. Give it an instrument, a date range and a strategy; it replays the market bar by bar, charges commission and slippage on every fill, and returns a result you can reproduce exactly.

| Read the market | Test the idea | Trust the number |
|---|---|---|
| Elliott Wave structure and swing pivots | Bar-by-bar replay with a paper broker | 3,579 tests |
| Chart and candlestick patterns | Commission per contract | Deterministic runs |
| VWAP bands and Volume Profile | Slippage in ticks | One shared bar aggregator |
| Trending / ranging / volatile regime | Tick-size rounding | Deploys verified against the running commit |

---

## 🧭 Who This Is For

- **Traders checking an idea:** start with the [Quickstart](docs/QUICKSTART.md) on synthetic data (no account needed), then read [Backtesting & Execution](#-backtesting--execution) for what fills cost.
- **Developers:** start with [`src`](src), the whole engine, which imports nothing from `api` or `web`. [Architecture](docs/Design%20Document.md) explains the seams.
- **Going deeper:** [`docs`](docs) holds the [product requirements](docs/PRD.md), [technical requirements](docs/Technical%20Requirements%20Document.md) and [Elliott Wave rules](docs/ELLIOTT_WAVE.md).

---

## 💡 Why It Exists

A backtest is easy to write and very easy to fool yourself with. Four real bugs this codebase hit and fixed shape the platform:

| The bug | The fix |
|---|---|
| **A bar that changes after you have seen it.** A bar polled mid-minute is still moving. | Only closed bars reach the tape. |
| **Two code paths that disagree about a bar.** Duplicated aggregation kept reintroducing shifted bars. | One aggregator, [`resample.py`](src/data/resample.py). |
| **A number that moves when you touch a checkbox.** One 30-minute bar reported two VWAPs. | Each bar builds its own VWAP from the minutes inside it. |
| **A deploy that quietly changes nothing.** | The run fails unless the server reports the expected commit. |

---

## 🔀 What Makes It Different

| Claim | What it means | Enforced in |
|---|---|---|
| **A fill you can defend** | Fills at the *next* bar's open plus slippage, rounded to the tick, never the signal bar's close | [`paper_broker.py`](src/broker/paper_broker.py) |
| **One definition of a bar** | One session-anchored aggregator for historical and live data | [`resample.py`](src/data/resample.py) |
| **A number that stays put** | A session grown bar by bar is byte-identical to one loaded at once | [`tests`](tests) |
| **A deploy that cannot lie** | The running commit must match the pushed one | [`deploy.yml`](.github/workflows/deploy.yml) |

---

## ✨ Highlights

| | |
|---|---|
| 📡 **Live market** | Load today, press Play; new bars land within ~15 seconds of closing |
| 🌊 **Elliott Wave** | Impulses, corrections, diagonals, triangles and combinations, with explicit rules and nested degrees |
| ⏱️ **Seventeen timeframes** | 1m to monthly, 40m included; the fourteen intraday ones replay on one shared market clock |
| 📊 **VWAP** | Volume-weighted per bar, σ bands at any level |
| 💰 **Real costs** | Commission, slippage, tick rounding and per-instrument contract specs |
| 📤 **Exports** | CSV, XLSX, PDF and DOCX, with charts that match the screen |

---

## 📡 Live Replay

```mermaid
sequenceDiagram
    participant S as Schwab
    participant API as Server
    participant UI as Chart
    loop While the run is live
        S->>API: 1-minute bars and quotes
        alt Bar has closed
            API->>UI: Append bar and run strategy
        else Bar still forming
            API->>UI: Hold it back and say so
        end
    end
    Note over API,UI: If the stream drops, poll every 15 s
```

<br>

- **The flagship surface** — loads history, plays it bar by bar, then keeps going
- **Follows the live market** — instead of stopping at the snapshot it loaded
- **The forming bar is withheld** — the tape advances only on a bar that has closed

**What makes it trustworthy rather than merely live**

| Rule | Why |
|---|---|
| **Only closed bars** | A bar polled mid-minute is still moving. Showing it puts a number on screen that changes afterwards — so it waits for the close |
| **Never silent** | The status line always states what is happening: `1 new bar, now at 15:56` · `the newest bar is still forming` · `could not reach the data source`. A quiet screen during an outage looks exactly like a calm market |
| **A pause is respected** | Following keeps the tape at the live edge; it does not drag you back from a bar you paused to study |
| **The gap is named** | *"1 min behind the clock — the current bar is still forming."* And when the gap exceeds what the design accounts for, it says the feed may be delayed instead of reassuring you |

> [!NOTE]
> **Why it looks one bar behind a broker platform.** thinkorswim draws the bar
> *currently forming*; this app draws the last bar that **closed**. Same instant,
> different bar. That is a difference in what is displayed, not a delay — and
> measured against the live feed, a closed bar reaches the tape in **5–16 seconds**.

---

## 🏗 Architecture

```mermaid
flowchart TB
    SRC[("Schwab · CSV · Synthetic")] --> R
    subgraph CORE["src: the engine, no HTTP and no React"]
        R["resample.py"] --> AN["analysis"] --> ST["strategies"] --> BT["backtesting + broker"]
    end
    BT --> API["FastAPI"] --> WEB["React dashboard"]
    BT --> CLI["Scripts and tests"]
```

- **The engine knows nothing about how it is called** — no HTTP, no React, no framework inside [src](src)
- **Same answer from anywhere** — a test, the API and a script all run the identical analysis

<table>
<tr><td valign="top" width="33%">

**Key points**

- Engine does not care where bars come from, or how they arrive
- Single analysis path for all sources
- Deterministic replay with shared clock

</td><td valign="top" width="33%">

**Data flow**

- Sources → Core Engine → Interfaces
- Replay Engine feeds back into Strategies
- Same answer every time

</td><td valign="top" width="33%">

**Design principles**

- One shared aggregator (Resampler)
- Event-driven, modular components
- No HTTP, no React, no framework inside src/

</td></tr>
</table>

---

## 🔄 Project Workflow

How a change actually travels from an idea to the live URL.

<div align="center">
<img src="docs/assets/workflow.svg" alt="A change travels from idea through research, implementation, verification, backtest, pull request and merge to a deploy whose commit is asserted" width="100%">
</div>

<table>
<tr><th width="20%" align="left">Stage</th><th align="left">What has to be true to move on</th></tr>
<tr><td><b>Research</b></td><td>The problem is <i>measured</i>, not assumed. A reported "2-minute lag" was sampled nine times against the live feed before a line of code changed — which showed the provider was not the cause</td></tr>
<tr><td><b>Implement</b></td><td>A test exists that <b>fails against the previous commit</b>. A test that passes either way defends nothing</td></tr>
<tr><td><b>Verify</b></td><td>All Python and web tests, <code>ruff</code>, and <code>npm run build</code> — <i>not</i> <code>tsc --noEmit</code>, which reports success on broken JSX</td></tr>
<tr><td><b>Deploy</b></td><td>The running server is asked which commit it serves. Mismatch fails the run</td></tr>
</table>

---

## 📌 Project Status

<div align="center">

[![CI](https://img.shields.io/badge/CI-passing-22c55e?style=for-the-badge&logo=githubactions&logoColor=white)](../../actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/badge/deploy-live-ff9900?style=for-the-badge&logo=amazonaws&logoColor=white)](../../actions/workflows/deploy.yml)
[![Tests](https://img.shields.io/badge/tests-3%2C579%20passing-22c55e?style=for-the-badge&logo=pytest&logoColor=white)](#-testing--quality)
[![Coverage](https://img.shields.io/badge/coverage-90.4%25-2dd4bf?style=for-the-badge&logo=codecov&logoColor=white)](#-testing--quality)

[![License](https://img.shields.io/badge/license-proprietary-64748b?style=flat-square)](LICENSE)

</div>

<table>
<tr><th width="18%" align="left">Signal</th><th align="left">What it actually measures</th></tr>
<tr><td><b>CI</b></td><td>The workflow's own conclusion on <code>master</code> — lint, type check, unit tests, security audit, frontend tests and a package build</td></tr>
<tr><td><b>Deploy</b></td><td>Live at <a href="https://3-218-23-37.sslip.io">3-218-23-37.sslip.io</a>. The deploy asserts the commit answering on port 80 equals <code>github.sha</code>, so a green tick cannot hide a stale build</td></tr>
<tr><td><b>Tests</b></td><td><b>3,579</b>: 2,621 Python and 958 web. Counted from <code>pytest</code> and <code>vitest</code>, not estimated</td></tr>
<tr><td><b>Coverage</b></td><td>Line coverage of <code>src</code> and <code>api</code>, from the TOTAL row of <code>pytest --cov=src --cov=api</code>. The CI gate is <b>70%</b></td></tr>
<tr><td><b>License</b></td><td>Proprietary — see <a href="LICENSE">LICENSE</a></td></tr>
</table>

---

## 🔍 Market Intelligence

<div align="center">
<img src="docs/assets/elliott-wave.svg" alt="An Elliott Wave impulse drawing itself wave by wave, then the ABC correction, with each rule checked as it completes" width="100%">
</div>

<br>

<table>
<tr><td valign="top" width="50%">

### 🌊 Elliott Wave
[elliott_wave](src/analysis/elliott_wave)

- [`impulse`](src/analysis/elliott_wave/impulse.py) · [`correction`](src/analysis/elliott_wave/correction.py) · [`diagonal`](src/analysis/elliott_wave/diagonal.py)
- [`triangle`](src/analysis/elliott_wave/triangle.py) · [`combination`](src/analysis/elliott_wave/combination.py)
- [`pivots`](src/analysis/elliott_wave/pivots.py) — swing detection feeding the search
- [`hierarchy`](src/analysis/elliott_wave/hierarchy.py) — nesting wave degrees
- [`validation`](src/analysis/elliott_wave/validation.py) — **the rules a count must satisfy**
- [`measurements`](src/analysis/elliott_wave/measurements.py) · [`momentum`](src/analysis/elliott_wave/momentum.py)
- [`pipeline`](src/analysis/elliott_wave/pipeline.py) — the pass that ties it together

</td><td valign="top" width="50%">

### 📐 Price structure
[analysis](src/analysis)

- [`swing_identification`](src/analysis/swing_identification.py) · [`zigzag`](src/analysis/zigzag.py) — the skeleton of a trend
- [`chart_patterns`](src/analysis/chart_patterns.py) — triangles, wedges, head-and-shoulders
- [`candlestick_patterns`](src/analysis/candlestick_patterns.py) — single and multi-bar formations
- [`indicators`](src/analysis/indicators.py) — RSI, StochRSI, MFI, EMA, VWAP bands, Volume Profile, VolumeAvg, Volume Delta, CVD
- [`regime`](src/analysis/regime.py) — trending, ranging or volatile

</td></tr>
</table>

> [!IMPORTANT]
> **`validation` is the module that matters most.** Without it, a pattern search finds
> a "wave count" in any random walk you hand it.

**VWAP the way a broker platform computes it.** Each bar carries its own
volume-weighted price, built from the minutes inside it, rather than `(H+L+C)/3`.
Measured on the same closed 30-minute bar:

| Selection | Source | VWAP |
|---|---|---|
| 30m alone | 30m | 7810.2336 |
| 1m + 30m | 1m | **7809.9279** ← matches the reference platform |

Same bar, two answers, decided by a checkbox — which is exactly the class of
non-determinism the shared aggregator exists to kill.

---

## 🧠 Strategy Engine

- **Five strategies ship**, all behind one interface — [`base_strategy.py`](src/strategies/base_strategy.py)
- **Any of them drops into any run** — the engine never knows which it holds

| | Strategy | The idea |
|---|---|---|
| 🔀 | [**`rsi_divergence`**](src/strategies/rsi_divergence.py) | Price makes a new extreme, RSI does not — momentum failing to confirm |
| ↩️ | [**`rsi_mean_reversion`**](src/strategies/rsi_mean_reversion.py) | Fade an exhausted move back toward the mean |
| 📈 | [**`ma_crossover`**](src/strategies/ma_crossover.py) | Fast and slow moving averages crossing |
| 🚀 | [**`breakout`**](src/strategies/breakout.py) | Range resolution on expanding volume |
| 🎛️ | [**`regime_adaptive`**](src/strategies/regime_adaptive.py) | Switches behaviour on the [regime classifier's](src/analysis/regime.py) reading |

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Watching
    Watching --> Armed: divergence appears
    Armed --> Entered: later close above its bar high
```

<br>

> **Each timeframe gets its own strategy instance and its own paper broker.**
>
> - ➜ **The trigger is the divergence bar's high** — a later *close* above it is the entry
> - ➜ **The divergence only ARMS the setup** — several bars can pass before the trigger is taken
> - ➜ **Strategies are stateful** — a setup armed on one bar is confirmed several bars later
> - ➜ **So one shared instance would corrupt them** — an hourly bar would overwrite the one-minute strategy's pre-conditions and silently change its signals

---

## ⚙️ Backtesting & Execution

```mermaid
sequenceDiagram
    participant M as Bar N
    participant St as Strategy
    participant B as Paper broker
    participant N as Bar N+1
    M->>St: Close
    St->>B: Order
    N->>B: Open
    B->>B: Add slippage, round to tick, charge commission
    B-->>St: Fill, position and P&L
```

- **Fills are charged, not assumed** — commission per contract, slippage in ticks, prices rounded to the instrument's real increment
- **Contract specifications per instrument** — tick size, tick value and point value for ES, NQ, MES, CL and others, so P&L lands in real currency
- **Session-aware** — RTH, Globex (18:00–17:00) or 24-hour, entered in ET, CT, MT or PT and always stored as Eastern, with VWAP anchored to the session open rather than to midnight. Intraday only: a `1d` or `1w` bar already is a session, so it skips the filter and carries no VWAP
- **Studies start warm** — EMA, RSI, StochRSI, MFI and ATR run through the 250 candles before the chart, so its first candle already carries the right value
- **Every commission counts** — a trade closed by the end of the run pays its commission too, and Sharpe and Sortino are annualised for the timeframe used
- **Deterministic** — the same inputs produce the same output every time, which is what makes a rebuilt result comparable to the one it replaced

### ◆ One clock, fourteen timeframes

**➜** `step()` advances one **bar** — and a bar is a different span on every timeframe

**➜** Stepping N engines per tick desynchronises them: after 100 ticks a 1m pane has moved 100 minutes, a 1h pane 100 hours

**➜** So the clock runs in **market time** — one tick advances exactly one base bar

**➜** Every other timeframe steps only when its own bar has **closed**

**➜** Every lane reaches the right edge **together** — that is what *synchronised* means here

**➜** [`multi_replay.py`](src/backtesting/multi_replay.py)

<br>

<div align="center">
<img src="docs/assets/one-clock.svg" alt="One playhead crosses sixty minutes of market time; the 1m lane closes sixty bars, 5m closes twelve, 15m closes four and 1h closes once — and every lane reaches the right edge together" width="100%">
</div>

---

## 🗄️ Database

**SQLite** — one file, no server, no port, no password, no monthly bill.

<table>
<tr><td width="50%" valign="top">

**◆ In SQL**

**➜** Every scalar metric

**➜** One row per trade

**➜** 6 indexes — symbol, date, Sharpe, strategy

**➜** Trades cascade on delete

</td><td width="50%" valign="top">

**◆ Beside it, as Parquet**

**➜** Equity curve

**➜** OHLCV frame

**➜** dtypes and `DatetimeIndex` preserved

**➜** Row counts recorded, so truncation shows

</td></tr>
</table>

| | |
|:---|:---|
| **File** | `autotrader.db` — survives restarts and redeploys |
| **Schema** | [`schema.sql`](db/schema.sql) — `backtests`, `trades` |
| **Code** | [db](db/README.md) — routers never see a cursor |
| **Guard** | A test fails the build if a metric has no column |

Query across runs:

```python
store.summaries(symbol="ES", min_sharpe=1.5, since="2026-03-01")
```

> [!NOTE]
> Writes fail soft — a locked file logs and serves from cache. If results stop
> surviving restarts, grep for `could not persist backtest`.

---

## 📊 Dashboard

A React 19 single-page application over the FastAPI backend.

| Page | What it does |
|---|---|
| 📈 [**Chart**](web/src/components/charts) | Live candles, studies, drawing tools, all-panel hover readout — see [Charting](#-charting) |
| 🔲 [**Multi-chart**](web/src/features/backtest/MultiChartGrid.tsx) | Four timeframes side by side, each live |
| ⚡ [**Live Replay**](web/src/features/replay) | Multi-timeframe grid, consolidated tape, playback controls, live following |
| 📉 [**Backtest**](web/src/features/backtest) | Configure, run and read a scored result |
| 📤 [**Export Data**](web/src/features/export) | Bars with every chart study (VWAP and all 8 band levels 0.5σ–5σ, EMA 9/20/50, RSI(2), StochRSI, RSI(13), MFI, VolumeAvg, buyers/sellers), the swing count (10 Leg / 3 Leg numbers and HH/HL tags), and Volume Profile levels (POC, VAH, VAL) for the whole range and each day. Uses the sidebar's session, swing settings and time zone. CSV, PDF, Word, or a styled dark Excel workbook in the chart's colours (Price & Studies, Swing Points, Levels, Key) |

- **Charts** — candles with VWAP, deviation bands, volume profile and wave overlays
- **Deviation colouring** — band values grouped by whole number, with disjoint palettes for upper and lower so the two can never be confused
- **Logic lives in [`lib`](web/src/lib)** — most of the web suite runs without a DOM

---

## 📈 Charting

A thinkorswim-style chart, verified against thinkorswim's own values.

| Area | What you get |
|---|---|
| **Studies** | EMA 9 / 20 / 50 (each switchable) and EMA Cluster, VWAP bands, Key levels, Smart Money Concepts (BOS / CHoCH, CISD, order blocks, fair value gaps and inverse gaps, buy-side / sell-side liquidity and sweeps, points of interest, Asia / London / New York kill zones, Power of 3 from the swing count), Volume Profile and Composite, RSI, StochRSI, MFI, VolumeAvg; every value has its meaning and formula behind an ⓘ in the About tab |
| **Swings** | 10 / 3 / 1 Leg counts with HH / HL / LH / LL against the last 10 Leg high or low, by the candle close (small swings also at the change of character), Volume Breakeven, 50% Equilibrium, Buyer Control |
| **Order flow** | Volume Delta, Footprint (sellers and buyers at each price inside every candle), CVD, CVD Divergence (the price at both points, the name below the graph) and CVD Cluster (divergence on 1h or 30m, and 15m, 5m and 1m together, with entry, stop and exit drawn as a position box, a signal box and a CVD box in Chart Values), built from 1-minute candles |
| **Elliott Wave** | Patterns explained in plain words, with their Fibonacci ratios |
| **Settings** | TradingView's layout: each study with Inputs, Style and Visibility tabs; a Chart settings window with Symbol, Status line, Scales and lines, Canvas and Events |
| **Indicators** | TradingView-style library: search, categories (Trend, Momentum, Volatility, Volume, Order Flow, Structure & Swings, Levels & Sessions, Trades), sub-tabs, a switch per study and a gear that opens the study in its own TradingView-style window |
| **Volume Profile settings** | TradingView's layout: whole chart, each day (from the Globex open), each week, the visible range, a fixed range or auto anchored, Total / Up-Down / Delta volume, extend POC / VAH / VAL, developing POC / VA, histogram box, values, width, placement, colours |
| **VWAP / RSI settings** | TradingView's full sets: VWAP offset, % or σ bands, band fill, price labels; RSI source, divergence, smoothing MA + Bollinger Bands, precision |
| **Workflow** | Chart Values panel, candle pinning, measure tool, study sets (One screen: every study and 12 timeframes in one screenshot), templates, drawing tools |
| **Live** | Streaming bars, live strategy signals, server-side price alerts |
| **Beyond the chart** | Market Grid, Scanner, Economic calendar, Research, Paper Trading |

<details>
<summary><b>⌨️ Chart shortcuts</b></summary>
<br>

| Keys | Action |
|---|---|
| <kbd>F</kbd> | Fullscreen on and off |
| <kbd>←</kbd> <kbd>→</kbd> | Pin a candle and step one bar |
| <kbd>Esc</kbd> | Let go of the pinned candle |
| <kbd>Shift</kbd> + drag | Measure price, bars and time |

</details>

<div align="center">
<img src="docs/assets/chart-swings.png" alt="Focus view of the chart: Swing G up and Swing H down, each start boxed, 10 Leg points 1 to 7 and 3 Leg points i, ii with HH / HL / LH / LL tags, and the same points marked on every study row" width="100%">
</div>

- **One set of numbers** — the chart, Market Grid, Scanner, Replay and Export Data show the same value for the same candle
- **Checked from outside** — studies are recalculated from the raw 1-minute file by separate code and compared value by value

**[Full feature list → docs/CHARTING.md](docs/CHARTING.md)**

---

## 🔐 Access

No sign-in. The link opens straight onto the dashboard.

- **One workspace** — every request runs as a single account (`db.users.workspace_user`)
- **The owner account, when there is one** — it holds the Schwab entitlement, so live data works from the link
- **Shared state** — everyone with the link sees the same saved configurations, chart settings and templates, paper session and journal
- **Sign-in removed 2026-10-16** — login, registration, password reset, Google / GitHub / LinkedIn / X sign-in, email and phone verification, CAPTCHA

<details>
<summary><b>What still protects the app</b></summary>
<br>

| Control | Effect |
|---|---|
| Cross-origin refusal | A `POST` / `PUT` / `DELETE` whose `Origin` names another site is a `403` — another page cannot drive this API through a visitor's browser |
| Same check on the replay socket | A WebSocket opened from another site is refused before `accept()` |
| `users.is_owner` | The Schwab entitlement; set only by the operator, never by any route |
| Network access | **The URL is now the access control.** Anyone who can reach it can use every feature |

</details>

<details>
<summary><b>Per-account isolation</b> — kept at the data layer</summary>
<br>

`backtests` and `trades` carry a `user_id`. Every read, write and delete filters
on it, and no repository function takes a default — a forgotten argument is a
`TypeError`, not a leak. The in-memory result cache is keyed by
`(user_id, backtest_id)` for the same reason.

Over HTTP there is one account now, so this matters for the database rather than
the routes — it is what any future multi-account setup would rest on.

</details>

<details>
<summary><b>Error tracking</b> — GlitchTip, off until a DSN is set</summary>
<br>

- **What** — server errors and browser crashes go to one [GlitchTip](https://glitchtip.com) project (open source, Sentry-compatible)
- **Switch** — `AUTOTRADER_ERROR_DSN` in `.env`; docker-compose hands it to the API and bakes it into the web build. Empty = nothing is sent
- **Sent** — error type, message, stack, page path, browser user-agent, release, time; the server error carries the same `error_id` the user sees
- **Never sent** — cookies, headers, query strings, request bodies, local variables, IP address, machine name, log breadcrumbs
- **Code** — [`api/error_tracking.py`](api/error_tracking.py), [`web/src/lib/crashReporter.ts`](web/src/lib/crashReporter.ts)

</details>

---

## 🔌 API Reference

FastAPI, with interactive documentation at **`/docs`** while running.

<details>
<summary><b>Every endpoint</b> — area, method, path and what it is for</summary>
<br>

| Area | Method | Endpoint | Purpose |
|---|---|---|---|
| Replay | `POST` | `/api/replay` | Create a session |
| Replay | `WS` | `/api/replay/ws/{id}` | Drive it bar by bar |
| Replay | `WS` | `↳ action: extend` | Pull bars that printed since |
| Backtest | `POST` | `/api/backtests` | Run and score a strategy |
| Market | `GET` | `/api/symbols` | Instruments and their specs |
| Market | `GET` | `/api/strategies` | Available strategies and parameters |
| Schwab | `GET` | `/api/schwab/status` | Auth state and token life |
| Export | `GET` | `/api/export/...` | CSV · XLSX · PDF · DOCX |
| Workspace | `GET` | `/api/auth/me` | The workspace account the app runs as |
| Workspace | `POST` | `/api/auth/onboarded` | Record that the introduction was seen |
| Meta | `GET` | `/api/version` | Build commit — used by the deploy assertion |

</details>

See [routers](api/routers) and the [API Guide](docs/API_GUIDE.md).

---

## 🛠 Technology Stack

<details>
<summary><b>Backend, frontend and infrastructure</b> — every dependency that shows on screen</summary>
<br>

<table>
<tr><td valign="top" width="33%">

### ⚙️ Backend

<img src="https://img.shields.io/badge/Python_3.12-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12">
<img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
<img src="https://img.shields.io/badge/Uvicorn-499848?style=flat-square" alt="Uvicorn">
<img src="https://img.shields.io/badge/pandas-150458?style=flat-square&logo=pandas&logoColor=white" alt="pandas">
<img src="https://img.shields.io/badge/NumPy-013243?style=flat-square&logo=numpy&logoColor=white" alt="NumPy">
<img src="https://img.shields.io/badge/pandas--ta-1f6feb?style=flat-square" alt="pandas-ta">
<img src="https://img.shields.io/badge/Pydantic-E92063?style=flat-square&logo=pydantic&logoColor=white" alt="Pydantic">
<img src="https://img.shields.io/badge/pytest-0A9EDC?style=flat-square&logo=pytest&logoColor=white" alt="pytest">
<img src="https://img.shields.io/badge/Ruff-D7FF64?style=flat-square&logo=ruff&logoColor=black" alt="Ruff">
<img src="https://img.shields.io/badge/mypy-2A6DB2?style=flat-square" alt="mypy">
<img src="https://img.shields.io/badge/bandit-FFCC00?style=flat-square" alt="bandit">

</td><td valign="top" width="33%">

### 🖥 Frontend

<img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19">
<img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
<img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite">
<img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind_CSS">
<img src="https://img.shields.io/badge/shadcn/ui-000000?style=flat-square&logo=shadcnui&logoColor=white" alt="shadcn/ui">
<img src="https://img.shields.io/badge/Radix_UI-161618?style=flat-square&logo=radixui&logoColor=white" alt="Radix_UI">
<img src="https://img.shields.io/badge/Recharts-22b5bf?style=flat-square" alt="Recharts">
<img src="https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest">
<img src="https://img.shields.io/badge/oxlint-6D28D9?style=flat-square" alt="oxlint">

</td><td valign="top" width="33%">

### ☁️ Infrastructure

<img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker">
<img src="https://img.shields.io/badge/Docker_Compose-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker_Compose">
<img src="https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white" alt="GitHub_Actions">
<img src="https://img.shields.io/badge/AWS_EC2-FF9900?style=flat-square&logo=amazonec2&logoColor=white" alt="AWS_EC2">
<img src="https://img.shields.io/badge/GitHub_App_auth-181717?style=flat-square&logo=github&logoColor=white" alt="GitHub_App_auth">
<img src="https://img.shields.io/badge/Nginx-009639?style=flat-square&logo=nginx&logoColor=white" alt="Nginx">

</td></tr>
</table>

</details>

---

## 📂 Folder Structure

| Folder | Holds |
|---|---|
| [`src`](src) | The engine: [analysis](src/analysis), [strategies](src/strategies), [backtesting](src/backtesting), [broker](src/broker), [data](src/data), [live](src/live) (experimental) |
| [`api`](api) | FastAPI service: routers, schemas, reports, exports |
| [`web`](web) | React dashboard; pure logic in [`lib`](web/src/lib) |
| [`tests`](tests) | Python test suite |
| [`docs`](docs) | Architecture, rules and guides |
| [`db`](db) | SQLite schema and result repository |
| [`config`](config) | Settings and credential templates |
| [`data`](data) · [`reports`](reports) | Sample data and generated output |
| [`scripts`](scripts) | CLI tools and local launcher |
| [`.github/workflows`](.github/workflows) | CI and deploy |

Each directory has its own README.

---

## 🚀 Getting Started

### ◆ Prerequisites

| Requirement | Notes |
|---|---|
| 🐍 **Python 3.12** | **Not 3.14** — `pandas_ta` breaks on it and produces a test failure that looks real but is not |
| 🟢 **Node.js 20+** | For the dashboard |
| 🔑 **Schwab credentials** | Only for live data. CSV and synthetic sources work without any |

### ◆ 1 · Clone and install

bash
git clone https://github.com/wealthwise-advisors/trading-platform.git
cd trading-platform

py -3.12 -m pip install -r requirements.txt
cd web && npm install && cd ..


### ◆ 2 · Configure

bash
cp config/credentials.yaml.example config/credentials.yaml


Fill in your Schwab app key and secret.

> [!CAUTION]
> **`credentials.yaml` and `schwab_tokens.json` are gitignored and must
> never be committed.** Five predecessor repositories hardcoded live credentials
> into source files, and every one had to be rotated. That is the cost this rule
> exists to avoid.

### ◆ 3 · Run it

bash
# API  →  http://127.0.0.1:8000
py -3.12 -m uvicorn api.main:app --reload

# Web  →  http://localhost:5173
cd web && npm run dev


On Windows, [`run-autotrader.cmd`](scripts/run-autotrader.cmd) does both —
frees the ports first and pins the right Python.

> [!TIP]
> Open **`http://localhost:5173`**, not `127.0.0.1:5173`. Vite binds to IPv6 only, so
> the numeric address is refused — that "site can't be reached" error is the address,
> not a broken app.

### ◆ 4 · First run

<table>
<tr><td width="6%" align="center"><b>1</b></td><td><b>Data Source</b> → <i>Live Data (Schwab)</i></td></tr>
<tr><td align="center"><b>2</b></td><td><b>Start</b> and <b>End</b> → today's date, both</td></tr>
<tr><td align="center"><b>3</b></td><td>Tick <b>1m</b> under Timeframes</td></tr>
<tr><td align="center"><b>4</b></td><td><b>⬇ Load Data</b> → <b>▶ Play</b></td></tr>
<tr><td align="center"><b>5</b></td><td><b>Touch nothing else.</b> At 100% the tape starts following the live market on its own</td></tr>
</table>

---

## 🧪 Testing & Quality

<div align="center">

![tests](https://img.shields.io/badge/tests-3%2C579-22c55e?style=flat-square)
![python](https://img.shields.io/badge/python-2%2C621-3776AB?style=flat-square&logo=python&logoColor=white)
![web](https://img.shields.io/badge/web-958-61DAFB?style=flat-square&logo=react&logoColor=white)
![coverage](https://img.shields.io/badge/coverage-90.4%25-0ea5e9?style=flat-square)
![gate](https://img.shields.io/badge/gate-70%25-7c6cf5?style=flat-square)

</div>

<br>

### ◆ Commands

Six checks. Each answers a different question, and none substitutes for another.

| ▶ Command | ➜ Answers |
|:---|:---|
| `py -3.12 -m pytest` | Does the engine still compute what it computed before? |
| `cd web && npm test` | Does the pure frontend logic still hold? |
| `cd web && npm run test:e2e` | Does it still **work in a browser**? |
| `cd web && npm run build` | Does it actually typecheck? **This one, not `tsc --noEmit`** |
| `py -3.12 -m ruff check .` | Is the style and the import graph clean? |
| `py -3.12 -m pytest --cov=src --cov=api --cov-report=term` | How much of it is exercised? |

> [!WARNING]
> **`npx tsc --noEmit` reports success on broken JSX.** The root `tsconfig.json` is a
> solution file carrying project references only, so there is nothing for it to check.
> **`npm run build` (`tsc -b`) is the real typecheck** — it is the only command that
> will fail on a type error.

<br>

### ◆ End-to-end, in a real browser

`npm test` runs in jsdom, which has no layout engine. It cannot tell you that an
element sits 260px below the fold, that a scroll container does not scroll, or
that one stylesheet's rules beat another's — and each of those has reached
production here while every other check stayed green. That is what this suite is
for.

bash
cd web
npx playwright install chromium   # once, ~110 MB
npm run test:e2e                  # ~90s, Chromium only
npm run test:e2e:ui               # pick and step through individual tests
npm run test:e2e:report           # open the report from the last failing run


Nothing needs to be running first. Playwright builds the app, starts a
**throwaway API on its own SQLite file**, serves the build, registers a test
account and tears it all down again. Your own `data/autotrader.db` and anything
on ports 5173/8000 are never touched.

| ▶ | ➜ |
|:---|:---|
| **Data** | The app's own **synthetic** source. No Schwab token, no credential of any kind — and none should ever be added. |
| **Ports** | `4188` (built app) and `8188` (API), chosen clear of the dev ports. |
| **Retries** | One. A trace and a screenshot are kept **only** for a failure. |
| **Waits** | None. Every step waits on a condition, never a timer. |

> [!NOTE]
> The e2e job runs on pull requests and on pushes to master. It is **not** in the
> deploy path: `deploy.yml` does not wait on it, so a flaky browser test can
> never stand between a production fix and production.

<br>

### ◆ What is covered

<div align="center">

| Suite | Count | ➜ Covers |
|:---|---:|:---|
| 🐍 **Python** | **2,621** | Engine · analysis · API · providers · replay · accounts |
| ⚛️ **Web** | **958** | Pure logic in [`lib`](web/src/lib) |
| 📦 **Total** | **3,579** | |
| 📊 **Coverage** | **90.4%** | `src` and `api`, measured on every push |

</div>

- **Gated at 70%**, deliberately below the current 90.4% — a threshold pinned to today's number gets lowered the first time it fails
- **Excludes the vendored Schwab client**, as [`ruff`](pyproject.toml) and `mypy` already do — it is third-party code nobody here will change
- **Runs in the same CI step as the tests**, so coverage cannot silently stop being measured

<br>

### ◆ Three kinds of test, three meanings of red

<div align="center">
<img src="docs/assets/test-topology.svg" alt="The suite splits into three kinds: unit tests where a failure means a mechanism broke, behavioural matrices where a failure means a rule about what you are shown broke, and confirmed baselines where a failure means something already verified has changed" width="100%">
</div>

| Kind | ➜ A failure means | ➜ So you should |
|:---|:---|:---|
| 🔧 **Unit** | A mechanism broke | Fix the mechanism |
| 🧭 **Behavioural matrix** | A rule about what you are shown broke | Decide which rule is right |
| 📌 **Confirmed baseline** | Something already verified has changed | Ask whether you meant it |

> [!IMPORTANT]
> Baseline values were confirmed against real backtests and a reference trading
> platform. A failure asks **"did I mean to change this?"** — never *"update the
> numbers to match."* Rewriting a baseline to match new output deletes the only
> evidence that the old output was ever right.

<br>

### ◆ What the tests defend

| Area | ➜ The guarantee |
|:---|:---|
| 📡 **Follow-live** | All **thirteen** timeframes · every position within a bar · seven combinations · five dates, including both DST switches and a leap day |
| ⏱ **Bar aggregation** | **One** aggregator — so no two code paths can disagree about what a bar is. Minutes tile from the exchange midnight; `1d` and `1w` group by trading date, where an 18:00 ET open belongs to the next day |
| 🔁 **Determinism** | A session grown bar by bar is **byte-identical** to one handed all the data at once |
| 🌊 **Elliott Wave** | A count that breaks a rule is **rejected**, not drawn |
| 🚧 **Isolation** | One account's rows are invisible to another at the data layer; every result route is swept from the app's own OpenAPI schema |
| ⚠️ **Error messages** | A bad request **names the field to change**. It never returns a 500 |

<br>

### ◆ How a test earns its place

A test that cannot fail defends nothing. Each one here was written against a bug that
had already shipped, and checked against the commit that shipped it.

| Evidence | Detail |
|:---|:---|
| 🐛 **The bug** | Follow-live worked at 1m and broke above it |
| 🧪 **The test** | [`test_follow_live_matrix.py`](tests/test_follow_live_matrix.py) — 107 cases |
| 🔴 **Proof it bites** | **67 of 107 fail** against the commit that shipped the bug |
| ✅ **Proof it passes** | All 107 pass against the fix |

> [!TIP]
> Before trusting a new test, revert the fix and watch it fail. A test written after the
> fix, never run against the bug, is an assumption with a green tick beside it.

---

## 📦 Deployment

```mermaid
flowchart LR
    P["Push to master"] --> CI{"CI green?"}
    CI -- no --> X1["Stop"]
    CI -- yes --> B["Build images"] --> SH["Ship to EC2"] --> V{"Served commit<br/>= github.sha?"}
    V -- yes --> OK(["Confirmed"])
    V -- no --> X2["Run fails"]
```

### ◆ What each stage guarantees

| Stage | ➜ Guarantee |
|:---|:---|
| 🧪 **CI** | Nothing reaches the server unless every test passed on that exact commit |
| 🐳 **Build** | Images are built from the checked-out tree, not from a cache of a previous one |
| 🚢 **Ship** | `docker compose up` with pinned volumes, so data survives the replacement |
| 🔍 **Verify** | The running server is **asked which commit it serves** |

<br>

### ◆ Safety properties

| Item | ➜ Detail |
|:---|:---|
| 🔐 **Auth** | GitHub App installation token, minted per run and revoked when the job ends — no long-lived key sits in the repository |
| 🛡️ **Firewall** | The SSH rule is opened for the runner's IP alone and **always** revoked, in an `always()` step, so it closes even when the run fails |
| 🔑 **Tokens** | Schwab tokens follow **newer-wins**, so a container's own refresh is never clobbered by a redeploy |
| 📁 **Volumes** | Pinned by path, so the database is not recreated underneath the new containers |
| 📄 **Read bits** | Repaired after checkout — a leaked `umask` once made every new file mode 600, and nginx could not read them |

<br>

### ◆ The proof

> [!IMPORTANT]
> **Every deploy asks the running server which commit it is serving, and fails the run
> unless it matches `github.sha`.**
>
> 
> CONFIRMED: port 80 is served by 104bb20...
> 
>
> - ➜ **It catches the silent failure** — a container that failed to restart, or a cached image, leaves the old build serving
> - ➜ **Without it, a deploy is green when nothing deployed** — the most expensive kind of green there is

---

## 🗂 Repository Ecosystem

<div align="center">
<img src="docs/assets/ecosystem.svg" alt="Five retired repositories converge through a redaction step into trading-platform, which reads full market history from the data repository" width="100%">
</div>

<br>

### ◆ The two live repositories

| Repository | ➜ Holds | ➜ Why separate | |
|:---|:---|:---|:---|
| 🏗 **trading-platform** | The application — engine, API, frontend, tests | *you are here* | — |
| 📊 **data** | Full market history in Git LFS, including an **18-year 1-minute ES series** | A single 335 MB file exceeds GitHub's 100 MB limit, so it cannot live in an ordinary repository | [Open ↗](https://github.com/wealthwise-advisors/data) |

- **The code repository stays small.** Cloning this one does not pull 433 MB of bars
- **Docker images stay lean.** None of the market data enters a build
- **[sample](data/sample) is enough to run everything** — 5,000-row slices ship with the code, so the tests and a first run need no download

<br>

### ◆ What was retired

**Five predecessor repositories** — `trading-strategy`, `trading-web`, `Wealthwise`,
`backtest` and `Project_work`.

| Fact | ➜ Detail |
|:---|:---|
| 🔄 **Relationship** | This platform is a **rebuild**, not a merge. None of their code runs here |
| 🗑 **Their GitHub originals** | **Deleted.** All four were removed from the organisation |
| 📦 **Their 519 files** | Archived here, then removed from the working tree to keep it clean |
| 💾 **Recoverable** | **Yes, permanently** — they remain in git history, pinned by a tag |
| 🔒 **Credentials** | Hardcoded secrets were stripped on the way in, and every one was rotated |

> [!NOTE]
> **Nothing was lost when legacy/ was removed.** Deleting a folder from the working
> tree does not delete it from git history, and a tag pins the commit that still holds
> all 519 files:
>
> bash
> git show archive/legacy-2026-08-28:legacy/README.md      # read it, without restoring
> git checkout archive/legacy-2026-08-28 -- legacy/        # restore the whole folder
> ```

---

## 📚 Documentation

<table>
<tr><td valign="top" width="50%">

### ◆ Getting oriented
- 📗 [Quickstart](docs/QUICKSTART.md)
- 📘 [Installation](docs/INSTALLATION.md)
- 📙 [Configuration](docs/CONFIGURATION.md)
- ❓ [FAQ](docs/FAQ.md)
- 🔧 [Troubleshooting](docs/TROUBLESHOOTING.md)

### ◆ What it is meant to do
- 🎯 [Product Requirements](docs/PRD.md)
- 📐 [Software Requirements](docs/Technical%20Requirements%20Document.md)

</td><td valign="top" width="50%">

### ◆ Going deeper
- 🏛 [Architecture](docs/Design%20Document.md)
- 🗄️ [Database](db/README.md)
- 👩‍💻 [Developer Guide](docs/DEVELOPER_GUIDE.md)
- 🎨 [UI and UX](docs/UI_UX.md)
- 🔌 [API Guide](docs/API_GUIDE.md)
- 🌊 Elliott Wave — [rules](docs/ELLIOTT_WAVE.md#rules) · [architecture](docs/ELLIOTT_WAVE.md#architecture) · [implementation](docs/ELLIOTT_WAVE.md#implementation) · [SRS](docs/ELLIOTT_WAVE.md#requirements)
- 🔒 [Security Audit](docs/SECURITY_AUDIT.md)
- 📋 [Release Notes](docs/RELEASE.md#notes) · [Audit](docs/RELEASE.md#audit)

</td></tr>
</table>

Every directory also has its own README — [src](src/README.md) ·
[api](api/README.md) · [lib](web/src/lib/README.md) ·
[tests](tests/README.md) · [config](config/README.md) and the rest.

---

## ⚠️ Disclaimer

> [!CAUTION]
> **This is analysis software. It is not investment advice, it does not manage money, and it does not place orders on your behalf.**

- **A backtest is a record, not a prediction** — it shows what a rule *would have done* on bars that already printed, over a period chosen in hindsight, knowing how it ended
- **Past performance does not indicate future results** — true of every backtest ever run, including every one in this repository
- **Futures trading carries substantial risk of loss** and is not suitable for every investor
- **You can lose more than you deposit** — leverage works in both directions
- **Costs are modelled, not complete** — commission, slippage and tick rounding are charged; partial fills, gaps, outages and rejected orders are not
- **Market data can be delayed, incomplete or wrong** — it arrives from third parties
- **Live order execution is not wired** — the live trading path is a deliberate stub and the Deploy button is disabled to match. A half-built order path that *looked* finished would be more dangerous than an honest gap
- **Nothing here should be traded with real money** without independent validation and your own understanding of the risk

---

## 📄 License

Proprietary

© **WealthWise Advisors.** All rights reserved.

[<img src="docs/assets/legal-btn-license.svg" alt="View License" height="44">](LICENSE)

---

## 🏛 Ownership

| <img src="docs/assets/legal-i-owner.svg" alt="" height="14" align="absmiddle">&nbsp;Owner | <img src="docs/assets/legal-i-org.svg" alt="" height="14" align="absmiddle">&nbsp;Organization | <img src="docs/assets/legal-i-contact.svg" alt="" height="14" align="absmiddle">&nbsp;Contact Info |
|:--|:--|:--|
| Sriram&nbsp;Nandepu | WealthWise&nbsp;Advisors | <img src="docs/assets/legal-i-github.svg" alt="GitHub" height="14" align="absmiddle">&nbsp;**GitHub Repo** — [snandepu](https://github.com/snandepu)<br><img src="docs/assets/legal-i-github.svg" alt="GitHub" height="14" align="absmiddle">&nbsp;**Organization GitHub Repo** — [wealthwise-advisors](https://github.com/wealthwise-advisors) |

---

## 💻 Developed By

| <img src="docs/assets/legal-i-dev.svg" alt="" height="14" align="absmiddle">&nbsp;Developer | <img src="docs/assets/legal-i-contact.svg" alt="" height="14" align="absmiddle">&nbsp;Contact Info |
|:--|:--|
| Akash&nbsp;Yadav | <img src="docs/assets/legal-i-gmail.svg" alt="Gmail" height="14" align="absmiddle">&nbsp;**Gmail** — [akashyadav110502@gmail.com](mailto:akashyadav110502@gmail.com)<br><img src="docs/assets/legal-i-phone.svg" alt="Phone" height="14" align="absmiddle">&nbsp;**Phone** — +91&nbsp;70053&nbsp;63923<br><img src="docs/assets/legal-i-linkedin.svg" alt="LinkedIn" height="14" align="absmiddle">&nbsp;**LinkedIn** — [akash-yadav-122a75288](https://www.linkedin.com/in/akash-yadav-122a75288/)<br><img src="docs/assets/legal-i-github.svg" alt="GitHub" height="14" align="absmiddle">&nbsp;**GitHub Repo** — [akxyverse](https://github.com/akxyverse) |

---

## 🌐 Project Info

**Project Repo**

[<img src="docs/assets/legal-btn-repo.svg" alt="github.com/wealthwise-advisors/trading-platform" height="44">](https://github.com/wealthwise-advisors/trading-platform)

**Project Link**

[<img src="docs/assets/legal-btn-live.svg" alt="3-218-23-37.sslip.io" height="44">](https://3-218-23-37.sslip.io)

---

<div align="center">

<sub><a href="#-table-of-contents">↑ Back to top</a></sub>

</div>
