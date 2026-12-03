"""One run seen on a larger timeframe (2026-12-02: "in which timeframe is CVD
divergence showing"). price-data and zigzag take an optional `timeframe` that
resamples the stored run, so the chart can check every timeframe from one 1m run
without new routes."""

import pandas as pd
from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def _run():
    r = client.post("/api/backtests", json={
        "symbol": "ES", "timeframe": "1m", "data_source": "synthetic",
        "strategy_id": "rsi_divergence",
        "params": {"rsi_overbought": 94, "rsi_oversold": 2, "swing_lookback": 5},
        "start_date": "2026-10-26", "end_date": "2026-10-27",
        "session_start": "09:30:00", "session_end": "16:00:00",
    })
    assert r.status_code == 200, r.text[:300]
    return r.json()["backtest_id"]


def test_price_data_and_zigzag_on_a_larger_timeframe():
    bid = _run()
    base = client.get(f"/api/backtests/{bid}/price-data").json()
    five = client.get(f"/api/backtests/{bid}/price-data?timeframe=5m").json()
    assert len(five["bars"]) * 5 == len(base["bars"])
    t = [pd.Timestamp(b["t"]) for b in five["bars"]]
    assert all((x.minute % 5) == 0 for x in t)
    # Volume adds up, and CVD comes along for the divergence check.
    assert sum(b["v"] for b in five["bars"]) == sum(b["v"] for b in base["bars"])
    assert len(five["indicators"]["cvd"]) == len(five["bars"])
    zz = client.get(f"/api/backtests/{bid}/zigzag?timeframe=5m").json()
    times = {b["t"] for b in five["bars"]}
    assert zz["zigzag_10"] and all(p["t"] in times for p in zz["zigzag_10"] + zz["zigzag_3"] + zz["zigzag_1"])


def test_without_timeframe_nothing_changes_and_a_bad_one_is_refused():
    bid = _run()
    assert client.get(f"/api/backtests/{bid}/price-data").json() == client.get(f"/api/backtests/{bid}/price-data?timeframe=").json()
    assert client.get(f"/api/backtests/{bid}/price-data?timeframe=7x").status_code == 422
    assert client.get(f"/api/backtests/{bid}/zigzag?timeframe=7x").status_code == 422


def _run_5m():
    r = client.post("/api/backtests", json={
        "symbol": "ES", "timeframe": "5m", "data_source": "synthetic",
        "strategy_id": "rsi_divergence",
        "params": {"rsi_overbought": 94, "rsi_oversold": 2, "swing_lookback": 5},
        "start_date": "2026-10-26", "end_date": "2026-10-27",
        "session_start": "09:30:00", "session_end": "16:00:00",
    })
    assert r.status_code == 200, r.text[:300]
    return r.json()["backtest_id"]


def test_a_finer_timeframe_on_synthetic_data_is_refused_in_words():
    # The demo data is generated per timeframe: its 1m candles would not add up to the 5m run.
    r = client.get(f"/api/backtests/{_run_5m()}/price-data?timeframe=1m")
    assert r.status_code == 422 and "real data" in r.json()["detail"]


def test_a_finer_timeframe_on_real_data_loads_the_runs_minutes(monkeypatch):
    """2026-12-03: a 5m run's Divergences tab shows 1m and 3m too, from the same dates' minutes."""
    from api import store
    from api.routers import backtests as bt
    bid = _run_5m()
    stored = next(v for (u, k), v in store._store.items() if k == bid)
    stored.data_source = "external_csv"
    idx = pd.date_range("2026-10-26 09:30", "2026-10-26 15:59", freq="1min")
    minutes = pd.DataFrame({"open": 100.0, "high": 101.0, "low": 99.0, "close": 100.5, "volume": 10.0}, index=idx)
    calls = []

    class FakeProvider:
        def load(self, symbol, start, end, timeframe):
            calls.append(timeframe)
            return minutes
    monkeypatch.setattr(bt, "_build_provider", lambda *a, **k: FakeProvider())
    one = client.get(f"/api/backtests/{bid}/price-data?timeframe=1m").json()
    assert len(one["bars"]) == len(idx) and one["bars"][0]["t"].startswith("2026-10-26T09:30")
    three = client.get(f"/api/backtests/{bid}/zigzag?timeframe=3m")
    assert three.status_code == 200
    assert calls == ["1m"]                       # loaded once, kept for the next timeframe


def test_a_live_runs_minutes_are_reloaded_once_the_chart_has_moved_past_them(monkeypatch):
    """2026-12-03 audit: a live Schwab run's 1m / 3m views were loaded once and froze while the
    chart kept moving, so the Divergences tab mixed fresh 10m counts with stale 1m ones."""
    from api import store
    from api.routers import backtests as bt
    bid = _run_5m()
    stored = next(v for (u, k), v in store._store.items() if k == bid)
    stored.data_source = "schwab"
    newest = stored.results.price_data.index.max()
    calls = []

    class FakeProvider:
        def load(self, symbol, start, end, timeframe):
            calls.append(timeframe)
            idx = pd.date_range(newest - pd.Timedelta(minutes=59), newest + pd.Timedelta(minutes=4), freq="1min")
            return pd.DataFrame({"open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "volume": 5.0}, index=idx)
    monkeypatch.setattr(bt, "_build_provider", lambda *a, **k: FakeProvider())
    client.get(f"/api/backtests/{bid}/price-data?timeframe=1m")
    client.get(f"/api/backtests/{bid}/price-data?timeframe=1m")
    assert calls == ["1m"]                        # the minutes still cover the run: kept
    # live refresh adds a newer bar to the run
    extra = stored.results.price_data.iloc[[-1]].copy()
    extra.index = [newest + pd.Timedelta(minutes=30)]
    stored.results.price_data = pd.concat([stored.results.price_data, extra])
    client.get(f"/api/backtests/{bid}/price-data?timeframe=1m")
    assert calls == ["1m", "1m"]                  # the chart moved past them: loaded again
