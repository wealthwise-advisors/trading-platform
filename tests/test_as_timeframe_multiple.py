"""A larger timeframe that is not a whole multiple of the run's (3m -> 10m, 15m -> 20m) is built
from the run's minutes: merging the run's own candles put whole candles in the wrong bucket."""
from types import SimpleNamespace

import numpy as np
import pandas as pd

import api.routers.backtests as bt
from src.data.resample import bar_anchor, resample_ohlcv


def _minutes() -> pd.DataFrame:
    idx = pd.date_range("2024-08-02 09:30", periods=240, freq="1min")
    rng = np.random.default_rng(7)
    c = 5400 + rng.normal(0, 1, len(idx)).cumsum()
    return pd.DataFrame({"open": c, "high": c + 1, "low": c - 1, "close": c, "volume": rng.integers(1, 100, len(idx))}, index=idx)


def _stored(minutes, run_tf):
    run = resample_ohlcv(minutes, run_tf, bar_anchor("ES"))
    return SimpleNamespace(results=SimpleNamespace(price_data=run, timeframe=run_tf, symbol="ES"))


def test_non_multiple_comes_from_minutes(monkeypatch):
    m = _minutes()
    monkeypatch.setattr(bt, "_run_minutes", lambda stored: m)
    for run_tf, tf in [("3m", "10m"), ("3m", "25m"), ("15m", "20m")]:
        got = bt._as_timeframe(_stored(m, run_tf), tf)
        want = resample_ohlcv(m, tf, bar_anchor("ES"))
        pd.testing.assert_frame_equal(got[["open", "high", "low", "close"]], want[["open", "high", "low", "close"]])


def test_whole_multiple_still_merges_the_run(monkeypatch):
    m = _minutes()
    monkeypatch.setattr(bt, "_run_minutes", lambda stored: (_ for _ in ()).throw(AssertionError("minutes not needed")))
    got = bt._as_timeframe(_stored(m, "15m"), "30m")
    assert len(got) == 8
