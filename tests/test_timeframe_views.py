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
