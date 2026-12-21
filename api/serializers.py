"""
Plain functions converting BacktestResults / pandas objects into the JSON-
ready shapes defined in api/schemas/backtest.py. src/backtesting/results.py
is not touched -- all conversion logic lives here.
"""

import math
import numpy as np
from src.analysis.swing_count import calc_fine_swings, calc_swing_count
from datetime import time as time_type
import pandas as pd

from src.backtesting.results import BacktestResults, Trade
from src.backtesting.replay_engine import FrameState
from src.analysis.indicators import (
    calc_atr, calc_rsi, calc_stochrsi, calc_mfi, calc_vwap_bands,
    calc_volume_profile, calc_volume_delta, calc_cvd,
)
from src.data.resample import bars_are_daily_or_longer
from src.data.warmup import with_warmup


def _safe(x):
    """NaN/inf -> None so it survives JSON serialization.

    Also narrows numpy scalars to Python types. ExternalCSVProvider reads
    price columns as float32 to keep large archives in memory, and FastAPI's
    jsonable_encoder cannot serialize numpy.float32 -- so every /price-data
    and /candlestick-patterns call for a CSV-backed backtest returned 500
    with "'numpy.float32' object is not iterable".

    Synthetic data never hit this because numpy.float64 subclasses float and
    encodes fine; float32 does not subclass it, so it also slipped past the
    isnan/isinf check below and NaNs would have leaked through as well.
    """
    if x is None:
        return None
    if isinstance(x, np.generic):
        x = x.item()
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    return x


def dollars(value: float, sign: bool = False) -> str:
    """Whole dollars with the sign before the symbol: -$758, not $-758. `sign` adds a plus to a gain."""
    return f"{'-' if value < 0 else '+' if sign else ''}${abs(value):,.0f}"


def profit_factor_label(value: float, *, unicode: bool = True) -> str:
    """Profit factor as text, for a report rather than for JSON.

    `f"{v:.2f}"` prints a non-finite float as the literal "inf" or "nan", which
    in a PDF headed "Profit Factor" reads as a broken export rather than as an
    unbounded result.

    `unicode=False` for the CSV/Excel/PDF/Word writers: reportlab's standard
    fonts are WinAnsi-encoded and have no U+221E, so the glyph would come out
    as a black box. The HTML report has a web font and can show the symbol.
    """
    if value != value:                      # NaN -- nothing to divide
        return "—" if unicode else "Undefined"
    if math.isinf(value):                   # won something, lost nothing
        return "∞" if unicode else "Infinite"
    return f"{value:.2f}"


def _avg_points(trades, *, winners: bool):
    """Average move, in POINTS, across the winning or losing trades.

    WHY POINTS AND NOT DOLLARS DIVIDED BY A MULTIPLIER. avg_win is net USD, so
    recovering points from it means dividing by point_value AND by the position
    size AND adding the commission back -- three places to be wrong. The price
    difference is the point move directly, and it is already on the trade.

    An open trade has no exit price and no move to average, so it is skipped
    rather than counted as zero. A trade that closed exactly flat is neither a
    winner nor a loser and belongs to neither average, which is the same rule
    winning_trades / losing_trades already use.

    None when there is nothing to average. Not 0.0 -- "no losing trades" and
    "lost nothing per trade" are different facts, and the caller has the counts
    beside this to tell them apart.
    """
    moves = []
    for t in trades:
        if t.exit_price is None or t.entry_price is None:
            continue
        if (t.pnl > 0) if winners else (t.pnl < 0):
            moves.append(t.exit_price - t.entry_price if t.direction == "LONG"
                         else t.entry_price - t.exit_price)
    return sum(moves) / len(moves) if moves else None


