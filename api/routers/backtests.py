"""Backtest run + result sub-resource endpoints."""

import importlib.util
from datetime import datetime, time as time_type, timedelta
from zoneinfo import ZoneInfo

import pandas as pd
import requests
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from loguru import logger

from src.data.csv_provider import CSVDataProvider
from src.data.sample_data import generate_sample_data
from src.data.resample import (ALL_TIMEFRAMES, BAR_DAYS, TF_MINUTES, bar_anchor, bars_are_daily_or_longer,
                               is_daily_or_longer, resample_ohlcv, with_minute_price)
from src.data.econ_calendar import events_between
from src.data.stream_hub import hub as stream_hub
from src.data.warmup import load_warmup
from src.backtesting.engine import BacktestEngine
from src.backtesting.trade_quality import score_trades
from src.backtesting.live_signals import LiveSignalRunner
from src.backtesting.monte_carlo import monte_carlo
from src.analysis.candlestick_patterns import detect_candlestick_patterns
from src.analysis.chart_patterns import find_chart_patterns
from src.analysis.cluster_checks import add_trades
from src.analysis.cvd_cluster import find_clusters, trading_day
from src.analysis.indicators import with_minute_delta
from src.analysis.key_levels import key_levels
from src.analysis.swing_count import calc_swing_count
from src.analysis.elliott_wave import (
    DEFAULT_RATIO,
    DEFAULT_SCALES,
    DEFAULT_THETA_BASE,
)
from api.report.report import generate_html_report

from api.auth import PROTECTED
from api.deps import get_contract_spec, BASE_PRICES, ZONES
from api.strategy_registry import build_strategy
from api import store, serializers
from api.schemas.backtest import BacktestRequest
from api.schemas.chart_settings import ChartSettings
from api.schemas.elliott_wave import ElliottWaveResponse
from pydantic import BaseModel, Field, ValidationError

try:
    from src.data.external_csv_provider import ExternalCSVProvider
    _EXTERNAL_AVAILABLE = True
except Exception:
    _EXTERNAL_AVAILABLE = False
try:
    from src.data.schwab_provider import SchwabDataProvider
    _SCHWAB_AVAILABLE = True
except Exception:
    _SCHWAB_AVAILABLE = False
try:
    from src.data.rithmic_provider import RithmicDataProvider
    # rithmic_provider imports the vendor `rithmic` library lazily (inside
    # _ensure_apis()), so importing the provider proves nothing about whether
    # Rithmic can actually serve data. Probe the library itself, or the 400
    # guard below never fires and the ImportError surfaces mid-backtest.
    _RITHMIC_AVAILABLE = importlib.util.find_spec("rithmic") is not None
except ImportError:
    _RITHMIC_AVAILABLE = False

router = APIRouter(prefix="/backtests", tags=["backtests"])


def synthetic_start(start_date) -> datetime:
    """Where demo data opens: 09:30 on the first WEEKDAY of the range.

    The generator skips weekend days but keeps its clock running, so a range
    starting on a Saturday or Sunday used to open at Monday 00:00 -- the bar
    count assumes 6.5 hours a day, so a one-day 1m range ran 00:00-06:29 and a
    09:30-16:00 session kept none of it. The Chart page's 1m button moves the
    range to two days back, which on a Monday lands on Sunday, so the run
    failed and the chart never changed (2026-10-27).
    """
    start = datetime.combine(start_date, datetime.min.time()).replace(hour=9, minute=30)
    while start.weekday() >= 5:
        start += timedelta(days=1)
    return start


def run_window(start_date, end_date, session_start, session_end) -> tuple[datetime, datetime]:
    """
    First and last moment to load. An overnight session (end before start, e.g. Globex
    18:00-17:00 ET) that holds `start_date` opened the evening before: start there, as the
    Market Grid and the swing reports do. Starting at midnight cut that session in half,
    and the swing count -- which depends on where the data begins -- differed (2026-12-08:
    2 Aug 2024 3m counted to 19 in the report, 11 on the chart).
    """
    end = datetime.combine(end_date, time_type(23, 59))
    if session_start is not None and session_end is not None and session_end < session_start:
        # ... and it ENDS at the close on `end_date`: running on to 23:59 pulled in the first hours
        # of the next session (6 Jan 2022, one day: 5 Jan 5 PM -> 6 Jan 11 PM CT, 2026-12-13).
        close = datetime.combine(end_date, session_end) - timedelta(minutes=1)
        return datetime.combine(start_date - timedelta(days=1), session_start), close
    return datetime.combine(start_date, time_type(0, 0)), end


