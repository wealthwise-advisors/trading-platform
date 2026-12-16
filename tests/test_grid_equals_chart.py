"""The Market Grid's last candle is the Backtest chart's (2026-12-15): same candles, same VWAP,
and a past Globex range ends at the same close."""
import pytest
from fastapi.testclient import TestClient

from api import replay_store
from api.main import app
from api.routers import backtests, replay
from tests.test_study_warmup import Source, _minutes

client = TestClient(app)


@pytest.mark.parametrize("hours", [{"session_start": "09:30", "session_end": "16:00"},
                                   {"session_start": "18:00", "session_end": "17:00"},
                                   {"session_start": None, "session_end": None}])
def test_every_timeframe_matches(hours, monkeypatch):
    src = Source(_minutes(days=14))
    src.real_minutes = True
    for module in (backtests, replay):
        monkeypatch.setattr(module, "_build_provider", lambda *a, **k: src)
    tfs = ["1m", "5m", "25m", "1h", "4h"]
    base = {"data_source": "external_csv", "symbol": "ES", "strategy_id": "ma_crossover",
            "start_date": "2022-01-12", "end_date": "2022-01-13", **hours}
    r = client.post("/api/replay", json={**base, "timeframes": tfs})
    assert r.status_code == 200, r.text[:300]
    session = replay_store.get(r.json()["replay_id"]).session
    for _ in range(session.total_ticks):
        session.tick()
    context = session.volume_context()
    for tf in tfs:
        run = client.post("/api/backtests", json={**base, "timeframe": tf}).json()
        chart = client.get(f"/api/backtests/{run['backtest_id']}/price-data").json()
        grid = session.backfill_of(tf)["bars"]
        times = [b["t"] for b in chart["bars"]]
        assert [b["t"] for b in grid] == times, tf
        for g, b, v, u in zip(grid, chart["bars"], chart["indicators"]["vwap"], chart["indicators"]["vwap_upper"]):
            assert (g["o"], g["h"], g["l"], g["c"], g["v"]) == (b["o"], b["h"], b["l"], b["c"], b["v"])
            assert g["vwap"] == pytest.approx(v, abs=1e-6) and g["vwap_upper"] == pytest.approx(u, abs=1e-6)
        closes = [w["c"] for w in context[tf]["warm"]] + [b["c"] for b in grid]
        ema = closes[0]
        for c in closes[1:]:
            ema += 2 / 51 * (c - ema)
        tol = 0.05
        assert ema == pytest.approx(chart["indicators"]["ema50"][len(grid) - 1], abs=tol), tf