def results_to_summary(backtest_id: str, results: BacktestResults, data_source: str,
                       session_start, session_end) -> dict:
    r = results
    return {
        "backtest_id": backtest_id,
        "symbol": r.symbol,
        "strategy_name": r.strategy_name,
        "timeframe": r.timeframe,
        "start_date": r.start_date.date(),
        "end_date": r.end_date.date(),
        "session_start": session_start,
        "session_end": session_end,
        "data_source": data_source,
        "initial_capital": r.initial_capital,
        "final_capital": r.final_capital,
        "total_pnl": r.total_pnl,
        "total_return_pct": r.total_return_pct,
        "sharpe_ratio": _safe(r.sharpe_ratio) or 0.0,
        "sortino_ratio": _safe(r.sortino_ratio) or 0.0,
        "max_drawdown_pct": r.max_drawdown_pct,
        "win_rate": r.win_rate,
        # NOT `or 0.0`. An infinite profit factor -- winners and no losers --
        # is the BEST possible outcome, and zero is what a total wipeout
        # reports; collapsing one into the other inverted the meaning. null
        # says "not a finite number", and winning_trades / losing_trades
        # beside it say whether that was unbounded or undefined.
        "profit_factor": _safe(r.profit_factor),
        "avg_win": r.avg_win,
        "avg_loss": r.avg_loss,
        # The same two averages as a price move. Derived from the trades, not
        # stored: adding a field to BacktestResults means a new column and a
        # migration, and this is a presentation of numbers the row already has.
        "avg_win_points": _safe(_avg_points(r.trades, winners=True)),
        "avg_loss_points": _safe(_avg_points(r.trades, winners=False)),
        "total_trades": r.total_trades,
        "winning_trades": r.winning_trades,
        "losing_trades": r.losing_trades,
        "avg_trade_duration_min": r.avg_trade_duration_min,
        "data_points": len(r.price_data),
    }


def trades_to_records(results: BacktestResults, quality_by_index: dict | None = None) -> list[dict]:
    quality_by_index = quality_by_index or {}
    out = []
    for i, t in enumerate(results.trades):
        q = quality_by_index.get(i)
        out.append({
            "entry_time": t.entry_time.isoformat(),
            "exit_time": t.exit_time.isoformat() if t.exit_time else None,
            "symbol": t.symbol,
            "direction": t.direction,
            "qty": t.quantity,
            "entry_price": _safe(t.entry_price),
            "exit_price": _safe(t.exit_price),
            "pnl": _safe(t.pnl),
            "commission": _safe(t.commission),
            "duration_min": _safe(t.duration_minutes),
            "strategy": t.strategy,
            "quality_score": _safe(q.score) if q else None,
            "quality_grade": q.grade if q else None,
        })
    return out