def _build_provider(data_source: str, symbol: str, timeframe: str,
                    start_date, end_date, spec: dict, session_start=None):
    """
    `session_start` only anchors resample bins (see ExternalCSVProvider._resample).
    Passing it keeps the backtest's bars on the same grid the replay uses; leaving
    it None keeps the calendar-day default, which is right for a 24-hour chart.
    """
    if data_source == "rithmic":
        if not _RITHMIC_AVAILABLE:
            raise HTTPException(400, "Rithmic data source unavailable — pyrithmic not installed.")
        return RithmicDataProvider(cache_dir="data/historical")
    if data_source == "schwab":
        if not _SCHWAB_AVAILABLE:
            raise HTTPException(400, "Schwab data source unavailable — check config/credentials.yaml.")
        # session_start was accepted here and then dropped on the floor for
        # Schwab, so the six timeframes it has to build itself came back on a
        # midnight grid while the replay built them on the session grid.
        provider = SchwabDataProvider(session_start=session_start)
        if not provider.is_authenticated():
            raise HTTPException(400, "Not authenticated with Schwab. Complete the auth flow first.")
        return provider
    if data_source == "external_csv":
        if not _EXTERNAL_AVAILABLE:
            raise HTTPException(400, "External CSV data source unavailable.")
        try:
            return ExternalCSVProvider(session_start=session_start)
        except FileNotFoundError as e:
            raise HTTPException(400, str(e))

    # synthetic (default)
    # The minutes come from the one shared table. This used to be its own
    # five-entry dict, so the form offered eleven timeframes and six of them
    # -- 2m, 10m, 20m, 25m, 35m, 45m -- died here with a KeyError that
    # reached the user as a bare "Internal Server Error". The Optimizer and
    # the data export share this function, so they failed the same way.
    if timeframe not in ALL_TIMEFRAMES:
        raise HTTPException(
            400, f"Unsupported timeframe {timeframe!r}. "
                 f"Supported: {', '.join(ALL_TIMEFRAMES)}.")
    start = synthetic_start(start_date)
    if is_daily_or_longer(timeframe):
        # One bar per weekday, or per week. The intraday count below assumes 6.5
        # trading hours a day, which for daily bars would fill a fraction of the
        # range -- 20 years would come out as the first eight. A weekly series
        # starts on a Monday: the generator skips weekend timestamps, and a
        # 7-day step from a Saturday would never land on anything else.
        span_days = (end_date - start_date).days + 1
        tf_min = BAR_DAYS[timeframe] * 1440
        if timeframe == "1w":
            start += timedelta(days=(7 - start.weekday()) % 7)
            bars = max(span_days // 7 + 1, 100)
        elif timeframe == "1mo":
            bars = max(span_days // 30 + 1, 24)    # month-start stamps: see generate_sample_data
        else:
            bars = max(span_days * 5 // 7 + 1, 100)
    else:
        tf_min = TF_MINUTES[timeframe]
        total_minutes = (end_date - start_date).days * 6.5 * 60
        bars = max(int(total_minutes / tf_min), 100)
    generate_sample_data(
        symbol=symbol,
        start=start,
        bars=bars,
        timeframe_minutes=tf_min,
        base_price=BASE_PRICES.get(symbol, 4500.0),
        tick_size=spec["tick_size"],
        save_dir="data/historical",
        tf_label=timeframe,
    )
    return CSVDataProvider("data/historical")


# A dropped connection to the data source is a temporary outage, not a defect:
# 2026-11-14 a DNS blip ("Failed to resolve api.schwabapi.com") escaped as a bare
# 500 and the chart's timeframe switch failed with no word to the user.
_NETWORK_ERRORS = (requests.exceptions.RequestException, ConnectionError, TimeoutError)
_NETWORK_MESSAGE = ("Couldn't reach the market data source just now. Check the internet "
                    "connection and try again.")


def _explain_run_failure(exc: Exception, req) -> str:
    """Turn an engine/provider error into something a user can act on.

    The bare provider message reads
    "No bars found for ES between 2026-08-07 00:00:00 and 2026-08-07 23:59:00
    in ['ES_FULL.csv']" -- accurate, but it never says which dates WOULD work,
    so the only way forward was guessing. When the CSV source is in play we
    know exactly what is on disk, so say so.
    """
    msg = str(exc)
    if req.data_source != "external_csv" or "No bars found" not in msg:
        return msg
    try:
        from pathlib import Path
        from src.data.external_csv_provider import ExternalCSVProvider
        from api.routers.meta import csv_coverage

        cov = csv_coverage(Path(ExternalCSVProvider().data_dir), req.symbol)
    except Exception:
        return msg
    if not cov:
        return (f"No sample data is bundled for {req.symbol}. "
                f"Pick another symbol, or point data.external_dir at an archive that has it.")
    ranges = ", ".join(f"{c['start']} to {c['end']}" for c in cov)
    plural = "ranges" if len(cov) > 1 else "range"
    return (f"No {req.symbol} data between {req.start_date} and {req.end_date}. "
            f"Available {plural}: {ranges}.")


@router.post("")
def run_backtest(req: BacktestRequest, user=PROTECTED):
    spec = get_contract_spec(req.symbol)
    provider = _build_provider(req.data_source, req.symbol, req.timeframe,
                               req.start_date, req.end_date, spec,
                               session_start=req.session_start)
    # The provider does not touch the filesystem until run() asks it to, so a
    # missing CSV surfaced here as an unhandled FileNotFoundError -> bare 500.
    # Probed explicitly so the caller gets told which input to change.
    if req.data_source == "external_csv":
        try:
            provider.load(
                req.symbol,
                datetime.combine(req.start_date, time_type(0, 0)),
                datetime.combine(req.end_date, time_type(23, 59)),
                req.timeframe,
            )
        except FileNotFoundError as exc:
            raise HTTPException(
                400,
                f"No '{req.data_source}' data for {req.symbol}. {exc} "
                f"Pick a symbol that has been exported, or switch the data source "
                f"to Synthetic or Live (Schwab).",
            )
    # Task 10.1 verification found this crashed with a raw, unhandled
    # KeyError (500) instead of a clean validation error when `params` is
    # missing a required strategy param (e.g. ma_crossover needs
    # fast/slow) -- build_strategy() indexes params["fast"] directly with
    # no default. Same try/except-to-HTTPException(400) pattern already
    # used below for engine.run().
    try:
        strategy = build_strategy(req.strategy_id, req.params)
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(400, f"Invalid or missing strategy parameter for '{req.strategy_id}': {exc}")

    engine = BacktestEngine(
        data_provider=provider,
        strategy=strategy,
        symbol=req.symbol,
        timeframe=req.timeframe,
        initial_capital=req.initial_capital,
        commission_per_contract=req.commission_per_contract,
        contracts_per_trade=req.contracts_per_trade,
        session_start=req.session_start,
        session_end=req.session_end,
        **spec,
    )
    start_dt, end_dt = run_window(req.start_date, req.end_date, req.session_start, req.session_end)
    try:
        results = engine.run(start=start_dt, end=end_dt)
    except _NETWORK_ERRORS as exc:
        logger.warning(f"run: data source unreachable: {exc}")
        raise HTTPException(503, _NETWORK_MESSAGE)
    except (ValueError, ImportError, RuntimeError) as exc:
        raise HTTPException(400, _explain_run_failure(exc, req))

    backtest_id = store.save(results, req.data_source, req.session_start,
                             req.session_end, user_id=user.id)
    saved = store.get(backtest_id, user_id=user.id)
    saved.strategy_id, saved.params, saved.contracts = req.strategy_id, dict(req.params), req.contracts_per_trade
    return serializers.results_to_summary(backtest_id, results, req.data_source,
                                          req.session_start, req.session_end)


def _get_or_404(backtest_id: str, user) -> store.StoredBacktest:
    """This user's backtest, or 404.

    Another account's backtest is a 404, not a 403. A 403 would confirm the
    id exists, turning this into an oracle for enumerating other accounts'
    runs. (Every request runs as the workspace account now, so over HTTP this
    is the not-found case; the rule stays for the data layer beneath it.)
    """
    stored = store.get(backtest_id, user_id=user.id)
    if stored is None:
        raise HTTPException(404, f"Backtest {backtest_id!r} not found — it may have expired "
                                 "(results are held in memory) or the id is wrong.")
    return stored


@router.get("")
def list_backtests(user=PROTECTED):
    """This account's saved runs, newest first: what the Compare tab picks from."""
    from db import backtests as runs_repo
    return runs_repo.summaries(user.id, limit=100)


class MonteCarloRequest(BaseModel):
    runs: int = Field(default=1000, ge=100, le=20_000)
    seed: int = 0
    #: Also report the chance of losing more than this many dollars.
    loss_threshold: float | None = Field(default=None, gt=0)


@router.post("/{backtest_id}/monte-carlo")
def run_monte_carlo(backtest_id: str, req: MonteCarloRequest | None = None, user=PROTECTED):
    """Reshuffle and resample this run's trades (src/backtesting/monte_carlo.py)."""
    req = req or MonteCarloRequest()            # no body: the defaults
    r = _get_or_404(backtest_id, user).results
    try:
        return monte_carlo([t.pnl for t in r.trades], r.initial_capital, runs=req.runs,
                           seed=req.seed, loss_threshold=req.loss_threshold)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/{backtest_id}")
def get_backtest(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    return serializers.results_to_summary(backtest_id, stored.results, stored.data_source,
                                          stored.session_start, stored.session_end)


@router.post("/{backtest_id}/live-refresh")
def live_refresh(backtest_id: str, user=PROTECTED):
    """Pull the bars printed since the last poll into a run that is still live.

    Only the chart moves: the strategy's trades are the result of the backtest
    that was run and are not re-decided on every new bar. Lives in memory; a
    fresh run is what writes to the database.
    """
    stored = _get_or_404(backtest_id, user)
    r = stored.results

    def respond(live: bool, stream: bool = False) -> dict:
        runner = stored.live_runner
        signals = runner.signals if isinstance(runner, LiveSignalRunner) and not runner.failed else []
        return {**serializers.price_data_to_response(r.price_data, stored.session_start, r.volume_context,
                                                     _warmup(stored)),   # kept since the chart opened; loaded again only after a restart
                "live": live, "stream": stream,
                "live_signals": [{"t": x["time"].isoformat(), "side": x["side"], "price": x["price"],
                                  "reason": x["reason"]} for x in signals]}

    from api.routers.replay import _apply_session  # replay imports this module

    now = datetime.now(ZoneInfo("America/New_York")).replace(tzinfo=None)
    if stored.data_source != "schwab" or r.price_data.empty or now > r.end_date:
        return respond(False)

    last = r.price_data.index.max().to_pydatetime()
    if stored.live_runner is None and stored.strategy_id:
        # Signals from here on are live; everything before is the backtest's own.
        try:
            stored.live_runner = LiveSignalRunner(build_strategy(stored.strategy_id, stored.params or {}),
                                                  r.symbol, r.timeframe, stored.contracts, edge=last)
            stored.live_runner.catch_up_in_background(r.price_data.copy())
        except Exception as exc:
            logger.warning(f"live signals off for {backtest_id}: {exc}")
            stored.live_runner = False             # tried once; the chart still moves
    # The server's one Schwab stream, when it can vouch for every minute since `last`:
    # no Schwab call at all. Daily and longer bars are whole sessions, kept on REST.
    fresh, streamed, daily = None, False, is_daily_or_longer(r.timeframe)
    if not daily:
        stream_hub.watch(r.symbol)
        fresh = stream_hub.bars_1m(r.symbol, last)
        streamed = fresh is not None
    if not streamed:
        try:
            step = r.timeframe if daily else "1m"
            provider = _build_provider(stored.data_source, r.symbol, step, last.date(), now.date(),
                                       get_contract_spec(r.symbol), session_start=stored.session_start)
            fresh = provider.load(r.symbol, last, now, step)
        except Exception as exc:
            # An expired token or a dropped connection: keep showing what we have.
            logger.warning(f"live refresh failed for {backtest_id}: {exc}")
            return respond(True)
    if fresh is not None and not fresh.empty:
        fresh = _apply_session(fresh, stored.session_start, stored.session_end)
        if not daily and not fresh.empty:
            # As BacktestEngine.candles: the session's minutes, their Delta, then the candles. Built from whole
            # candles, live Delta and CVD were estimates and differed from the same chart loaded afresh (2026-12-22).
            fresh = (with_minute_price(fresh) if r.timeframe == "1m"
                     else resample_ohlcv(with_minute_delta(fresh), r.timeframe, bar_anchor(r.symbol), with_vwap_price=True))
        fresh = fresh[fresh.index >= last]
    if fresh is not None and not fresh.empty:
        # >= so the newest bar, still forming at the last poll, is replaced.
        kept = r.price_data[r.price_data.index < fresh.index.min()]
        # Columns of both: a run saved without the minutes' Delta or price takes them from here on.
        r.price_data = pd.concat([kept, fresh])
    if isinstance(stored.live_runner, LiveSignalRunner):
        try:
            stored.live_runner.try_feed(r.price_data)
        except Exception as exc:
            logger.warning(f"live signals stopped for {backtest_id}: {exc}")
            stored.live_runner = False
    return respond(True, streamed)


@router.get("/{backtest_id}/compare")
def compare_symbol(backtest_id: str, symbol: str = Query(..., min_length=1, max_length=8), user=PROTECTED):
    """Another symbol's closes over this run's dates, timeframe and session.

    For the chart's Compare overlay. The same provider and session filter as the
    run, so the two lines cover the same bars.
    """
    stored = _get_or_404(backtest_id, user)
    r = stored.results
    sym = symbol.upper().lstrip("/")
    start, end = r.start_date, r.end_date
    try:
        provider = _build_provider(stored.data_source, sym, r.timeframe, start.date(), end.date(),
                                   get_contract_spec(sym), session_start=stored.session_start)
        from api.routers.replay import _apply_session  # replay imports this module
        df = _apply_session(provider.load(sym, start, end, r.timeframe), stored.session_start, stored.session_end)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"No {sym} data to compare: {exc}")
    if df is None or df.empty:
        raise HTTPException(400, f"No {sym} data to compare over this run's dates.")
    return {"symbol": sym, "t": [ts.isoformat() for ts in df.index], "c": [float(v) for v in df["close"]]}


@router.get("/{backtest_id}/trades")
def get_trades(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    quality = score_trades(stored.results)
    quality_by_index = {q.trade_index: q for q in quality}
    return serializers.trades_to_records(stored.results, quality_by_index)


def _warmup(stored, timeframe: str = "") -> pd.DataFrame:
    """The candles before the run, for EMA / RSI / MFI / ATR; loaded once per run and timeframe.
    Synthetic data has no history: each run's is made up from its first candle."""
    r = stored.results
    tf = timeframe or r.timeframe
    if stored.data_source == "synthetic" or r.price_data.empty:
        return pd.DataFrame()
    if tf not in stored.warm:
        try:
            provider = _build_provider(stored.data_source, r.symbol, tf, r.start_date.date(), r.end_date.date(),
                                       get_contract_spec(r.symbol), session_start=stored.session_start)
        except HTTPException:                      # e.g. signed out of Schwab: the saved run still opens
            return pd.DataFrame()
        stored.warm[tf] = load_warmup(provider, r.symbol, tf, r.start_date, stored.session_start, stored.session_end)
    if tf == r.timeframe:
        r.warmup = stored.warm[tf]                 # the exported report reads it beside the candles
    return stored.warm[tf]


def _as_timeframe(stored, timeframe: str) -> pd.DataFrame:
    """The run's bars, or the run resampled to a larger `timeframe` (2026-12-02: the chart
    checks CVD Divergence on every timeframe from one run). Empty means as run."""
    df = stored.results.price_data
    if not timeframe:
        return df
    if timeframe not in ALL_TIMEFRAMES:
        raise HTTPException(422, f"Unknown timeframe {timeframe!r}")
    r = stored.results
    if timeframe == r.timeframe:
        return df
    want, run = _tf_minutes(timeframe), _tf_minutes(r.timeframe)
    # Finer than the run, or not a whole number of run candles (3m -> 10m, 15m -> 20m: merging
    # whole run candles put some in the wrong bucket, 2026-12-08): built from the run's minutes.
    if want < run or (want < 1440 and want % run and getattr(stored, "data_source", "") != "synthetic"):
        df = _run_minutes(stored)
        if timeframe == "1m":
            return with_minute_price(df)
    return resample_ohlcv(df, timeframe, bar_anchor(r.symbol), with_vwap_price=not is_daily_or_longer(timeframe))


def _tf_minutes(tf: str) -> int:
    return TF_MINUTES[tf] if tf in TF_MINUTES else BAR_DAYS[tf] * 1440


def _run_minutes(stored) -> pd.DataFrame:
    """The run's dates as 1-minute bars, in its session, with their Delta; loaded once per run.
    Synthetic data is generated per timeframe, so its minutes would not add up to the run's bars."""
    r = stored.results
    # Kept until a live run's chart moves past them (audit, 2026-12-03: they froze on a live day).
    if stored.minutes is not None and not (
            stored.data_source == "schwab" and not stored.minutes.empty
            and stored.minutes.index.max() < r.price_data.index.max()):
        return stored.minutes
    if stored.data_source == "synthetic":
        raise HTTPException(422, "Finer timeframes than the run need real data (Schwab or CSV): "
                                 "the demo data is made separately for each timeframe.")
    from api.routers.replay import _apply_session  # replay imports this module
    provider = _build_provider(stored.data_source, r.symbol, "1m", r.start_date.date(), r.end_date.date(),
                               get_contract_spec(r.symbol), session_start=stored.session_start)
    try:
        minutes = provider.load(r.symbol, r.start_date, r.end_date, "1m")
    except _NETWORK_ERRORS as exc:
        logger.warning(f"minutes for {r.symbol}: data source unreachable: {exc}")
        raise HTTPException(503, _NETWORK_MESSAGE)
    except (ValueError, FileNotFoundError, RuntimeError) as exc:
        raise HTTPException(422, f"No 1-minute data for this run: {exc}")
    minutes = with_minute_delta(_apply_session(minutes, stored.session_start, stored.session_end))
    stored.minutes = minutes
    return minutes


@router.get("/{backtest_id}/price-data")
def get_price_data(backtest_id: str, timeframe: str = Query(""), user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    if timeframe:
        # Of the other timeframes only 15m's running studies are read (the Composite's ATR).
        warm = _warmup(stored, timeframe) if timeframe in ("15m", stored.results.timeframe) else None
        return serializers.price_data_to_response(_as_timeframe(stored, timeframe), stored.session_start, warmup=warm)
    return serializers.price_data_to_response(stored.results.price_data, stored.session_start,
                                              stored.results.volume_context, _warmup(stored))


@router.get("/{backtest_id}/equity-curve")
def get_equity_curve(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    return serializers.equity_curve_to_records(stored.results)


@router.get("/{backtest_id}/zigzag")
def get_zigzag(backtest_id: str, dev_3: float = Query(0.0005), dev_10: float = Query(0.0010),
               dev_1: float = Query(0.0, ge=0.0), timeframe: str = Query(""), user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    return serializers.zigzag_to_records(_as_timeframe(stored, timeframe), dev_3, dev_10, dev_1)


#: shortcut: a trading day takes 2 to 12 seconds the first time, so a long run gets its newest days
#: only; store finished days if sir wants clusters over months.
CLUSTER_DAYS = 10


@router.get("/{backtest_id}/cvd-clusters")
def get_cvd_clusters(backtest_id: str, dev_3: float = Query(0.0005), dev_10: float = Query(0.0010), user=PROTECTED):
    """Sir's CVD divergence clusters, as each was seen at the minute it completed."""
    stored = _get_or_404(backtest_id, user)
    minutes, from_day = _closed_minutes(stored)
    clusters = find_clusters(minutes, dev_10, dev_3, stored.cluster_cache)
    now = datetime.now(ZoneInfo("America/New_York")).replace(tzinfo=None)
    running = stored.data_source == "schwab" and not minutes.empty and now - minutes.index[-1] < timedelta(minutes=5)
    quiet: list[datetime] = []
    if clusters:
        # Sir: no new trade from 5 minutes before to 10 after a 3-star release.
        quiet = [datetime.fromisoformat(e["at"]) for e in events_between(minutes.index[0].to_pydatetime(), minutes.index[-1].to_pydatetime(), "high")]
    return {"clusters": add_trades(clusters, minutes, _warmup(stored, "1m"), stored.session_start, dev_10, dev_3, live=running,
                                   quiet=lambda t: any(e - timedelta(minutes=5) <= t <= e + timedelta(minutes=10) for e in quiet), cache=stored.cluster_cache),
            "from_day": from_day}


def _closed_minutes(stored) -> tuple[pd.DataFrame, str | None]:
    """The run's closed 1-minute bars with their Delta, its newest CLUSTER_DAYS days; and the first of
    those days when some were left out."""
    r = stored.results
    live, now = stored.data_source == "schwab", datetime.now(ZoneInfo("America/New_York")).replace(tzinfo=None)
    if live and r.timeframe != "1m" and stored.minutes is not None and not stored.minutes.empty \
            and not is_daily_or_longer(r.timeframe) \
            and r.price_data.index.max() + timedelta(minutes=_tf_minutes(r.timeframe)) > now \
            and stored.minutes.index.max() + timedelta(minutes=2) <= now:
        stored.minutes = None             # a larger live candle is forming: its minutes have moved on
    minutes = _as_timeframe(stored, "1m")
    if "delta" not in minutes:
        minutes = with_minute_delta(minutes)
    if live:
        minutes = minutes[minutes.index + timedelta(minutes=1) <= now]    # closed candles only
    days = trading_day(minutes.index)
    shown = days.unique()[-CLUSTER_DAYS:]
    if len(shown):
        minutes = minutes[days >= shown[0]]
    return minutes, shown[0].date().isoformat() if len(shown) < len(days.unique()) else None


@router.get("/{backtest_id}/key-levels")
def get_key_levels(backtest_id: str, user=PROTECTED):
    """Previous day high / low, week open, night high / low for each day of the run, and when each was reached."""
    stored = _get_or_404(backtest_id, user)
    minutes, _ = _closed_minutes(stored)
    if minutes.empty:
        return []
    first = trading_day(minutes.index)[0]
    if "levels" not in stored.warm:
        r = stored.results
        try:
            # Every minute of the day, whatever session the run shows, from the week before its first day.
            provider = _build_provider(stored.data_source, r.symbol, "1m", r.start_date.date(), r.end_date.date(),
                                       get_contract_spec(r.symbol), session_start=None)
            stored.warm["levels"] = provider.load(r.symbol, (first - timedelta(days=8)).to_pydatetime(),
                                                  (minutes.index[-1]).to_pydatetime(), "1m")
        except Exception as exc:  # no earlier minutes (demo data, signed out): the levels they give are left out
            logger.debug(f"no minutes before {first} for the key levels: {exc}")
            stored.warm["levels"] = pd.DataFrame()
    cols, before = ["open", "high", "low", "close"], stored.warm["levels"]
    if not before.empty:
        minutes = pd.concat([before.loc[~before.index.isin(minutes.index), cols], minutes[cols]]).sort_index()
    return key_levels(minutes, first)


#: Sir's twelve, macro then meso then micro, so one 1m chart shows them all (2026-12-30).
TREND_TIMEFRAMES = ("4h", "1h", "45m", "30m", "35m", "25m", "20m", "15m", "10m", "5m", "3m", "1m")


@router.get("/{backtest_id}/timeframe-trend")
def get_timeframe_trend(backtest_id: str, dev_3: float = Query(0.0005), dev_10: float = Query(0.0010), user=PROTECTED):
    """Per timeframe, at each candle's close: EMA 9 / 20 / 50 order (1, -1, 0), RSI 13, StochRSI %D, MFI, close against VWAP, and the swing points."""
    stored = _get_or_404(backtest_id, user)
    out = {}
    for tf in TREND_TIMEFRAMES:
        df = _as_timeframe(stored, tf)
        p, step = serializers.price_data_to_response(df, stored.session_start, warmup=_warmup(stored, tf)), timedelta(minutes=_tf_minutes(tf))
        i = p["indicators"]
        ends = [(datetime.fromisoformat(b["t"]) + step).isoformat() for b in p["bars"]]
        out[tf] = {
            "t": ends, "rsi13": i["rsi13"], "stoch": i["stochrsi_d"], "mfi": i["mfi"],
            "ema": [None if None in (a, m, z) else 1 if a > m > z else -1 if a < m < z else 0
                    for a, m, z in zip(i["ema9"], i["ema20"], i["ema50"], strict=True)],
            "vwap": [None if v is None else 1 if b["c"] > v else -1 for b, v in zip(p["bars"], i["vwap"], strict=True)],
            # The 10 Leg points alone: the chart's own call also works out the finest level, half its time.
            "swing": [{"t": (at + step).isoformat(), "s": s} for at, s in calc_swing_count(
                df["high"], df["low"], df["close"], dev_10=dev_10, dev_3=dev_3, open_=df["open"])[0]["structure"].items()],
        }
    return out


@router.get("/{backtest_id}/elliott-wave", response_model=ElliottWaveResponse)
def get_elliott_wave(
    backtest_id: str,
    theta_base: float = Query(DEFAULT_THETA_BASE, gt=0, lt=1),
    ratio: float = Query(DEFAULT_RATIO, gt=1),
    scales: int = Query(DEFAULT_SCALES, ge=1, le=8),
    user=PROTECTED,
):
    """Elliott Wave analysis of a stored backtest's price data.

    Read-only: reads `price_data` from the in-memory store, never re-runs the
    backtest and never re-fetches market data.

    The only query parameters are the pivot ladder's D-13 values -- the sole
    configurable knobs the SRS defines (FR-1e.3 / API-1.4). Defaults are the
    engine's own, and FR-1e.4 requires those two to stay in lockstep.

    The response deliberately surfaces what was NOT evaluated: every wave
    carries `state` and `blocked_by`, and the payload carries `blocked_rules`
    plus `notes`. A client must never be able to render a partial analysis as
    though it were complete (FE-3).
    """
    stored = _get_or_404(backtest_id, user)
    return serializers.elliott_wave_to_records(
        stored.results.price_data, theta_base, ratio, scales
    )


@router.get("/{backtest_id}/win-loss")
def get_win_loss(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    return serializers.win_loss(stored.results)


@router.get("/{backtest_id}/monthly-returns")
def get_monthly_returns(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    return serializers.monthly_returns(stored.results)


@router.get("/{backtest_id}/candlestick-patterns")
def get_candlestick_patterns(backtest_id: str, min_confidence: float = Query(70.0), user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    patterns = detect_candlestick_patterns(stored.results.price_data)
    # _safe() also narrows numpy scalars: confidence is derived from the price
    # frame, which ExternalCSVProvider loads as float32 -- and float32 cannot
    # be JSON-encoded by FastAPI. See api/serializers._safe.
    return [
        {"timestamp": p.timestamp.isoformat(), "pattern": p.pattern,
         "direction": p.direction, "confidence": serializers._safe(p.confidence)}
        for p in patterns if p.confidence >= min_confidence
    ]


@router.get("/{backtest_id}/chart-patterns")
def get_chart_patterns(backtest_id: str, user=PROTECTED):
    stored = _get_or_404(backtest_id, user)
    df = stored.results.price_data
    patterns = find_chart_patterns(df, left=2, right=2, min_move=0.0)
    return [
        {"pattern": p.pattern, "direction": p.direction,
         "start": df.index[p.start_index].isoformat(), "end": df.index[p.end_index].isoformat(),
         # Same float32 narrowing as above -- round() on a numpy scalar returns
         # a numpy scalar, and metrics values come straight off the frame.
         "neckline": serializers._safe(round(float(p.neckline), 2)),
         "metrics": {k: serializers._safe(v) for k, v in (p.metrics or {}).items()}}
        for p in patterns
    ]


@router.get("/{backtest_id}/report")
def get_report(backtest_id: str, zz_dev: float = Query(0.0010), zz_dev_3: float = Query(0.0005),
               format: str = Query("html"),
               chart: str | None = Query(None, max_length=16_000),
               # The sidebar's "Times in" zone, minutes added to Eastern. Only printed times move.
               tz_offset: int = Query(0),
    user=PROTECTED,
):
    """Backtest report, downloadable as HTML (full charts, via
    api/report/report.py) or as CSV/Excel/PDF/Word (metrics summary + trade
    log table only -- those formats can't carry interactive Plotly charts).

    `chart` is the live chart's current display settings as JSON
    (api/schemas/chart_settings.py): which oscillator rows are on and every
    Volume Profile setting. The HTML report draws with them, so it matches the
    chart it was exported from. Omitted, the chart's factory defaults apply.
    It is validated for every format, so a bad value fails the same way
    whichever format was picked; the other four formats contain no chart."""
    try:
        chart_settings = ChartSettings.model_validate_json(chart) if chart else ChartSettings()
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join(str(p) for p in first.get("loc", ())) or "chart"
        raise HTTPException(400, f"chart settings are not valid: {where}: {first.get('msg')}")
    if tz_offset not in ZONES:
        raise HTTPException(400, f"tz_offset must be one of {sorted(ZONES)}")

    stored = _get_or_404(backtest_id, user)
    r = stored.results
    base_name = f"backtest_{r.symbol}_{r.strategy_name}"

    if format == "html":
        _warmup(stored)
        html = generate_html_report(r, zz_deviation=zz_dev, zz_deviation_3=zz_dev_3,
                                    session_start=stored.session_start,
                                    chart_settings=chart_settings,
                                    tz_offset=tz_offset, zone=ZONES[tz_offset])
        return Response(
            content=html, media_type="text/html",
            headers={"Content-Disposition": f'attachment; filename="{base_name}.html"'},
        )

    if format not in ("csv", "xlsx", "pdf", "docx"):
        raise HTTPException(400, "format must be one of: html, csv, xlsx, pdf, docx")

    from api.export import formats as fmt
    from api.export.report_export import build_metrics_df, build_trades_df

    metrics_df = build_metrics_df(r)
    trades_df = build_trades_df(r)
    if tz_offset and not bars_are_daily_or_longer(r.price_data.index):
        for col in ("Entry Time", "Exit Time"):
            trades_df[col] = pd.to_datetime(trades_df[col]) + pd.Timedelta(minutes=tz_offset)
        trades_df = trades_df.rename(columns={"Entry Time": f"Entry Time ({ZONES[tz_offset]})",
                                              "Exit Time": f"Exit Time ({ZONES[tz_offset]})"})
    title = f"{r.symbol} — {r.strategy_name}"
    subtitle = f"{r.start_date.date()} to {r.end_date.date()} · {r.timeframe}"
    filename = f"{base_name}.{format}"

    if format == "csv":
        # CSV is single-table -- metrics as a leading block, trade log below.
        content = (
            metrics_df.to_csv().encode("utf-8") + b"\n" + trades_df.to_csv().encode("utf-8")
        )
    elif format == "xlsx":
        content = fmt.excel_bytes({"Summary": metrics_df, "Trades": trades_df})
    elif format == "pdf":
        content = fmt.pdf_bytes(title, [("Summary", metrics_df), ("Trade Log", trades_df)], subtitle=subtitle)
    else:
        content = fmt.docx_bytes(title, [("Summary", metrics_df), ("Trade Log", trades_df)], subtitle=subtitle)

    return Response(
        content=content, media_type=fmt.media_type_for(format),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
