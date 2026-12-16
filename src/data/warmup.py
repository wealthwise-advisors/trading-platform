"""The candles just before a chart, for the studies that run on from one candle to the next.

EMA, RSI, StochRSI, MFI and ATR carry history. Started at the chart's own first candle, a
one-day chart's EMA 50 was wrong for most of the day (2026-12-15). A platform such as
thinkorswim has the earlier candles, so these are loaded, calculated on, and never drawn.
"""
from datetime import datetime, time, timedelta

import pandas as pd
from loguru import logger

from src.data.resample import BAR_DAYS, TF_MINUTES, bar_anchor, is_daily_or_longer, resample_ohlcv

#: After 250 candles less than 0.01% of EMA 50's starting value is left.
WARMUP_BARS = 250
#: shortcut: Schwab keeps about 47 days of minutes, so 4h RTH gets fewer candles there.
MAX_DAYS = 400


def history_days(timeframe: str, session_start: time | None, session_end: time | None) -> float:
    """Calendar days that hold WARMUP_BARS intraday candles of the session."""
    rth = session_start is not None and session_end is not None and session_start < session_end
    hours = ((session_end.hour * 60 + session_end.minute) - (session_start.hour * 60 + session_start.minute)) / 60 if rth else 23
    return WARMUP_BARS * TF_MINUTES[timeframe] / 60 / hours * 1.5 + 5        # 1.5 and 5: weekends, holidays


def load_warmup(provider, symbol: str, timeframe: str, start: datetime,
                session_start: time | None, session_end: time | None) -> pd.DataFrame:
    """Up to WARMUP_BARS candles that closed before `start`, in the chart's own session.
    Empty when there is no history: a study then starts where the chart does, as before."""
    from api.routers.replay import _apply_session
    end = start - timedelta(minutes=1)
    try:
        if is_daily_or_longer(timeframe):
            first = start - timedelta(days=WARMUP_BARS * BAR_DAYS[timeframe] * 1.5 + 10)
            df = provider.load(symbol, first, end, timeframe)
        else:
            first = start - timedelta(days=min(MAX_DAYS, history_days(timeframe, session_start, session_end)))
            # Minutes first, then the session, then the candles: as BacktestEngine.run builds the chart.
            df = _apply_session(provider.load(symbol, first, end, "1m"), session_start, session_end)
            if timeframe != "1m" and not df.empty:
                df = resample_ohlcv(df, timeframe, bar_anchor(symbol))
        cols = [c for c in ("open", "high", "low", "close", "volume") if c in df]
        return df.loc[df.index < pd.Timestamp(start), cols].tail(WARMUP_BARS)
    except Exception as exc:
        # History is a nicety; the chart itself has loaded.
        logger.debug(f"no {timeframe} candles before {start} for {symbol}: {exc}")
        return pd.DataFrame()


def with_warmup(df: pd.DataFrame, warmup: pd.DataFrame | None) -> pd.DataFrame:
    """`df` with its earlier candles in front; reindex a study to df.index before drawing it."""
    if warmup is None or warmup.empty or df.empty:
        return df
    before = warmup[warmup.index < df.index[0]]
    cols = [c for c in ("open", "high", "low", "close", "volume") if c in df and c in before]
    return pd.concat([before[cols], df[cols]]) if len(before) else df