def price_data_to_response(df: pd.DataFrame, session_start: time_type | None = None,
                           volume_context: pd.Series | None = None,
                           warmup: pd.DataFrame | None = None) -> dict:
    """`warmup`: candles before the chart (src/data/warmup.py). EMA, RSI, StochRSI, MFI and
    ATR run through them; they are never returned as bars."""
    full = with_warmup(df, warmup)
    bars = [
        {
            "t": ts.isoformat(),
            "o": _safe(row["open"]), "h": _safe(row["high"]),
            "l": _safe(row["low"]), "c": _safe(row["close"]),
            "v": _safe(row.get("volume")),
        }
        for ts, row in df.iterrows()
    ]

    ema9 = full["close"].ewm(span=9, adjust=False).mean()
    ema21 = full["close"].ewm(span=21, adjust=False).mean()
    # EMA 20 and 50, added 2026-10-26 at sir's request beside 9 and 21. Same
    # construction (span, adjust=False) so all four read alike.
    ema20 = full["close"].ewm(span=20, adjust=False).mean()
    ema50 = full["close"].ewm(span=50, adjust=False).mean()
    rsi2 = calc_rsi(full["close"], 2)
    rsi13 = calc_rsi(full["close"], 13)
    # StochRSI (RSI 14, K 3, D 3, Wilder's). The exported report calls the same
    # function with the same defaults; tests/test_oscillator_report_parity.py
    # holds the two to identical values.
    stochrsi_k, stochrsi_d = calc_stochrsi(full["close"])
    # Money Flow Index (length 20). All-NaN without volume, like VWAP below --
    # the chart then draws no MFI line. The report uses the same call.
    mfi = calc_mfi(full["high"], full["low"], full["close"], full["volume"] if "volume" in full else None)
    atr14 = calc_atr(full["high"], full["low"], full["close"], 14)
    # Session VWAP ±2σ. Comes back all-NaN when the dataset carries no volume
    # column, which serialises to nulls -- the chart then simply has nothing to
    # draw rather than plotting a fake line.
    # session_start anchors the daily reset. Without it an overnight session
    # (18:00-17:00) resets at midnight, i.e. mid-session -- see calc_vwap_bands.
    # Each bar's own minute-built price where the bars carry it (resample_ohlcv(with_vwap_price=True)),
    # as the replay chart and sir's platform accumulate; (H+L+C)/3 was up to 1.4 pts off (2026-12-13).
    vwap, vwap_u, vwap_l = calc_vwap_bands(
        df["high"], df["low"], df["close"], df["volume"] if "volume" in df else None,
        session_start=session_start, price=df["vwap_price"] if "vwap_price" in df else None,
    )
    # Daily and weekly bars: VWAP resets every session and each of these bars is
    # a whole session, so the line would only retrace each bar's own price. Sent
    # empty, which the chart already treats as nothing to draw. The exported
    # report skips it the same way.
    if bars_are_daily_or_longer(df.index):
        vwap = vwap_u = vwap_l = pd.Series(np.nan, index=df.index)

    # Volume Delta and CVD (sir, 2026-11-26). Nothing to measure without volume.
    if "volume" in df:
        delta, delta_pct = calc_volume_delta(df["high"], df["low"], df["close"], df["volume"].fillna(0))
        # Built from the 1-minute candles where the engine had them (2026-12-01): the
        # candle's own estimate only fills bars the minutes did not cover.
        if "delta" in df:
            delta = df["delta"].where(df["delta"].notna(), delta)
            delta_pct = (delta / df["volume"].where(df["volume"] > 0) * 100).fillna(0.0)
        cvd = calc_cvd(delta, whole_day=session_start is None)
    else:
        delta = delta_pct = cvd = pd.Series(np.nan, index=df.index)

    def series_to_list(s: pd.Series) -> list:
        if len(s) != len(df):
            s = s.iloc[len(s) - len(df):]          # the earlier candles are not drawn
        return [_safe(float(v)) if pd.notna(v) else None for v in s]

    indicators = {
        "ema9": series_to_list(ema9),
        "ema21": series_to_list(ema21),
        "ema20": series_to_list(ema20),
        "ema50": series_to_list(ema50),
        "rsi2": series_to_list(rsi2),
        "rsi13": series_to_list(rsi13),
        "stochrsi_k": series_to_list(stochrsi_k),
        "stochrsi_d": series_to_list(stochrsi_d),
        "mfi": series_to_list(mfi),
        "atr14": series_to_list(atr14),
        "vwap": series_to_list(vwap),
        "vwap_upper": series_to_list(vwap_u),
        "vwap_lower": series_to_list(vwap_l),
        "delta": series_to_list(delta),
        "delta_pct": series_to_list(delta_pct.round(2)),
        "cvd": series_to_list(cvd),
    }
    # Volume Profile is price-indexed, not bar-indexed, so it travels beside
    # the per-bar series rather than inside them.
    volume_profile = calc_volume_profile(
        df["high"], df["low"], df["close"], df["volume"] if "volume" in df else None,
    )
    context = volume_context if volume_context is not None else pd.Series(dtype=float)
    return {
        "bars": bars, "indicators": indicators, "volume_profile": volume_profile,
        # Beside the bars, not in them: the chart must not draw these.
        "volume_context": {"t": [ts.isoformat() for ts in context.index],
                           "v": [_safe(float(v)) if pd.notna(v) else None for v in context]},
    }


def equity_curve_to_records(results: BacktestResults) -> list[dict]:
    eq = results.equity_curve
    if eq.empty:
        return []
    drawdown = (eq - eq.cummax()) / eq.cummax() * 100
    return [
        {"t": ts.isoformat(), "equity": float(v), "drawdown_pct": _safe(float(drawdown[ts])) or 0.0}
        for ts, v in eq.items()
    ]


