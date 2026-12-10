<div align="center">

<img src="docs/assets/brand-banner.png" alt="AutoTrader — Automate · Analyze · Execute · Succeed" width="100%">

<br><br>

**AutoTrader** is a futures research platform: it reads the market, tests an idea
against it bar by bar, charges realistic costs for every fill, and follows the live
tape while it does. Built at **WealthWise Advisors**.

</div>

<br>

<div align="center">
<img src="docs/assets/overview.svg" alt="AutoTrader overview: a futures trading research platform. Market data, prepare, analyze, test strategy, simulate trades, results. Built with Python, FastAPI, React, TypeScript, Vite, pandas, Tailwind, Docker, AWS EC2 and Schwab. CI passing, deployed live, 2,709 tests passing, 83.2% coverage, proprietary licence." width="100%">
</div>

<br>

<div align="center">
<img src="docs/assets/pipeline.svg" alt="Market data flows through resampling, analysis, strategy and the paper broker to a scored result" width="100%">
</div>

<br>

---

## 👀 Quick Look

The analysis engine on real ES data — price with swing structure, EMAs, VWAP bands
and Volume Profile, then RSI(2), StochRSI, RSI(13), MFI and VolumeAvg (20) beneath
it, all on one shared time axis and matched to thinkorswim to four decimals.
Entries, exits and every labelled swing are drawn by the same code the backtest scored.

<div align="center">
<img src="docs/assets/analysis-engine.png" alt="The AutoTrader price chart: ES candles with labelled ZigZag swings, EMA9 and EMA21, VWAP bands, the Volume Profile with its POC and value area, long and short entry markers, above RSI(2), StochRSI and RSI(13) panels sharing one time axis" width="100%">
</div>

<br>

<div align="center">

| | | | |
|:---:|:---:|:---:|:---:|
| **3,033** | **83.2%** | **3.12** | **5** |
| tests passing | coverage | Python | strategies |

