"""POST /api/scan -- the futures scanner (upgrade plan, Feature 7). See src/analysis/scanner.py.

One data request per symbol, at most MAX_SYMBOLS a scan: within Schwab's request limits
by construction rather than by counting. A symbol that cannot be loaded comes back as a
row with its reason, so one bad symbol never fails the scan. Matches are listed first.
"""
from __future__ import annotations

import math
from datetime import date, datetime, time, timedelta
from typing import Annotated, Literal, Union

from fastapi import APIRouter
from pydantic import BaseModel, Field

from api.auth import PROTECTED
from api.deps import SYMBOL_PATTERN, TIMEFRAME_PATTERN, get_contract_spec
from src.analysis import scanner
from src.data.resample import bar_anchor, is_daily_or_longer, resample_ohlcv, with_minute_price
from src.data.warmup import MAX_DAYS, history_days

router = APIRouter(prefix="/scan", tags=["scan"])
MAX_SYMBOLS = 25


class Indicator(BaseModel):
    kind: Literal["indicator"]
    name: Literal["rsi2", "rsi13", "stochrsi", "mfi"]
    op: Literal["above", "below", "crosses_above", "crosses_below"]
    value: float


class ChangePct(BaseModel):
    kind: Literal["change_pct"]
    bars: int = Field(ge=1, le=500)
    op: Literal["above", "below"]
    value: float


class VolumeVsAvg(BaseModel):
    kind: Literal["volume_vs_avg"]
    op: Literal["above", "below"]
    value: float = Field(gt=0)


class Breakout(BaseModel):
    kind: Literal["breakout"]
    bars: int = Field(ge=2, le=500)
    direction: Literal["high", "low"]


class Vwap(BaseModel):
    kind: Literal["vwap"]
    position: Literal["above_upper", "above_vwap", "below_vwap", "below_lower"]


Condition = Annotated[Union[Indicator, ChangePct, VolumeVsAvg, Breakout, Vwap], Field(discriminator="kind")]


class ScanRequest(BaseModel):
    data_source: str = "schwab"
    timeframe: str = Field(default="5m", pattern=TIMEFRAME_PATTERN)
    symbols: list[Annotated[str, Field(pattern=SYMBOL_PATTERN)]] = Field(min_length=1, max_length=MAX_SYMBOLS)
    conditions: list[Condition] = Field(default_factory=list, max_length=10)
    combine: Literal["all", "any"] = "all"
    session_start: time | None = None
    session_end: time | None = None
    #: The last day to scan; today by default.
    end_date: date | None = None


def _bars(req: ScanRequest, symbol: str):
    """(candles, volumes outside the session), built as the chart builds them: the minutes cut to
    the session, then the candles. Finished candles were cut by their label before, so 1h RTH lost
    its open, and 5 days left RSI cold on 1h and 4h: 26 of 30 scans differed from the chart
    (2026-12-15). Still one data request a symbol."""
    from api.routers import backtests
    from api.routers.replay import _apply_session
    end = req.end_date or date.today()
    daily = is_daily_or_longer(req.timeframe)
    # shortcut: 30 days is one Schwab request; 4h RTH then has ~40 candles there, not 250
    days = 400 if daily else min(30 if req.data_source == "schwab" else MAX_DAYS, math.ceil(history_days(req.timeframe, req.session_start, req.session_end)))
    start, last = end - timedelta(days=days), datetime.combine(end, time(23, 59))
    if end < date.today():                          # a past day ends at its session's close, as on the chart
        last = backtests.run_window(end, end, req.session_start, req.session_end)[1]
    provider = backtests._build_provider(req.data_source, symbol, req.timeframe, start, end,
                                         get_contract_spec(symbol), session_start=req.session_start)
    from_minutes = not daily and getattr(provider, "real_minutes", False)
    whole = provider.load(symbol, datetime.combine(start, time(0, 0)), last, "1m" if from_minutes else req.timeframe)
    df = whole
    if req.session_start and req.session_end and not daily:
        df = _apply_session(whole, req.session_start, req.session_end)
    if from_minutes and req.timeframe != "1m" and not df.empty:
        anchor = bar_anchor(symbol)
        whole = resample_ohlcv(whole, req.timeframe, anchor)
        df = resample_ohlcv(df, req.timeframe, anchor, with_vwap_price=True)
    elif from_minutes:
        df = with_minute_price(df)
    if df is None or df.empty:
        raise ValueError("no bars in the last few days")
    # VolumeAvg runs over every candle traded; only the day being scanned is cut to its session.
    today = df.index[df.index >= df.index[-1].normalize()]
    return df, (whole.loc[~whole.index.isin(today), "volume"] if "volume" in whole else None)


@router.post("")
def run_scan(req: ScanRequest, user=PROTECTED):
    conds = [c.model_dump() for c in req.conditions]
    rows = []
    for sym in dict.fromkeys(s.upper() for s in req.symbols):
        try:
            df, context = _bars(req, sym)
            r = scanner.evaluate(df, conds, req.combine, req.session_start, context)
            rows.append({"symbol": sym, "matched": r["matched"], "values": r["values"], "error": None,
                         "last": float(df["close"].iloc[-1]), "bar_time": df.index[-1].isoformat()})
        except Exception as exc:                    # this symbol only; the scan goes on
            rows.append({"symbol": sym, "matched": False, "values": [], "error": str(exc).splitlines()[0][:200],
                         "last": None, "bar_time": None})
    rows.sort(key=lambda x: (not x["matched"], x["error"] is not None, x["symbol"]))
    return {"timeframe": req.timeframe, "combine": req.combine, "rows": rows,
            "scanned_at": datetime.now().isoformat(timespec="seconds")}