def zigzag_to_records(df: pd.DataFrame, dev_3: float, dev_10: float, dev_1: float = 0.0) -> dict:
    """Sir's swing count (src/analysis/swing_count.py) -- big count 0, 1, 2 ... /
    A, B, C ... on the 10 Leg turns, small count i, ii ... / a, b ... on the
    3 Leg turns inside each big swing; `swing` is the run of one direction."""
    open_ = df["open"] if "open" in df else None
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], dev_10=dev_10, dev_3=dev_3, open_=open_)
    # The finest level, "1 Leg" (a, b, c ...), between every 10 Leg / 3 Leg point.
    zz1 = (calc_fine_swings(open_, df["high"], df["low"], df["close"], zz10, zz3, deviation=dev_1)
           if open_ is not None else zz3.iloc[0:0])

    def to_records(zz: pd.DataFrame) -> list[dict]:
        if zz.empty:
            return []
        return [
            {
                "t": ts.isoformat(), "price": float(row["price"]), "type": row["type"],
                "swing": int(row["swing"]), "sub": int(row["sub"]), "label": row["label"],
                "structure": row["structure"],
            }
            for ts, row in zz.iterrows()
        ]

    return {"zigzag_10": to_records(zz10), "zigzag_3": to_records(zz3), "zigzag_1": to_records(zz1)}


def elliott_wave_to_records(
    df: pd.DataFrame,
    theta_base: float,
    ratio: float,
    scales: int,
) -> dict:
    """Run the Elliott Wave engine and flatten it for the API.

    Deliberately faithful to what the engine reports, including its gaps:

    * every wave carries its lifecycle ``state`` and ``blocked_by``, so a
      client can distinguish a confirmed structure from one whose acceptance
      depends on an unresolved Open Question (FE-3.1);
    * ``blocked_rules`` and ``notes`` are passed through verbatim, so a partial
      analysis can never be rendered as if it were complete (FE-3.2);
    * no confidence/score field is produced or derivable (FR-7.4).
    """
    from src.analysis.elliott_wave import EngineConfig, run_analysis

    cfg = EngineConfig(theta_base=theta_base, ratio=ratio, scales=scales)
    res = run_analysis(df, cfg)

    pivots = [
        {
            "index": p.index,
            "confirm_index": p.confirm_index,
            "t": p.timestamp.isoformat() if hasattr(p.timestamp, "isoformat") else str(p.timestamp),
            "price": _safe(p.price),
            "kind": p.kind.value,
            "scale": p.scale,
        }
        for p in res.pivots
    ]

    waves = [
        {
            "id": w.id,
            "scale": w.scale,
            "state": w.state.value,
            "label": w.label,
            "structure_type": w.structure_type.value if w.structure_type else None,
            "direction": w.direction.value if w.direction else None,
            "start_t": w.start_pivot.timestamp.isoformat()
            if hasattr(w.start_pivot.timestamp, "isoformat") else str(w.start_pivot.timestamp),
            "start_price": _safe(w.start_pivot.price),
            "end_t": w.end_pivot.timestamp.isoformat()
            if hasattr(w.end_pivot.timestamp, "isoformat") else str(w.end_pivot.timestamp),
            "end_price": _safe(w.end_pivot.price),
            "parent_id": w.parent_id,
            "child_ids": list(w.child_ids),
            "measurements": {k: _safe(v) for k, v in w.measurements.items()},
            "blocked_by": list(w.blocked_by),
        }
        for w in res.waves
    ]

    structures = [w for w in waves if w["structure_type"] is not None]
    by_type: dict[str, int] = {}
    by_state: dict[str, int] = {}
    for w in structures:
        by_type[w["structure_type"]] = by_type.get(w["structure_type"], 0) + 1
        by_state[w["state"]] = by_state.get(w["state"], 0) + 1

    return {
        "engine_version": res.engine_version,
        "config": res.config,
        "pivots": pivots,
        "waves": waves,
        "blocked_rules": res.blocked_rules,
        "notes": res.notes,
        "counts": {
            "pivots": len(pivots),
            "waves": len(waves),
            "structures": len(structures),
            "structures_by_type": by_type,
            "structures_by_state": by_state,
            "blocked_rule_ids": sum(len(e["rules"]) for e in res.blocked_rules),
        },
    }