<sub>Verified by the runners, not typed from memory — see [Testing & Quality](#-testing--quality).</sub>

</div>

<br>

---

## 📑 Table of Contents

<table>
<tr><td valign="top" width="33%">

**◆ Understanding it**
- [Quick Look](#-quick-look)
- [About the Platform](#-about-the-platform)
- [Who This Is For](#-who-this-is-for)
- [Why It Exists](#-why-it-exists)
- [What Makes It Different](#-what-makes-it-different)
- [Highlights](#-highlights)
- [Live Replay](#-live-replay)

</td><td valign="top" width="33%">

**◆ How it works**
- [Architecture](#-architecture)
- [Project Workflow](#-project-workflow)
- [Project Status](#-project-status)
- [Market Intelligence](#-market-intelligence)
- [Strategy Engine](#-strategy-engine)
- [Backtesting & Execution](#-backtesting--execution)
- [Database](#-database)
- [Dashboard](#-dashboard)
- [Charting](#-charting)
- [Access](#-access)
- [API Reference](#-api-reference)

</td><td valign="top" width="33%">

**◆ Working with it**
- [Technology Stack](#-technology-stack)
- [Folder Structure](#-folder-structure)
- [Getting Started](#-getting-started)
- [Testing & Quality](#-testing--quality)
- [Deployment](#-deployment)
- [Repository Ecosystem](#-repository-ecosystem)
- [Documentation](#-documentation)

</td></tr>
</table>

<br>

---

## 🎯 About the Platform

➜ Most trading tools tell you what to buy. This one tells you whether you
should have believed the last thing that told you what to buy.

➜ **AutoTrader** is an instrument for measuring trading ideas. You give it an
instrument, a date range and a strategy; it replays the market bar by bar,
executes the strategy against a broker that charges commission and slippage on
every fill, and hands back a result you can reproduce exactly.

<table>
<tr>
<td width="33%" valign="top">

<img src="docs/assets/about-01.svg" alt="" height="38" align="left"> &nbsp;&nbsp;**Read the market**

<img src="docs/assets/rule-01.svg" alt="" width="100%" height="2">

**➜ Elliott Wave structure**

**➜ Swing pivots**

**➜ Chart and candlestick patterns**

**➜ VWAP with deviation bands**

**➜ Volume profile**

**➜ A regime classifier that says whether the market is trending, ranging or
volatile**

</td>
<td width="33%" valign="top">

<img src="docs/assets/about-02.svg" alt="" height="38" align="left"> &nbsp;&nbsp;**Test the idea**

<img src="docs/assets/rule-02.svg" alt="" width="100%" height="2">

**➜ Bar-by-bar replay with a paper broker**

**➜ Commission per contract**

**➜ Slippage in ticks**

**➜ Prices rounded to the real increment — a plausible fill, not a closing
price**

</td>
<td width="33%" valign="top">

<img src="docs/assets/about-03.svg" alt="" height="38" align="left"> &nbsp;&nbsp;**Trust the number**

<img src="docs/assets/rule-03.svg" alt="" width="100%" height="2">

**➜ 2,709 tests**

**➜ Deterministic runs**

**➜ One shared bar aggregator**

**➜ A deploy that refuses to succeed unless the server is actually running the
commit it claims**

</td>
</tr>
</table>

<br>

---

## 🧭 Who This Is For

<table>
<tr><td width="50%" valign="top">

**◆ If you trade and want to check an idea;**

<ol type="I">
<li><p>Start with the <a href="docs/QUICKSTART.md">Quickstart</a>.</p></li>
<li><p>Point it at synthetic data.</p></li>
<li><p>Run a strategy end to end without an account anywhere.</p></li>
<li><p>Then read <a href="#-backtesting--execution">Backtesting &amp; Execution</a> for what the fills actually cost you.</p></li>
</ol>

</td><td width="50%" valign="top">

**◆ If you build software and want to read the engine;**

<ol type="I">
<li><p>Start with <a href="src"><code>src</code></a>.</p></li>
<li><p><a href="src"><code>src</code></a> is the whole engine and imports nothing from <code>api</code> or <code>web</code>.</p></li>
<li><p>It runs from a test, a script or a server unchanged.</p></li>
<li><p><a href="docs/Design Document.md">Architecture</a> explains the seams.</p></li>
<li><p><a href="src/analysis"><code>analysis</code></a> is where the market reading lives.</p></li>
</ol>

</td></tr>
</table>

> [!NOTE]
> **Three ways in,** depending on how much time you have;
>
> <ol type="I">
> <li><p>Five minutes: <a href="#-quick-look">Quick Look</a> and <a href="#-why-it-exists">Why It Exists</a>, the four bugs that shaped it.</p></li>
> <li><p>An hour: <a href="docs/QUICKSTART.md">Quickstart</a> and a real backtest.</p></li>
> <li><p>A day: <a href="docs"><code>docs</code></a> carries the <a href="docs/PRD.md">product requirements</a>, the <a href="docs/Technical Requirements Document.md">requirements spec</a> and the <a href="docs/ELLIOTT_WAVE.md">Elliott Wave rule inventory</a>.</p></li>
> </ol>

<br>

---

## 💡 Why It Exists

**➜** A backtest is easy to write and very easy to fool yourself with. Four
specific ways, each one a real bug this codebase has hit and fixed, shape how the
platform is built:

<table>
<tr><td width="7%" align="center" valign="top">

<img src="docs/assets/why-1.svg" alt="1" height="42">

</td><td valign="top">

**➜** **A bar that changes after you have seen it.** A bar polled mid-minute has a
high and a low that are still moving. Show it, and every number derived from it
is provisional without saying so.

**➜** Only closed bars ever reach the tape.

</td></tr>
<tr><td align="center" valign="top">

<img src="docs/assets/why-2.svg" alt="2" height="42">

</td><td valign="top">

**➜** **Two code paths that disagree about a bar.** Aggregation was once duplicated
across three providers; the copy that forgot to anchor to the session kept
reintroducing shifted bars.

**➜** One aggregator, in [`resample.py`](src/data/resample.py).

</td></tr>
<tr><td align="center" valign="top">

<img src="docs/assets/why-3.svg" alt="3" height="42">

</td><td valign="top">

**➜** **A number that moves when you touch a checkbox.** The same 30-minute bar
reported two different VWAPs depending on which other timeframes were selected.

**➜** Each bar carries its own volume-weighted price, built from the minutes inside
it.

</td></tr>
<tr><td align="center" valign="top">

<img src="docs/assets/why-4.svg" alt="4" height="42">

</td><td valign="top">

**➜** **A deploy that quietly changes nothing.**

**➜** The pipeline asks the running server which commit it is serving and fails the
run unless it matches.

</td></tr>
</table>

<br>

---

## 🔀 What Makes It Different

Four claims a research tool can make, and what each one costs to actually mean.
Every row points at the code that enforces it, because a claim you cannot check
is a slogan.

<table>
<tr>
<td width="50%" valign="top">

<img src="docs/assets/claim-1.svg" alt="" height="30" align="left"> &nbsp;&nbsp;**A fill you can defend**

<img src="docs/assets/claim-rule-1.svg" alt="" width="100%" height="2">

Orders fill at the *next* bar's open, plus slippage in ticks, rounded to the
instrument's real increment — never the signal bar's close

[![Enforced in paper_broker.py](https://img.shields.io/badge/enforced_in-paper__broker.py-f97316?style=flat-square&labelColor=1e293b)](src/broker/paper_broker.py)

</td>
<td width="50%" valign="top">

<img src="docs/assets/claim-2.svg" alt="" height="30" align="left"> &nbsp;&nbsp;**One definition of a bar**

<img src="docs/assets/claim-rule-2.svg" alt="" width="100%" height="2">

A single aggregator, session-anchored, shared by the historical and the live
path — so a 5m bar cannot mean two things

[![Enforced in resample.py](https://img.shields.io/badge/enforced_in-resample.py-2dd4bf?style=flat-square&labelColor=1e293b)](src/data/resample.py)

</td>
</tr>
<tr>
<td width="50%" valign="top">

<img src="docs/assets/claim-3.svg" alt="" height="30" align="left"> &nbsp;&nbsp;**A number that stays put**

<img src="docs/assets/claim-rule-3.svg" alt="" width="100%" height="2">

A session grown bar by bar must come out byte-identical to one handed all the
data at once

[![Enforced in tests](https://img.shields.io/badge/enforced_in-tests%2F-22c55e?style=flat-square&labelColor=1e293b)](tests)

</td>
<td width="50%" valign="top">

<img src="docs/assets/claim-4.svg" alt="" height="30" align="left"> &nbsp;&nbsp;**A deploy that cannot lie**

<img src="docs/assets/claim-rule-4.svg" alt="" width="100%" height="2">

The pipeline asks the running server which commit it is serving and fails unless
it matches

[![Enforced in deploy.yml](https://img.shields.io/badge/enforced_in-deploy.yml-3b82f6?style=flat-square&labelColor=1e293b)](.github/workflows/deploy.yml)

</td>
</tr>
</table>

> [!NOTE]
> None of these are hard to *say*. They are all annoying to *do*, which is why
> the four bugs above exist — every one of them is a case where the easy version
> was already shipped and quietly wrong.

<br>

---

## ✨ Highlights

<table>
<tr>
<td width="50%" valign="top">

### 📡 Follows the live market

<ol type="I">
<li><p>Load today, press Play, and the tape keeps up on its own.</p></li>
<li><p>New bars land within ~15 seconds of closing.</p></li>
<li><p>No reloading, no checkbox to remember.</p></li>
</ol>

</td>
<td width="50%" valign="top">

### 🌊 Elliott Wave engine

<ol type="I">
<li><p>Thirteen modules — impulses, corrections, diagonals, triangles, combinations.</p></li>
<li><p>Explicit rules a count must satisfy.</p></li>
<li><p>A hierarchy pass that nests degrees.</p></li>
</ol>

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ⏱️ Sixteen timeframes, one clock

<ol type="I">
<li><p>1m through 1M (monthly); 1D, 1W and 1M on the chart's own buttons. The thirteen intraday ones replay in the Market Grid, where panes advance off a shared market clock measured in market time, not in bars.</p></li>
<li><p>So a 1m pane and a 1h pane always show the same instant.</p></li>
</ol>

</td>
<td width="50%" valign="top">

### 📊 Broker-accurate VWAP

<ol type="I">
<li><p>Volume-weighted price per bar with σ bands at any level.</p></li>
<li><p>Colour-grouped by whole number so agreement across timeframes is visible at a glance.</p></li>
</ol>

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 💰 Costs that are actually charged

<ol type="I">
<li><p>Commission per contract.</p></li>
<li><p>Slippage in ticks.</p></li>
<li><p>Tick-size rounding.</p></li>
<li><p>Per-instrument contract specifications so P&amp;L lands in real currency.</p></li>
</ol>

</td>
<td width="50%" valign="top">

### 📤 Exports that match the screen

<ol type="I">
<li><p>CSV.</p></li>
<li><p>XLSX.</p></li>
<li><p>PDF.</p></li>
<li><p>DOCX.</p></li>
<li><p>With charts rendered server-side from the same data the dashboard drew.</p></li>
</ol>

</td>
</tr>
</table>

<br>

---

## 📡 Live Replay

<div align="center">
<img src="docs/assets/live-tape.svg" alt="Candles arriving on their own as the market prints them, with VWAP and its two-sigma bands, the forming bar withheld, and the polling loop that decides when the tape advances" width="100%">
</div>

<br>

- ➜ **The flagship surface** — loads history, plays it bar by bar, then keeps going
- ➜ **Follows the live market** — instead of stopping at the snapshot it loaded
- ➜ **The forming bar is withheld** — the tape advances only on a bar that has closed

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

<br>

---

## 🏗 Architecture

<div align="center">
<img src="docs/assets/architecture.svg" alt="Data sources feed one core engine, which the interfaces read; the engine imports nothing from them" width="100%">
</div>

- ➜ **The engine knows nothing about how it is called** — no HTTP, no React, no framework inside [src](src)
- ➜ **Same answer from anywhere** — a test, the API and a script all run the identical analysis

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

<br>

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
<tr><td><b>Verify</b></td><td>2,227 Python tests, 492 web tests, <code>ruff</code>, and <code>npm run build</code> — <i>not</i> <code>tsc --noEmit</code>, which reports success on broken JSX</td></tr>
<tr><td><b>Deploy</b></td><td>The running server is asked which commit it serves. Mismatch fails the run</td></tr>
</table>

<br>

---

## 📌 Project Status

<div align="center">

[![CI](https://img.shields.io/badge/CI-passing-22c55e?style=for-the-badge&logo=githubactions&logoColor=white)](../../actions/workflows/ci.yml)
[![Deploy](https://img.shields.io/badge/deploy-live-ff9900?style=for-the-badge&logo=amazonaws&logoColor=white)](../../actions/workflows/deploy.yml)
[![Tests](https://img.shields.io/badge/tests-2%2C709%20passing-22c55e?style=for-the-badge&logo=pytest&logoColor=white)](#-testing--quality)
[![Coverage](https://img.shields.io/badge/coverage-83.2%25-2dd4bf?style=for-the-badge&logo=codecov&logoColor=white)](#-testing--quality)

[![License](https://img.shields.io/badge/license-proprietary-64748b?style=flat-square)](LICENSE)

</div>

<table>
<tr><th width="18%" align="left">Signal</th><th align="left">What it actually measures</th></tr>
<tr><td><b>CI</b></td><td>The workflow's own conclusion on <code>master</code> — lint, type check, unit tests, security audit, frontend tests and a package build</td></tr>
<tr><td><b>Deploy</b></td><td>Live at <a href="https://3-218-23-37.sslip.io">3-218-23-37.sslip.io</a>. The deploy asserts the commit answering on port 80 equals <code>github.sha</code>, so a green tick cannot hide a stale build</td></tr>
<tr><td><b>Tests</b></td><td><b>2,709 passing</b> — 2,217 of 2,227 Python (10 skipped) and 492 web. Counted from <code>pytest</code> and <code>vitest</code>, not estimated</td></tr>
<tr><td><b>Coverage</b></td><td>Line coverage of <code>src</code> and <code>api</code>, from the TOTAL row of <code>pytest --cov=src --cov=api</code>. The CI gate is <b>70%</b></td></tr>
<tr><td><b>License</b></td><td>Proprietary — see <a href="LICENSE">LICENSE</a></td></tr>
</table>

<br>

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

- ➜ [`impulse`](src/analysis/elliott_wave/impulse.py) · [`correction`](src/analysis/elliott_wave/correction.py) · [`diagonal`](src/analysis/elliott_wave/diagonal.py)
- ➜ [`triangle`](src/analysis/elliott_wave/triangle.py) · [`combination`](src/analysis/elliott_wave/combination.py)
- ➜ [`pivots`](src/analysis/elliott_wave/pivots.py) — swing detection feeding the search
- ➜ [`hierarchy`](src/analysis/elliott_wave/hierarchy.py) — nesting wave degrees
- ➜ [`validation`](src/analysis/elliott_wave/validation.py) — **the rules a count must satisfy**
- ➜ [`measurements`](src/analysis/elliott_wave/measurements.py) · [`momentum`](src/analysis/elliott_wave/momentum.py)
- ➜ [`pipeline`](src/analysis/elliott_wave/pipeline.py) — the pass that ties it together

</td><td valign="top" width="50%">

### 📐 Price structure
[analysis](src/analysis)

- ➜ [`swing_identification`](src/analysis/swing_identification.py) · [`zigzag`](src/analysis/zigzag.py) — the skeleton of a trend
- ➜ [`chart_patterns`](src/analysis/chart_patterns.py) — triangles, wedges, head-and-shoulders
- ➜ [`candlestick_patterns`](src/analysis/candlestick_patterns.py) — single and multi-bar formations
- ➜ [`indicators`](src/analysis/indicators.py) — RSI, StochRSI, MFI, EMA, VWAP bands, Volume Profile, VolumeAvg, Volume Delta, CVD
- ➜ [`regime`](src/analysis/regime.py) — trending, ranging or volatile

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

<br>

---

## 🧠 Strategy Engine

- ➜ **Five strategies ship**, all behind one interface — [`base_strategy.py`](src/strategies/base_strategy.py)
- ➜ **Any of them drops into any run** — the engine never knows which it holds

| | Strategy | The idea |
|---|---|---|
| 🔀 | [**`rsi_divergence`**](src/strategies/rsi_divergence.py) | Price makes a new extreme, RSI does not — momentum failing to confirm |
| ↩️ | [**`rsi_mean_reversion`**](src/strategies/rsi_mean_reversion.py) | Fade an exhausted move back toward the mean |
| 📈 | [**`ma_crossover`**](src/strategies/ma_crossover.py) | Fast and slow moving averages crossing |
| 🚀 | [**`breakout`**](src/strategies/breakout.py) | Range resolution on expanding volume |
| 🎛️ | [**`regime_adaptive`**](src/strategies/regime_adaptive.py) | Switches behaviour on the [regime classifier's](src/analysis/regime.py) reading |

<div align="center">
<img src="docs/assets/divergence.svg" alt="Price prints a lower low while RSI prints a higher low; the divergence arms the setup, and a later close above the divergence bar's high is the entry" width="100%">
</div>

<br>

> **Each timeframe gets its own strategy instance and its own paper broker.**
>
> - ➜ **The trigger is the divergence bar's high** — a later *close* above it is the entry
> - ➜ **The divergence only ARMS the setup** — several bars can pass before the trigger is taken
> - ➜ **Strategies are stateful** — a setup armed on one bar is confirmed several bars later
> - ➜ **So one shared instance would corrupt them** — an hourly bar would overwrite the one-minute strategy's pre-conditions and silently change its signals

<br>

---

## ⚙️ Backtesting & Execution

<div align="center">
<img src="docs/assets/execution.svg" alt="Bars produce a strategy signal, the paper broker fills it with slippage and commission, and the position becomes P&L and metrics" width="100%">
</div>

- ➜ **Fills are charged, not assumed** — commission per contract, slippage in ticks, prices rounded to the instrument's real increment
- ➜ **Contract specifications per instrument** — tick size, tick value and point value for ES, NQ, MES, CL and others, so P&L lands in real currency
- ➜ **Session-aware** — RTH, Globex (18:00–17:00) or 24-hour, entered in ET, CT, MT or PT and always stored as Eastern, with VWAP anchored to the session open rather than to midnight. Intraday only: a `1d` or `1w` bar already is a session, so it skips the filter and carries no VWAP
- ➜ **Deterministic** — the same inputs produce the same output every time, which is what makes a rebuilt result comparable to the one it replaced

### ◆ One clock, thirteen timeframes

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

<br>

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

<br>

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

- ➜ **Charts** — candles with VWAP, deviation bands, volume profile and wave overlays
- ➜ **Deviation colouring** — band values grouped by whole number, with disjoint palettes for upper and lower so the two can never be confused
- ➜ **Logic lives in [`lib`](web/src/lib)** — most of the web suite's 700 tests run without a DOM

<br>

---

## 📈 Charting

**A thinkorswim-style chart, verified against thinkorswim's own values.**

- ➜ **Studies** — EMA, VWAP bands, Volume Profile, RSI, StochRSI, MFI, VolumeAvg
- ➜ **Swing count** — swings A, B, C; inside each, 10 Leg points 1, 2, 3, 3 Leg points i, ii, iii and 1 Leg points a, b, c, each confirmed by a candle close; every point marked HH / HL / LH / LL; each swing's start boxed, each point named on hover
- ➜ **Swing deviation sliders** — 10, 3 and 1 Leg minimum move sizes in the side panel redraw the chart's swings; 1 Leg starts at 0 (every candle-close turn)
- ➜ **Hover readout** — every panel's values at once, plus buyers vs sellers per swing
- ➜ **Swing titles** — each swing names its dominant side and share, e.g. (Dominant: Buyers 66%); zoomed out, 3 Leg points thin to dots until there is room
- ➜ **Swing levels** — the swing hover box adds Volume Breakeven (the swing's anchored VWAP: typical price × volume ÷ total volume) 50% Equilibrium (midpoint of the swing's high and low) and Buyer Control (buyer volume of every candle, added up, with its share), for 10 Leg, 3 Leg and 1 Leg
- ➜ **Structure Zones in the Market Grid** — both tables carry a coloured group heading over every column (Time, OHLC, Volume, Trade, Price Zone, Resistance Level, Breakout Zone, Equilibrium Core · POC, Support Floor, Swing, Signal), sir's four zones in price order with their meaning; a Price Zone column says where each timeframe's price is (Buy / Reversal, Breakout, No trade, Short / Reversal); vs-average cells read ▲ High / ▼ Low / = Neutral
- ➜ **Session presets on the Backtest page** — one-click Globex (6:00 PM – 5:00 PM next day ET) and RTH (9:30 AM – 4:00 PM ET), as on the Market Grid, shown in the chosen zone; plus 24 hours and a custom window
- ➜ **Market Grid Vol Avg warm from the first candle** — Vol Avg (20) counts the bars before the session and outside its hours, as the Backtest chart and thinkorswim do; a timeframe whose first candle has not closed says so instead of leaving cells empty; one time zone for the whole app, so Session Hours, presets and times on the Market Grid follow ET / CT / MT / PT
- ➜ **Session hours cut minutes, not candles** — on the Backtest page RTH or a custom window is applied to the 1-minute data before the candles are built, as on the Market Grid, so 1h / 2h / 4h keep the candle holding the open (9:00, with 9:30 onward inside it) and every timeframe carries the same day's volume
- ➜ **Focus** — one button on the chart toolbar hides the backtest configuration, the metric cards and the market panels together, so the chart takes the whole screen (on a 1920 x 1080 screen 1222 x 697 becomes 1761 x 790); again, or opening either side from its rail, brings them back; remembered per browser
- ➜ **Settings windows** — the ⚙ Settings button and the Market Grid gear open a proper settings window, not a dropdown: every study (or column group) listed on the left by category with its own switch, and the selected one's page on the right -- a plain description of what it is, its settings under Inputs / Levels / Kinds / Colours, and Reset; Done or Escape closes it; a search box finds any study as you type; every setting has an ⓘ that says what it does (Escape closes the ⓘ first); RSI, StochRSI and MFI lines have their own width and style (solid / dashed / dotted); the footer has Reset all and Export / Import, which saves the whole study setup to a JSON file and loads it back on any machine (an imported file only sets values of the right type); the Studies window also opens over the chart in full screen (it used to open behind it, unseen)
- ➜ **Data panel beside the chart** — every hovered value (price, VWAP bands, Volume Profile, EMAs, each study, Volume, Delta, CVD, the swing point and swing levels) in one fixed column to the right of the plot, in larger type, instead of a window that jumped from one side of the chart to the other over the candles; it shows the latest bar when the mouse is off the chart ("Latest bar" / "At the cursor"), scrolls when there is more than fits, and folds to a slim Data tab with the chevron, giving the chart the width back; the choice is remembered; folded, each row shows one line of its live values in its top-right corner (price O H L C, RSI(2), FullK / FullD, RSI(13), MoneyFlowIndex, Vol / VolAvg...) for the cursor's bar or the latest, in fixed places, without the fixed levels
- ➜ **Crosshair** — a cyan dashed crosshair with a faint glow instead of a plain grey line: the upright line through every row, a flat line across the row under the mouse with that row's value tagged on its own right-hand scale (price on price, 0-100 on RSI...), the bar's time tagged on the bottom axis ("11/27 3:10 PM", the date alone on daily bars), and a glowing dot in each line's own colour where the bar crosses it (EMAs, RSI, FullK / FullD, MFI, Vol / VolAvg, CVD...); folded rows get no dots
- ➜ **Data panel keeps the candle you stopped on** — the last candle the cursor rested on (~0.4 s) stays in the Data panel when the mouse leaves the chart ("Stopped at 11/26 10:49 AM · Esc to clear"), so its details can be scrolled; crossing other candles quickly on the way does not replace it; back on the chart it follows the cursor again; Esc returns it to the latest bar; nothing is drawn on the chart
- ➜ **Pin a candle** — `←` / `→` pin a candle in the Data panel ("Pinned · Esc to let go") and step it one bar, marked by a solid violet line that follows zoom and pan; Esc or a click on the chart lets go. A click never pins (it left a stray line after ordinary clicks)
- ➜ **Measure** — hold Shift and drag on any row: a green box going up (red going down) with the move ("+68.37 (+1.51%)", the % on the price row only), the bars and the time between the two points ("6 bars · 30m"); gone on release, and Plotly never zooms
- ➜ **Settings by name** — ⚙ Settings ▾ lists each setting by name with how many are on (Chart · Price · Swings · Oscillators · Volume · Order Flow); each opens on its own window titled with its name, not one window holding everything. No sentences in the settings: every explanation, summary and status sits behind the ⓘ beside the study's name
- ➜ **Study sets** — a Sets strip at the top of the ⚙ Settings ▾ list: Order flow (swing count, Volume Delta, CVD, CVD Divergence), Momentum (RSI(2), RSI(13), StochRSI, MFI) and Candles only; one click shows exactly that set and turns every other study off. Name and save your own (kept in this browser), delete with its ×
- ➜ **Resize rows** — drag the gap between two chart rows (a cyan line shows on hover) to give one more height and the other less, never under 40 px; the sizes are remembered, and a double-click on any gap puts every row back
- ➜ **Chart keys** — `F` fullscreen on and off; `←` / `→` step the pinned candle one bar (with nothing pinned they start on the latest bar); `Esc` lets go. Not while typing in a box
- ➜ **Price scale follows the candles** — a sideways pan or a zoom always refits the price scale to the candles on screen, even when the hand drifts up or down (that drift used to freeze the scale and squash the candles into a strip on the next zoom); only a drag straight up or down keeps the scale where it was left, until auto / reset; panning into either end of the data stops there and keeps the view's width (each pan into the first bar used to narrow it, down to two candles)
- ➜ **Smooth chart movement** — the cursor and Data panel update once per screen frame (60 fps; it lagged ~40 ms a move); the mouse wheel zooms time only, around the mouse, with the price scale fitted in the same draw (Plotly's own wheel zoom scaled the price axis on every click and the fit snapped it back); the price row always keeps at least 35% of the chart, and row sizes saved before that floor are dropped once
- ➜ **Timeframe switch in place** — picking 1m / 3m / 5m … keeps the chart on screen (full screen too) while the new bars load, with a quiet "Loading 3m…" beside the buttons instead of the big dial, then redraws in place; it used to swap the whole page for the dial, which dropped full screen and felt like a reload. Run Backtest still shows the dial
- ➜ **Fold any study row** — click a study's label (▾ RSI (2), ▾ StochRSI, ▾ VolumeAvg...) to fold its row to a slim bar (▸) and give its height to the others; click again to open it; folded rows are remembered; rows never squeeze below a readable height -- past that the page scrolls, so more studies always have room
- ➜ **Cleaner swing marks** — each swing's dotted box stays in the price row (its edges used to run down through every study and read as two stray dotted lines in CVD); the ⓘ Swing key tag is off the chart, and what it said is in the Legend menu: 10 Leg 1, 2, 3 · 3 Leg i, ii, iii · 1 Leg a, b, c · HH / HL / LH / LL, plus Volume Breakeven and 50% Equilibrium when Swing levels is on
- ➜ **Market Grid settings cover every column group** — Volume (VolumeAvg length, shared with the chart), Breakout zone · VWAP (deviations and colours), Levels · Volume Profile (rows, value area, and each timeframe's profile days), Swing (10 / 3 / 1 Leg deviations), Order flow (Volume Delta filter and colours, CVD, CVD Divergence thresholds); each group's switch shows or hides its columns. The grid's swings, and so its Swing and CVD Divergence columns, now use the chart's ZigZag deviations instead of fixed defaults
- ➜ **Every study has its own settings** — opened step by step under Inputs / Levels / Colours: RSI(2), RSI(13) and MFI length, overbought, oversold and colours; StochRSI RSI length, K, D, slowing, levels and K / D colours (a changed length is worked out in the browser, held to the server's formulas by a parity test); Volume Delta's ±% filter and four colours; CVD bars / line and its colours; CVD Divergence on 10 Leg or 3 Leg swings, minimum and strong strength, Regular / Hidden on or off and its colours (the Market Grid's CVD Divergence column follows the same thresholds); Swing count's three deviations; Economic events high only or high + medium; **Days per interval** (5m 2 D, 1h 25 D …) has its own item at the top; each study has Reset, and everything is remembered
- ➜ **Backtest Config, step by step** — each of the ten sidebar sections (Data Source … Session Hours) folds open and shut on its numbered heading; folded, it shows what is set (5m, RSI Divergence, $100,000 · 1 contract, 10 Leg 0.1 · 3 Leg 0.05, the dates, the session) and the fold is remembered; the left rail opens a folded section before scrolling to it
- ➜ **Market Grid Columns** — a Columns button on Live state and Consolidated tape opens the column settings nested Bar (Time, OHLC, Volume) / Levels (Price zone, Resistance, Breakout, Equilibrium core · POC, Support floor) / Analysis (Trade, Swing, Order flow, Signal); a switched-off group's columns take no space, both tables share the choice, and it is remembered; the Last signal column shows two lines at most with the full sentence on hover, so a Live state row stays about 50px tall instead of stretching to ~200px
- ➜ **Top bar** — the sections sit in one segmented track; the open one is a raised tile with an accent underline instead of a glowing pill, and a hairline separates the bar from the page, in dark and light themes
- ➜ **Scanner and Calendar controls** — every dropdown on both pages uses the app's own style (raised field, chevron, hover and focus ring) instead of the browser default, and the underlined text links (Add a condition, Remove, Delete, Chart) are small ghost buttons
- ➜ **One design system** — neutral graphite surfaces (no navy or violet tint, no glows under cards); the main action on each screen (Run Backtest, Export Report, Play, Run scan, Done) is solid teal with dark text; everything selected (timeframes, sessions, AM/PM, time zones, tabs, interval rows, study settings) is the same teal ring over a soft teal fill instead of solid blue blocks; sidebar headings in one calm style with teal step numbers; the selected timeframe and session no longer pulse; chart colours (VWAP bands, StochRSI, deviation groups, sir's zone colours) are unchanged
- ➜ **Terminal look** — dark theme: a faint engineering grid behind every page, glass panels with a lit top edge (no corner marks), one teal light line under the header, a lit underline on the active tab, a soft glow under the main action; KPI values, panel numbers (Watchlist, Market Summary, Trade Statistics, Account Summary), chart OHLC, the status bar and the whole Backtest Console (dial numbers included) in Times New Roman; KPI and panel titles as small capitals; the sidebar Session Hours AM/PM is teal like every other selection (was orange); nothing animates
- ➜ **Futuristic controls** — dark theme: the main action on each screen (Run Backtest, Export Report, Load Data, Play) is a cut-corner plate with capital lettering; every other button (chart toolbar, Export Data, Pause, Reset, Studies) is a dark recessed key with a cyan edge that lights on hover; selected timeframes, tabs, sessions and AM/PM glow from inside; fields are recessed wells that light on focus; switches glow when on
- ➜ **Terminal detail** — dark theme: panel titles with a teal rule running out to the right, panel table headings as small capitals, a teal marker on the hovered table row, thin teal scrollbars, menus and pickers in lit glass, a cut-corner active tab, a lit spine down the open sidebar step, one teal focus halo and teal text selection
- ➜ **Backtest loading dial** — the Backtest page opens on a framed **Backtest Console**: a neon loading dial of its own (not the Market Grid's): blue glow rim, edge bars that brighten with the reading, a pink dashed ring that turns only while a run is working, a magenta-to-violet progress band with 0/25/50/75/100, a white pointer riding the band, the % to one decimal with IDLE / RUNNING / LOADING / COMPLETE under it, and a small equaliser that lights with the value; it starts at 0.0% (IDLE), a `BACKTEST · IDLE / RUNNING / COMPLETE` plate and a **Run Backtest** button under it; lit lines run from the dial to a **Run Config** panel (instrument, timeframe, data, strategy, range, session, capital, contracts, each with its icon, read live from the sidebar) and a **Sequence** panel whose three real steps (run strategy, load results, ready) glow as the run passes them, over a hatched progress bar; the saved configurations (name, Save, an ⓘ explaining them, Load) sit at the console's foot; before the first result the sidebar has no Run Backtest or saved configurations (the console has both), and they return to the sidebar once results are showing, as the way to re-run and save; pressing Run Backtest climbs it, then the charts appear; a re-run (or a timeframe switch) shows the dial over the chart; 100% only shows when a new result has actually arrived (a failed run keeps the old result and its error message)
- ➜ **New logo** — the owner's own artwork (a silver A with a rising blue arrow over candles), cropped to its rounded tile so no black corners show in the light theme, beside the name in the logo's colours (silver Auto, blue-to-violet Trader); the same tile is the browser tab and home-screen icon
- ➜ **Settings panel** — one **⚙ Settings** button (renamed from Studies, 2026-12-09) (with how many are on) replaces the two rows of study buttons over the chart, giving the chart that height; it opens a panel grouped Price (Economic events, VWAP, Volume Profile) / Swings / Oscillators / Volume, each study a switch with a one-line summary and a Settings button that opens its settings in place under it (VWAP bands, timeframe, colours, widths and styles; every Volume Profile option and its POC / VAHigh / VALow plots; oscillator inputs and levels; VolumeAvg length) -- no pop-ups, RSI holding RSI(2) and RSI(13), Order Flow holding Volume Delta, CVD (Bars / Line) and CVD Divergence; the old Indicators menu, which repeated it, is gone
- ➜ **New chart look** — study toggles are pills (filled blue when on, outlined when off, one click); the hover values sit in one docked **Data Window** on the side away from the cursor instead of a box beside every row; the Swing levels figures (ranges, buyers / sellers, Volume Breakeven, 50% Equilibrium) moved from boxes over the candles into that window for the swing under the cursor; every row header is the same outlined pill
- ➜ **Clean chart** — a **Swing count** box (on by default) hides the swing numbers, HH/LL tags and zigzag lines; with every box unticked the chart is the candles alone, and each box adds only its own lines
- ➜ **Picture icons in the top menu** — each section (Chart, Backtest, Market Grid, Strategy Lab, Analytics, Monthly Returns, Scanner, Calendar, Reports) has a full-colour picture in its own clearly different colour, not a line icon; the images are in `web/public/nav/`
- ➜ **Swing points on the real high / low** — each 10 Leg point sits on the highest high / lowest low of its own leg: back from the candle that confirmed the turn, forward only when a candle closes beyond it (the Close-confirmation rule unchanged); checked on 31 dates × 11 timeframes with `scripts/swing_report.py` (candles + swing count + swing levels per date, every point checked)
- ➜ **Composite on the chart** — sir's Macro (1h · 45m · 30m) / Meso (25m · 20m · 15m · 10m) / Micro (5m · 3m · 1m) / Global Volume Profile composite, one per session, as a setting (⚙ Settings → Price → Composite, off by default; its page has a colour key of every line): gold dashed Global POC (tier-balanced 50 / 35 / 15) with the Macro (orange), Meso (cyan) and Micro (lime) POCs named beside it (the current session's names and prices also at the chart's right edge, so they show at any zoom), blue Anchor zone when Macro and Meso converge, violet value-overlap lines and the regime at each session's start; hover the gold line for every number (tier POCs, ε = 0.20 × ATR(14) 15m, ΔPOC, R overlap, skew). Each timeframe is profiled over its session only; on a live run it redraws on every new candle. Formulas in `web/src/lib/composite.ts`
- ➜ **1-minute 10 Leg is 1.5× the setting** — on 1m candles a pullback must be bigger than about 9 /ES points (0.15%) to start a new 10 Leg point instead of 6 (0.10%), so a rise with 10–12 point pullbacks is one 10 Leg, as on 3m/5m (sir, 19 Dec 2024); every other timeframe uses the setting unchanged
- ➜ **A new swing is counted from its 0** — when a swing flips, the higher highs / higher lows (or lower lows / lower highs) the move made before the close that broke the old swing are its points 1, 2, 3…, not one "1" at the breaking candle (6 Jan 2022 1m, 10:12 → 12:45: one "1" before, 1–7 now); on the 31 test dates swings stopping at 1 fell from 38% to 28% and 10 Leg points rose from 5,133 to 7,432; `scripts/swing_report.py` also lists every swing in order (direction, count reached, levels, each point)
- ➜ **Long legs split by structure** — a 10 Leg leg with more than 5 small waves (sir's "vi") is not one leg: its small turns become 10 Leg candidates, and inside it the swing follows the structure: a pullback that turns into its own trend (a failed push, then a close beyond its extreme) ends the swing (sir, 6 Jan 2022 1m: xv ends it, xvi–xx are 1–5); a pullback of more than 5 turns that turns back is a swing of its own; on the way to the next point a lower high then a close below the last small low ends the swing at its extreme. Steps that stay below the swing's last high (3 must close past 1) stay 3 Leg. One candle holds one point. 31 test dates: 10 Leg points 5,133 → 14,108, 341/341 charts on the real highs/lows. On the chart every number and its HH / HL / LH / LL tag are placed as one block, on every level (10, 3 and 1 Leg), moved out of a crowd, never hidden, and spaced for the price range on screen (also after stretching the price axis)
- ➜ **Smooth drag on long charts** — the chart draws only what is on screen plus one screen-width each side (candles, lines, swing numbers, tags, titles, boxes); the rest appears when the view settles. 2 days of 1m: 76,547 → 5,277 points per redraw, 831 → 66 labels, ~0.8 s → ~0.1 s per drag step. The crosshair finds the swing points under the cursor in one pass (it re-read every candle per point on every mouse move)
- ➜ **Chart starts at the Globex open** — with the 5:00 PM – 4:00 PM CT session, picking a date loads from 5:00 PM CT the evening before (as the Market Grid and the swing reports do), not from midnight; the swing count depends on where the data begins, so 2 Aug 2024 3m now counts to 19 on the chart, as in the report
- ➜ **Exact candle times for 2024–25 history** — the vendor's ES files stamp each 1-minute candle at its close from 28 Jun 2024; the CSV loader moves them back one minute so every time is exact
- ➜ **3 Leg numbers always shown** — each 3 Leg number is drawn unless it would land on top of another number; a crowded stretch no longer hides them all
- ➜ **One date format** — every date field, Export Data included, uses the app's calendar picker and reads "2 Dec 2026"; Export Data opens on the last weekday (Friday on a Monday or weekend)
- ➜ **Bollinger Bands removed** at sir's request (2026-11-27): gone from the chart, its menu, the readout and Export Data
- ➜ **EMA Cluster** — a Price study: a box over the price range of each run where EMA 9, 20 and 50 are in compression, edged green when price broke out upward, red downward, grey not yet (first close outside the range within 20 bars). Hover a candle and the Data panel adds the cluster: its bars and times, range, breakout and how far price went past the edge. On /ES and /MES from 1m to 1h the zone table decides, from |EMA 9 − EMA 20| as a multiple of ATR(14) by default (or in points): Compression, Neutral (between zones), Healthy trend or Overextended. On 3m and above 1h there are no zones: (highest − lowest of the three EMAs) ÷ EMA 50 at or under that timeframe's δ (3m, 2h, 4h, Daily, Weekly each set in the gear, 0.05% by default) is a tight cluster. The Data panel's EMA Cluster box gives the spread, EMA 9 − EMA 20 in points and ticks, the ATR multiple and the zone with what decided it; also in the Market Grid as an EMA Cluster column (each timeframe's newest candle, its zone and ATR multiple, the hover giving the points and spread) and in Export Data as five columns — EMA spread %, EMA 9 − EMA 20, ATR(14), vs ATR(14) and EMA Cluster — coloured as in the app, and following the EMA Cluster gear (zones by ATR(14) or points, the timeframe's δ)
- ➜ **Elliott Wave in plain words** — pointing at a pattern names it ("Impulse, 5 waves up"), its times and prices, whether it is confirmed or not fully checked and why ("waves 1, 3 and 5 are too small to check for 5 waves of their own" instead of "undecidable · IMP-02"), and each Fibonacci ratio the engine measured against the reference's guide values ("Wave 2 = 60% of wave 1 (guide 50 · 61.8 · 76.4 · 85.4%, nearest 61.8%)"); "undecidable" reads "not fully checked" throughout. The engine's rules are unchanged: a finer support scale was tried so the smallest patterns could be checked, and dropped, because under the reference's own subdivision rule almost every one then fails (14 impulses down to none)
- ➜ **Tab strip fills its space** — CVD Divergences sits second, after Chart, so it is always on the strip; when the next tab is too wide for the space left before "…", a later tab narrow enough is shown there instead, so no gap a tab fits is left empty
- ➜ **A more elegant Data panel** — each section is a soft rounded card with a small uppercase title over a hairline, grey labels against bright, aligned values, and the status (At the cursor / Pinned / Latest bar) as a pill with a live dot; numbers stay in Times New Roman
- ➜ **CVD Divergence in the Data panel** — hover any candle and a CVD Divergence box names the divergence it sits in (or the last one before it): bullish / bearish and its kind, the two swing points it joins with their swing and count ("Swing B · 3 Leg ii (high)"), from and to time, price and CVD at both ends in words ("higher high" / "lower high"), strength, length in candles, the next timeframe up's trend, "Also on": the other timeframes with a divergence the same way over the same time ("3m · 5m", or "this timeframe only"), and what it may mean; divergences can now be found on 1 Leg too (every turn of the 10, 3 and 1 Leg counts), beside 10 Leg and 3 Leg; under it, a "Divergences per timeframe" table (Timeframe · 10 Leg · 3 Leg · 1 Leg) gives how many divergences every timeframe from the run's own up to 1D has on each count, found ones in green, zeros grey, with which count the chart draws ("Drawn on the chart: 10 Leg only"); the full list is the **CVD Divergences** tab: every timeframe from 1m to 1D — on real data (Schwab, CSV) the ones finer than the run too, built from the run's own 1-minute candles (loaded once per run); on the demo data, which is made separately for each timeframe, only the run's own and larger, with a line saying so; tiles for total, bullish, bearish, strong and timeframes with one, filters by timeframe and by 10 / 3 / 1 Leg, and one table row per divergence — timeframe and count, type, from and to point under their swing, the bigger points it sits inside, the time, price and CVD at both ends with what each did, strength; a 1 Leg divergence already found on 10 or 3 Leg is listed once, under the bigger count; the Volume Delta box adds Buyers and Sellers contracts with their share and the candle's strength ("not strong (under ±60%)"), the CVD box adds when the count began, who is in control, the last 5 candles' change and the session's high / low so far; (run on 1m to see them all); the Legend now names every line on the chart, dotted or dashed — Swing ends here, swing box, alerts, events, drawn lines, OverBought / OverSold, each Volume Delta and CVD colour, Delta Avg, Peak / Low / take-overs, session start, zero line, both divergences and the confluence bar — and opens to the right so its colour samples are no longer cut off; pointing at a swing dot or trade marker gives a dark pop-up in plain words ("3 Leg high i", "Price 5,054.00") instead of a white box with "(3L) … @"; Peak / Low are only named on the real highest / lowest CVD on screen (a bar at the edge made the runner-up read as Peak), and the Buyers / Sellers and Peak labels keep clear of the row titles
- ➜ **Order flow you can read** — Volume Delta bars under the 60 % filter are grey (not a signal); only blue (buyers past +60 %) and orange (sellers past −60 %) stand out, and on every timeframe and zoom the strongest of them on screen are labelled "Buyers 86%" / "Sellers 90%" (the winning side's share of the candle's contracts), buying words over their bars and selling words under theirs, spaced so they never overlap; the CVD row stays clean bars with a few words: "Peak +45.1K" and "Low −18.4K" at the strongest buying and selling on screen, and "Buyers took over" / "Sellers took over" where CVD crossed zero and stayed for 5 candles (switch: peak, low and take-overs), each in its own hue — amber, violet, green, red — apart from the bars; extras on both rows (switches: average line and summary · session lines and summary): a dotted 20-candle average of Delta, a top-right box on Delta ("On screen: Buyers 52% · Sellers 48% · Net +784") and on CVD ("Since 8 AM: +4.8K · buyers in control"), and a faint line labelled "8 AM start" (6 PM / 12 AM) where CVD begins again; a divergence is a thin dotted line with a small "Bearish divergence" / "Bullish divergence" label, and pointing at it gives the plain-words reading ("Higher high on weaker buying: rise may end"), its strength and the next timeframe up's trend ("15m trend up, against it": its last completed candle against its 20 EMA) as context, never hiding a divergence; Delta's latest value carries its sign (+152 buyers ahead); the explanations are in each study's ⓘ; the Excel export greys the same bars
- ➜ **Order flow built on 1-minute candles** — Volume Delta is measured on each 1-minute candle and added up into every larger one, so a 5-minute candle's Delta is exactly its five 1-minute Deltas, and 15m, 1h and Daily match the same way; CVD and CVD Divergence follow on the chart, in Export Data and in the Market Grid. Where no minutes are available (synthetic data, Daily older than 90 days) a candle keeps its own estimate
- ➜ **Volume Delta, Cumulative Volume Delta and CVD Divergence** (sir's order-flow studies) — one **Order Flow** chip beside VolumeAvg: its box switches all three, its gear picks them one by one; CVD is drawn as bars (cyan above zero, pink below) with each divergence's swing-point bars wide and gold to mark the confluence, or as a line (Bars / Line in the gear); CVD Divergence draws on the CVD row when that row is on and on price only without it, and CVD Divergence's ⓘ in its settings says how many the chart has, whether any are in view and the newest; Delta and CVD rows carry grid lines and a numbered scale; two chart rows: Delta per candle (buyers − sellers, estimated from where the candle closed, as Schwab sells no bid/ask volume) in green / red, blue / orange past ±60 % of the candle's volume; CVD, its running total, restarting at 6 PM, midnight and 8 AM ET; divergences between consecutive 10 Leg swing highs or lows in one session (Hidden / Regular, Bullish / Bearish), scored |ΔCVD| ÷ VolumeAvg(20), under 1.5 skipped, over 3 marked strong; also in Export Data as Volume Delta, Delta % and CVD, and in the Market Grid's Live state under an "Order flow" heading: each timeframe's newest Volume Delta, Delta %, CVD and its newest CVD Divergence with strength and time
- ➜ **Zoomed live chart keeps moving** — a view zoomed or dragged to the newest candle slides along as new candles arrive (it used to freeze at the moment of the zoom while candles landed off-screen); a view scrolled back into the past stays where it was left
- ➜ **Export Report in the chart's time zone** — the HTML report's chart, swing boxes, trade log and pattern tables print their times in the sidebar's ET / CT / MT / PT, marked "Times in CT" at the top; the CSV / Excel / PDF / Word trade logs too; daily bars stay as they are, as on the chart
- ➜ **Smoother zoom and pan** — a burst of wheel steps rebuilds the chart once, after it ends, and swing points find their candle without re-reading every candle; on 1m x 5 days the zoom freeze dropped from about 3s to 1.2s
- ➜ **Equity that adds up** — a closed trade's profit or loss now reaches the account's cash, so the Equity Curve ends at the reported balance and Max Drawdown, Sharpe, Balance History and the Market Grid's portfolio value are measured on it; Monthly Returns counts a run's first month from the starting capital (a run inside one month used to show nothing); the Equity Curve's scale fits the account instead of starting at $0
- ➜ **Offline copy of the app** — one HTML file holding the whole app and a recorded date range (every chart and timeframe 1m–1h, Run Backtest for any dates inside it, every results tab), opening in Chrome with no server, login or internet; made with one command, `web/offline-export/make_offline.sh <start> <end> <out.html>`
- ➜ **Elliott Wave readability** — the chart's title sits on its own line clear of the range buttons and toolbar; wave numbers are larger, boxed in their wave's colour and no longer faded when undecidable; strategy and engine version moved to the side panel
- ➜ **Chart templates and settings on the server** — Save menu → Templates: name the whole chart setup (chart style, VWAP levels, Volume Profile, Volume Avg, colours, which studies are on), apply it in one click, star one to open every chart with it; chart settings, time zone, watchlist, price alerts, favourites and journal are kept on the server, so every browser with the link shows the same; a change saved in another tab is loaded, not overwritten, and the app says so; a change made just before closing the tab is saved on the way out too
- ➜ **Chart polish** — RSI / StochRSI / MFI rows print their numbers inside the row (20 · 50 · 80) so stacked rows no longer overprint; the Eraser says why it is idle until something is drawn; Chart keeps the settings sidebar open until the first run; the second Analytics menu item is now Monthly Returns
- ➜ **Chart in your time zone** — the chart follows Session Hours' ET / CT / MT / PT: time axis, hover Date, swing points, trades and extended-hours shading; daily and longer candles keep their dates
- ➜ **Swing levels on the chart** — every swing gets a thin breakeven line (green = buyers in control, red = sellers) over a light band to its 50% Equilibrium, and a small box: the swing's range per level (Range - 10 Leg (1-4) | 3 Leg (i-vii) | 1 Leg (a-b)), Buyers / Sellers %, Volume Breakeven, 50% Equilibrium; hovering a swing point shows only that point's own leg; the title's Dominant % uses the same Buyer Control rule; "Swing levels" checkbox turns it off
- ➜ **Swing levels in the Market Grid** — Live state shows each timeframe's newest swing: Swing, Swing High, Swing Low, Swing Volume, Volume Breakeven, 50% Equilibrium, Buyer Control
- ➜ **Tools** — five chart types, Fibonacci and drawing tools, Compare, four-chart layout
- ➜ **Economic calendar** — a Calendar page with the official US release schedules (BEA: GDP, PCE, trade; the Federal Reserve: every FOMC statement at 2:00 PM ET, projections marked; BLS: CPI, jobs, PPI with a contact address in the git-ignored config/credentials.yaml (`calendar: bls_contact:`), since BLS refuses anonymous automated requests), refreshed daily and kept when a source fails; impact filter, each source's status, events added by hand; dotted amber (high) and sky (medium) lines on the chart with short labels (FOMC 14:00, GDP, PCE 08:30), switched under Indicators. Dates and times only: official schedules publish no forecasts or results
- ➜ **Futures scanner** — a Scanner page in the header: conditions on each symbol's newest bar (RSI(2) / RSI(13) / StochRSI / MFI above, below or crossing a level, price change over N bars, volume against its 20-bar average, N-bar high or low breakout, close against VWAP and its bands), all or any of them, on any timeframe, up to 25 symbols (one data request each); matches first, every condition's value shown, Chart opens the symbol; values computed with the chart's own indicator code; scans can be saved (they follow the account's settings) and re-run every 1, 5 or 15 minutes
- ➜ **Research tab** — Walk-forward: the dates cut into equal windows, each test window traded with the settings the Strategy Optimizer picked on the windows before it (never on the test data), joined into one unseen-data equity curve with a walk-forward efficiency; runs in the background with progress and Cancel. Monte Carlo on the current run's trades (shuffled and resampled, seeded): spread of final P&L and drawdown, chance of a loss, an equity fan. Compare: up to four saved runs side by side, metrics and equity curves in clearly different colours
- ➜ **Paper Trading tab** — start a paper session (no real orders, said on screen), place orders by hand: market, limit, stop, stop-limit, a trailing stop, and brackets (target and stop loss in ticks, waiting for the entry, one cancelling the other); working orders with Cancel; the order guard's limits still apply; a risk / reward calculator from each contract's own tick value. Fills never flatter: a gap fills at the open, a limit never worse than its limit, and when one bar reaches both a target and a stop the stop fills first
- ➜ **Price alerts watched by the server** — the chart's Alert levels are checked on the server every 5 s against the live price (Schwab stream, or a quote every 15 s), with the app closed too; each fires once (kept in the database, so a restart cannot repeat it) and the app announces it: a notice in the corner, a short tone, and a desktop notification once allowed; one that fired while the app was closed is shown when it next opens. Condition alerts too: on the Scanner page, Alert me when this matches turns any scan (RSI / StochRSI / MFI levels and crossings, breakouts, unusual volume, VWAP bands) on up to 10 symbols into an alert the server checks every minute on the newest closed bar, once per symbol or on every bar it holds
- ➜ **Live strategy signals** — on a live run the strategy keeps going on every bar that closes after the backtest (never the forming bar, so a signal never moves or disappears), with the backtest's own rules for when a signal changes the position; drawn as diamonds labelled LIVE BUY / LIVE SELL, ringed green / red, and the newest is named beside the LIVE chip
- ➜ **Live** — on Schwab data the server holds one Schwab stream (1-minute bars plus quotes for the forming minute) and the chart reads it, from every 2 s, slower only when a big chart is heavy to redraw; LIVE · STREAMING beside the instrument; if the stream drops, the app goes back to asking Schwab every 15 s by itself and says LIVE · POLLING

<br>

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

<br>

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

<br>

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

<br>

---

## 📂 Folder Structure

> [!TIP]
> **Every name below is a link.** Click a folder to open it, or a file to read
> it. Each directory also carries its own README explaining what it holds and why.

<details>
<summary><b>Full directory tree</b> — every file and folder, each name a link</summary>
<br>

<pre>
<a href=".">trading-platform</a>
|------------▶  <a href="src">src</a>   <i>the engine — no HTTP, no React, no framework</i>  <b>61</b>
|               |------------▶  <a href="src/analysis">analysis</a>   <i>reading the market</i>  <b>22</b>
|               |               |- - - ▶  <a href="src/analysis/candlestick_patterns.py">candlestick_patterns.py</a>
|               |               |- - - ▶  <a href="src/analysis/chart_patterns.py">chart_patterns.py</a>
|               |               |- - - ▶  <a href="src/analysis/indicators.py">indicators.py</a>
|               |               |- - - ▶  <a href="src/analysis/regime.py">regime.py</a>
|               |               |- - - ▶  <a href="src/analysis/swing_identification.py">swing_identification.py</a>
|               |               └- - - ▶  <a href="src/analysis/zigzag.py">zigzag.py</a>
|
|               |               └------------▶  <a href="src/analysis/elliott_wave">elliott_wave</a>   <i>wave detection, rules and hierarchy</i>  <b>14</b>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/combination.py">combination.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/correction.py">correction.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/diagonal.py">diagonal.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/hierarchy.py">hierarchy.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/impulse.py">impulse.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/measurements.py">measurements.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/models.py">models.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/momentum.py">momentum.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/pipeline.py">pipeline.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/pivots.py">pivots.py</a>
|               |                               |- - - ▶  <a href="src/analysis/elliott_wave/triangle.py">triangle.py</a>
|               |                               └- - - ▶  <a href="src/analysis/elliott_wave/validation.py">validation.py</a>
|
|               |------------▶  <a href="src/strategies">strategies</a>   <i>turning a reading into a decision</i>  <b>8</b>
|               |               |- - - ▶  <a href="src/strategies/base_strategy.py">base_strategy.py</a>
|               |               |- - - ▶  <a href="src/strategies/breakout.py">breakout.py</a>
|               |               |- - - ▶  <a href="src/strategies/ma_crossover.py">ma_crossover.py</a>
|               |               |- - - ▶  <a href="src/strategies/regime_adaptive.py">regime_adaptive.py</a>
|               |               |- - - ▶  <a href="src/strategies/rsi_divergence.py">rsi_divergence.py</a>
|               |               └- - - ▶  <a href="src/strategies/rsi_mean_reversion.py">rsi_mean_reversion.py</a>
|
|               |------------▶  <a href="src/backtesting">backtesting</a>   <i>replay engine and the shared market clock</i>  <b>8</b>
|               |               |- - - ▶  <a href="src/backtesting/engine.py">engine.py</a>
|               |               |- - - ▶  <a href="src/backtesting/metrics.py">metrics.py</a>
|               |               |- - - ▶  <a href="src/backtesting/multi_replay.py">multi_replay.py</a>
|               |               |- - - ▶  <a href="src/backtesting/replay_engine.py">replay_engine.py</a>
|               |               |- - - ▶  <a href="src/backtesting/results.py">results.py</a>
|               |               └- - - ▶  <a href="src/backtesting/trade_quality.py">trade_quality.py</a>
|
|               |------------▶  <a href="src/broker">broker</a>   <i>what a fill actually costs</i>  <b>5</b>
|               |               |- - - ▶  <a href="src/broker/base_broker.py">base_broker.py</a>
|               |               |- - - ▶  <a href="src/broker/paper_broker.py">paper_broker.py</a>
|               |               └- - - ▶  <a href="src/broker/rithmic_broker.py">rithmic_broker.py</a>
|
|               |------------▶  <a href="src/data">data</a>   <i>providers, and one shared resampler</i>  <b>12</b>
|               |               |- - - ▶  <a href="src/data/base_provider.py">base_provider.py</a>
|               |               |- - - ▶  <a href="src/data/csv_provider.py">csv_provider.py</a>
|               |               |- - - ▶  <a href="src/data/external_csv_provider.py">external_csv_provider.py</a>
|               |               |- - - ▶  <a href="src/data/resample.py">resample.py</a>
|               |               |- - - ▶  <a href="src/data/rithmic_provider.py">rithmic_provider.py</a>
|               |               |- - - ▶  <a href="src/data/sample_data.py">sample_data.py</a>
|               |               └- - - ▶  <a href="src/data/schwab_provider.py">schwab_provider.py</a>
|
|               └------------▶  <a href="src/live">live</a>   <i>live loop (experimental)</i>  <b>3</b>
|                               └- - - ▶  <a href="src/live/trader.py">trader.py</a>
|------------▶  <a href="api">api</a>   <i>the FastAPI service</i>  <b>32</b>
|               |------------▶  <a href="api/routers">routers</a>   <i>REST endpoints and the replay socket</i>  <b>8</b>
|               |               |- - - ▶  <a href="api/routers/backtests.py">backtests.py</a>
|               |               |- - - ▶  <a href="api/routers/data_export.py">data_export.py</a>
|               |               |- - - ▶  <a href="api/routers/meta.py">meta.py</a>
|               |               |- - - ▶  <a href="api/routers/optimize.py">optimize.py</a>
|               |               |- - - ▶  <a href="api/routers/replay.py">replay.py</a>
|               |               └- - - ▶  <a href="api/routers/schwab.py">schwab.py</a>
|
|               |------------▶  <a href="api/schemas">schemas</a>   <i>request and response models</i>  <b>7</b>
|               |               |- - - ▶  <a href="api/schemas/backtest.py">backtest.py</a>
|               |               |- - - ▶  <a href="api/schemas/elliott_wave.py">elliott_wave.py</a>
|               |               |- - - ▶  <a href="api/schemas/optimize.py">optimize.py</a>
|               |               |- - - ▶  <a href="api/schemas/replay.py">replay.py</a>
|               |               └- - - ▶  <a href="api/schemas/schwab.py">schwab.py</a>
|
|               |------------▶  <a href="api/report">report</a>   <i>charts rendered on the server</i>  <b>3</b>
|               |               └- - - ▶  <a href="api/report/report.py">report.py</a>
|
|               └------------▶  <a href="api/export">export</a>   <i>CSV · XLSX · PDF · DOCX</i>  <b>4</b>
|                               |- - - ▶  <a href="api/export/formats.py">formats.py</a>
|                               └- - - ▶  <a href="api/export/report_export.py">report_export.py</a>
|------------▶  <a href="web">web</a>   <i>the React dashboard</i>  <b>92</b>
|               |------------▶  <a href="web/src/features">features</a>   <i>replay, backtest and export pages</i>  <b>5</b>
|
|               |------------▶  <a href="web/src/components">components</a>   <i>shared UI</i>  <b>34</b>
|
|               └------------▶  <a href="web/src/lib">lib</a>   <i>pure logic, unit-tested away from React</i>  <b>49</b>
|                               |- - - ▶  <a href="web/src/lib/api.ts">api.ts</a>
|                               |- - - ▶  <a href="web/src/lib/bandAgreement.test.ts">bandAgreement.test.ts</a>
|                               |- - - ▶  <a href="web/src/lib/bandAgreement.ts">bandAgreement.ts</a>
|                               |- - - ▶  <a href="web/src/lib/chartAxis.test.ts">chartAxis.test.ts</a>
|                               |- - - ▶  <a href="web/src/lib/clock.test.ts">clock.test.ts</a>
|                               |- - - ▶  <a href="web/src/lib/clock.ts">clock.ts</a>
|                               |- - - ▶  <a href="web/src/lib/dayRange.test.ts">dayRange.test.ts</a>
|                               |- - - ▶  <a href="web/src/lib/dayRange.ts">dayRange.ts</a>
|                               └- - - ▶  <i>+41 more</i>
|------------▶  <a href="tests">tests</a>   <i>what every number on screen rests on</i>  <b>37</b>
|               |- - - ▶  <a href="tests/test_api_provider_errors.py">test_api_provider_errors.py</a>
|               |- - - ▶  <a href="tests/test_engine.py">test_engine.py</a>
|               |- - - ▶  <a href="tests/test_follow_live_matrix.py">test_follow_live_matrix.py</a>
|               |- - - ▶  <a href="tests/test_indicator_correctness.py">test_indicator_correctness.py</a>
|               |- - - ▶  <a href="tests/test_multi_replay.py">test_multi_replay.py</a>
|               |- - - ▶  <a href="tests/test_provider_timeframes.py">test_provider_timeframes.py</a>
|               |- - - ▶  <a href="tests/test_daily_weekly.py">test_daily_weekly.py</a>
|               └- - - ▶  <i>+30 more</i>
|------------▶  <a href="docs">docs</a>   <i>architecture, rules and guides</i>  <b>22</b>
|               |- - - ▶  <a href="docs/API_GUIDE.md">API_GUIDE.md</a>
|               |- - - ▶  <a href="docs/Design Document.md">Design Document.md</a>
|               |- - - ▶  <a href="docs/CONFIGURATION.md">CONFIGURATION.md</a>
|               |- - - ▶  <a href="docs/DEVELOPER_GUIDE.md">DEVELOPER_GUIDE.md</a>
|               |- - - ▶  <a href="docs/ELLIOTT_WAVE.md">ELLIOTT_WAVE.md</a>
|               |- - - ▶  <a href="docs/ELLIOTT_WAVE.md">ELLIOTT_WAVE.md</a>
|               └- - - ▶  <i>+10 more</i>
|------------▶  <a href="config">config</a>   <i>settings and credential templates</i>  <b>3</b>
|               |- - - ▶  <a href="config/credentials.yaml.example">credentials.yaml.example</a>
|               └- - - ▶  <a href="config/settings.yaml">settings.yaml</a>
|------------▶  <a href="db">db</a>   <i>SQLite schema, connection and the result repository</i>  <b>5</b>
|               |- - - ▶  <a href="db/schema.sql">schema.sql</a>
|               |- - - ▶  <a href="db/connection.py">connection.py</a>
|               └- - - ▶  <a href="db/backtests.py">backtests.py</a>
|------------▶  <a href="data">data</a>   <i>bundled samples, downloads, and saved results</i>  <b>18</b>
|------------▶  <a href="scripts">scripts</a>   <i>CLI entry points and the local launcher</i>  <b>5</b>
|               |- - - ▶  <a href="scripts/download_rithmic_data.py">download_rithmic_data.py</a>
|               |- - - ▶  <a href="scripts/generate_data.py">generate_data.py</a>
|               |- - - ▶  <a href="scripts/run-autotrader.cmd">run-autotrader.cmd</a>
|               └- - - ▶  <a href="scripts/run_backtest.py">run_backtest.py</a>
|------------▶  <a href="reports">reports</a>   <i>generated output</i>  <b>3</b>
                └------------▶  <a href=".github/workflows">workflows</a>   <i>CI and deploy</i>  <b>3</b>
                                |- - - ▶  <a href=".github/workflows/ci.yml">ci.yml</a>
                                |- - - ▶  <a href=".github/workflows/deploy.yml">deploy.yml</a>
                                └- - - ▶  <a href=".github/workflows/oauth-logs.yml">oauth-logs.yml</a>
</pre>

</details>

<br>

---

## 🚀 Getting Started

### ◆ Prerequisites

| Requirement | Notes |
|---|---|
| 🐍 **Python 3.12** | **Not 3.14** — `pandas_ta` breaks on it and produces a test failure that looks real but is not |
| 🟢 **Node.js 20+** | For the dashboard |
| 🔑 **Schwab credentials** | Only for live data. CSV and synthetic sources work without any |

### ◆ 1 · Clone and install

```bash
git clone https://github.com/wealthwise-advisors/trading-platform.git
cd trading-platform

py -3.12 -m pip install -r requirements.txt
cd web && npm install && cd ..
```

### ◆ 2 · Configure

```bash
cp config/credentials.yaml.example config/credentials.yaml
```

Fill in your Schwab app key and secret.

> [!CAUTION]
> **`credentials.yaml` and `schwab_tokens.json` are gitignored and must
> never be committed.** Five predecessor repositories hardcoded live credentials
> into source files, and every one had to be rotated. That is the cost this rule
> exists to avoid.

### ◆ 3 · Run it

```bash
# API  →  http://127.0.0.1:8000
py -3.12 -m uvicorn api.main:app --reload

# Web  →  http://localhost:5173
cd web && npm run dev
```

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

<br>

---

## 🧪 Testing & Quality

<div align="center">

![tests](https://img.shields.io/badge/tests-3%2C033-22c55e?style=flat-square)
![python](https://img.shields.io/badge/python-2%2C293-3776AB?style=flat-square&logo=python&logoColor=white)
![web](https://img.shields.io/badge/web-740-61DAFB?style=flat-square&logo=react&logoColor=white)
![coverage](https://img.shields.io/badge/coverage-83.2%25-0ea5e9?style=flat-square)
![gate](https://img.shields.io/badge/gate-70%25-7c6cf5?style=flat-square)

</div>

<br>

### ◆ Commands

Four checks. Each answers a different question, and none substitutes for another.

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

```bash
cd web
npx playwright install chromium   # once, ~110 MB
npm run test:e2e                  # ~90s, Chromium only
npm run test:e2e:ui               # pick and step through individual tests
npm run test:e2e:report           # open the report from the last failing run
```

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
| 🐍 **Python** | **1,730** | Engine · analysis · API · providers · replay · accounts |
| ⚛️ **Web** | **492** | Pure logic in [`lib`](web/src/lib) |
| 📦 **Total** | **2,026** | |
| 📊 **Coverage** | **83.2%** | `src` and `api`, measured on every push |

</div>

- ➜ **Gated at 70%**, deliberately below the current 83.2% — a threshold pinned to today's number gets lowered the first time it fails
- ➜ **Excludes the vendored Schwab client**, as [`ruff`](pyproject.toml) and `mypy` already do — it is third-party code nobody here will change
- ➜ **Runs in the same CI step as the tests**, so coverage cannot silently stop being measured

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

<br>

---

## 📦 Deployment

<div align="center">

[![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/wealthwise-advisors/trading-platform)
[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white)](.github/workflows)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml)
[![AWS EC2](https://img.shields.io/badge/AWS_EC2-FF9900?style=flat-square&logo=amazonec2&logoColor=white)](.github/workflows/deploy.yml)
[![Nginx](https://img.shields.io/badge/Nginx-009639?style=flat-square&logo=nginx&logoColor=white)](web/nginx.conf)

</div>

<br>

### ◆ The pipeline

<div align="center">
<img src="docs/assets/deploy.svg" alt="Pull request, CI, merge to master, deploy workflow and AWS EC2; the run then checks whether the served commit equals github.sha, confirming the deployment only if it does and failing otherwise" width="100%">
</div>

```
   push to master
        │
        ▼
   ┌──────────┐   green   ┌──────────┐   ┌──────────────┐   ┌─────────────┐
   │    CI    │ ────────► │  build   │ ─►│  ship to EC2 │ ─►│   VERIFY    │
   │  tests   │           │  images  │   │  compose up  │   │  which sha? │
   └──────────┘           └──────────┘   └──────────────┘   └──────┬──────┘
                                                                   │
                                    ┌──────────────────────────────┴───────┐
                                    ▼                                      ▼
                        sha == github.sha                        sha != github.sha
                        ✅ CONFIRMED                              ❌ RUN FAILS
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
> ```
> CONFIRMED: port 80 is served by 104bb20...
> ```
>
> - ➜ **It catches the silent failure** — a container that failed to restart, or a cached image, leaves the old build serving
> - ➜ **Without it, a deploy is green when nothing deployed** — the most expensive kind of green there is

<br>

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

- ➜ **The code repository stays small.** Cloning this one does not pull 433 MB of bars
- ➜ **Docker images stay lean.** None of the market data enters a build
- ➜ **[sample](data/sample) is enough to run everything** — 5,000-row slices ship with the code, so the tests and a first run need no download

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
> ```bash
> git show archive/legacy-2026-08-28:legacy/README.md      # read it, without restoring
> git checkout archive/legacy-2026-08-28 -- legacy/        # restore the whole folder
> ```

<br>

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

<br>

---

## ⚠️ Disclaimer

> [!CAUTION]
> **This is analysis software. It is not investment advice, it does not manage money, and it does not place orders on your behalf.**

- ➜ **A backtest is a record, not a prediction** — it shows what a rule *would have done* on bars that already printed, over a period chosen in hindsight, knowing how it ended
- ➜ **Past performance does not indicate future results** — true of every backtest ever run, including every one in this repository
- ➜ **Futures trading carries substantial risk of loss** and is not suitable for every investor
- ➜ **You can lose more than you deposit** — leverage works in both directions
- ➜ **Costs are modelled, not complete** — commission, slippage and tick rounding are charged; partial fills, gaps, outages and rejected orders are not
- ➜ **Market data can be delayed, incomplete or wrong** — it arrives from third parties
- ➜ **Live order execution is not wired** — the live trading path is a deliberate stub and the Deploy button is disabled to match. A half-built order path that *looked* finished would be more dangerous than an honest gap
- ➜ **Nothing here should be traded with real money** without independent validation and your own understanding of the risk

<br>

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
