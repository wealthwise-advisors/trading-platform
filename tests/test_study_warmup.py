"""EMA, RSI, StochRSI, MFI and ATR start on the candles before the chart (2026-12-15).

They began cold at the chart's first candle: a one-day 15m chart's EMA 50 was off the whole
day (up to 137 points on 9 Apr 2025), where a platform that holds history has it from the open."""
from datetime import datetime, time

import numpy as np
import pandas as pd
import pytest

from api import serializers
from src.analysis.indicators import calc_atr, calc_rsi
from src.data.resample import bar_anchor, resample_ohlcv
from src.data.warmup import WARMUP_BARS, load_warmup


def _minutes(start="2022-01-03", days=12) -> pd.DataFrame:
    idx = pd.date_range(start, periods=days * 1440, freq="1min")
    idx = idx[idx.hour != 17]
    rng = np.random.default_rng(3)
    close = 4700 + np.cumsum(rng.normal(0, 0.6, len(idx)))
    return pd.DataFrame({"open": close, "high": close + rng.uniform(.25, 1.5, len(idx)),
                         "low": close - rng.uniform(.25, 1.5, len(idx)), "close": close,
                         "volume": rng.integers(50, 900, len(idx)).astype(float)}, index=idx)


class Source:
    def __init__(self, minutes):
        self.minutes = minutes

    def load(self, symbol, start, end, timeframe="1m"):
        m = self.minutes[(self.minutes.index >= start) & (self.minutes.index <= end)]
        return m if timeframe == "1m" else resample_ohlcv(m, timeframe, bar_anchor(symbol))


def _session(minutes, timeframe, s0, s1):
    from api.routers.replay import _apply_session
    m = _apply_session(minutes, s0, s1)
    return m if timeframe == "1m" else resample_ohlcv(m, timeframe, bar_anchor("ES"))


@pytest.mark.parametrize("s0, s1, start", [(time(18, 0), time(17, 0), datetime(2022, 1, 12, 18)),
                                           (time(9, 30), time(16, 0), datetime(2022, 1, 13)),
                                           (None, None, datetime(2022, 1, 13))])
@pytest.mark.parametrize("timeframe", ["1m", "5m", "25m", "1h"])
def test_a_days_studies_are_the_long_charts_studies(timeframe, s0, s1, start):
    minutes = _minutes()
    end = datetime(2022, 1, 13, 16, 59)
    long = _session(minutes[minutes.index <= end], timeframe, s0, s1)
    day = _session(minutes[(minutes.index >= start) & (minutes.index <= end)], timeframe, s0, s1)
    warm = load_warmup(Source(minutes), "ES", timeframe, start, s0, s1)
    assert 0 < len(warm) <= WARMUP_BARS and warm.index[-1] <= day.index[0]
    # (25m in 24 hours: the candle over midnight is labelled 23:55 on both sides; the chart's own is used)
    got = serializers.price_data_to_response(day, s0, warmup=warm)
    assert len(got["bars"]) == len(day)                    # nothing extra is drawn
    want = {"ema50": long["close"].ewm(span=50, adjust=False).mean(), "rsi13": calc_rsi(long["close"], 13),
            "atr14": calc_atr(long["high"], long["low"], long["close"], 14)}
    n = min(len(warm), WARMUP_BARS)
    tol = 0.02 if n >= WARMUP_BARS else 40 * (49 / 51) ** n + 0.02     # what is left of the seed after n candles
    for k, w in want.items():
        # 24 hours cuts the candle over midnight in two, so its range (ATR) is a little smaller
        cut = 0.1 if s0 is None and timeframe == "25m" else 0
        np.testing.assert_allclose(got["indicators"][k], w.reindex(day.index), atol=tol + cut, err_msg=k)
    assert all(v is not None for v in got["indicators"]["mfi"])


def test_no_history_leaves_the_chart_as_it_was():
    day = _session(_minutes(days=1), "5m", None, None)
    class Nothing:
        def load(self, *a, **k):
            raise ValueError("no bars")
    warm = load_warmup(Nothing(), "ES", "5m", datetime(2022, 1, 3), None, None)
    assert warm.empty
    cold = serializers.price_data_to_response(day)["indicators"]
    assert serializers.price_data_to_response(day, warmup=warm)["indicators"] == cold


def test_the_report_draws_the_charts_warm_studies():
    from api.report.report import _candlestick_chart
    from src.backtesting.results import BacktestResults

    minutes, start = _minutes(), datetime(2022, 1, 13)
    s0, s1 = time(9, 30), time(16, 0)
    day = _session(minutes[(minutes.index >= start) & (minutes.index <= datetime(2022, 1, 13, 23, 59))], "15m", s0, s1)
    r = BacktestResults("ES", "probe", "15m", start, start, 100_000.0, price_data=day)
    r.warmup = load_warmup(Source(minutes), "ES", "15m", start, s0, s1)
    chart = serializers.price_data_to_response(day, s0, warmup=r.warmup)["indicators"]
    for name, key in (("EMA50", "ema50"), ("RSI(13)", "rsi13")):
        drawn = next(t for t in _candlestick_chart(r).data if t.name == name)
        np.testing.assert_allclose(list(drawn.y), chart[key], atol=0.01)


@pytest.mark.parametrize("hours", [{"session_start": "09:30", "session_end": "16:00"},
                                   {"session_start": "18:00", "session_end": "17:00"}, {}])
@pytest.mark.parametrize("timeframe", ["5m", "25m", "1h"])
def test_export_data_is_the_chart(timeframe, hours, monkeypatch):
    """The file cut finished candles by their label (1h RTH lost 09:30-10:00), began Globex at
    midnight and had no history: its VWAP was up to 42 points off the chart's (2026-12-15)."""
    import io
    from fastapi.testclient import TestClient
    from api.main import app
    from api.routers import backtests, data_export

    src = Source(_minutes())
    src.real_minutes = True
    for module in (backtests, data_export):
        monkeypatch.setattr(module, "_build_provider", lambda *a, **k: src)
    c = TestClient(app)
    day = {"symbol": "ES", "timeframe": timeframe, "data_source": "external_csv", **hours}
    run = c.post("/api/backtests", json={"session_start": None, "session_end": None, **day, "strategy_id": "ma_crossover",
                                         "start_date": "2022-01-13", "end_date": "2022-01-13"}).json()
    chart = c.get(f"/api/backtests/{run['backtest_id']}/price-data").json()
    r = c.get("/api/data/export", params={**day, "start": "2022-01-13", "end": "2022-01-13", "format": "csv"})
    assert r.status_code == 200, r.text[:300]
    file = pd.read_csv(io.BytesIO(r.content), index_col=0, parse_dates=True)
    assert list(file.index) == [pd.Timestamp(b["t"]) for b in chart["bars"]]
    for col, key in (("VWAP", "vwap"), ("EMA 50", "ema50"), ("RSI(13)", "rsi13"), ("CVD", "cvd"), ("ATR(14)", "atr14")):
        np.testing.assert_allclose(file[col], chart["indicators"][key], atol=0.006, err_msg=col)