def win_loss(results: BacktestResults) -> dict:
    return {
        "wins": results.winning_trades,
        "losses": results.losing_trades,
        "win_rate": results.win_rate,
    }


def monthly_returns(results: BacktestResults) -> dict:
    """Year x month grid of % return, matching ui/components/charts.py's
    monthly_returns_heatmap() calculation (resample equity to month-end,
    pct_change)."""
    eq = results.equity_curve
    if eq.empty:
        return {"years": [], "months": [], "values": []}

    monthly_eq = eq.resample("ME").last()
    # Each month against the close of the month before; the FIRST month against the
    # starting capital. pct_change alone left every first month empty, so a run
    # inside one month showed no return at all (2026-11-22).
    before = monthly_eq.shift(1)
    before.iloc[0] = results.initial_capital
    monthly_ret = (monthly_eq / before - 1) * 100
    monthly_ret.index = monthly_ret.index.to_period("M")

    years = sorted(set(p.year for p in monthly_ret.index))
    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                   "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    values = []
    for year in years:
        row = []
        for m in range(1, 13):
            period = pd.Period(year=year, month=m, freq="M")
            val = monthly_ret.get(period, None)
            if val is None or pd.isna(val):
                row.append(None)
            else:
                row.append(round(float(val), 2))
        values.append(row)

    return {"years": [str(y) for y in years], "months": month_names, "values": values}


def _trade_to_dict(t: Trade) -> dict:
    return {
        "direction": t.direction,
        "qty": t.quantity,
        "entry_time": t.entry_time.isoformat(),
        "entry_price": t.entry_price,
        "exit_time": t.exit_time.isoformat() if t.exit_time else None,
        "exit_price": t.exit_price,
        "pnl": _safe(t.pnl) or 0.0,
        "commission": t.commission,
        "duration_min": t.duration_minutes,
    }


def frame_to_dict(frame: FrameState) -> dict:
    """One WebSocket message per replayed bar — mirrors ui/live_app.py's
    FrameState rendering (bar, signal, running trade/equity state)."""
    b = frame.bar
    last_equity = frame.equity[-1] if frame.equity else None
    return {
        "bar": {
            "t": b.timestamp.isoformat(), "o": b.open, "h": b.high,
            "l": b.low, "c": b.close, "v": _safe(b.volume), "delta": _safe(frame.delta),
        },
        "signal": {
            "type": frame.signal.signal_type.value,
            "reason": frame.signal.reason,
        } if frame.signal else None,
        # The pane's most recent signal on ANY bar so far -- what "Last
        # signal" shows. Survives a seek, which sends only the final frame.
        "last_signal": {
            "type": frame.last_signal.signal_type.value,
            "reason": frame.last_signal.reason,
        } if frame.last_signal else None,
        "position": frame.position,
        "portfolio_value": _safe(frame.portfolio_value) or 0.0,
        "equity_point": {"t": last_equity[0].isoformat(), "equity": _safe(last_equity[1]) or 0.0}
        if last_equity else None,
        "completed_trades": [_trade_to_dict(t) for t in frame.completed_trades],
        "open_trade": _trade_to_dict(frame.open_trade) if frame.open_trade else None,
        "bars_processed": frame.bars_processed,
        "total_bars": frame.total_bars,
        # Session VWAP at 2 sigma. The client recovers sigma as
        # (upper - vwap) / 2 and re-scales to whatever deviation the user picks,
        # so changing the setting needs no round trip.
        "vwap": _safe(frame.vwap),
        "vwap_upper": _safe(frame.vwap_upper),
        "vwap_lower": _safe(frame.vwap_lower),
    }
