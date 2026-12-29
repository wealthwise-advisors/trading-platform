"""The "All timeframes" table: sir's 12 timeframes, each with what the chart itself shows on that timeframe."""
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from api.main import app

MACRO_MESO_MICRO = ["4h", "1h", "45m", "30m", "35m", "25m", "20m", "15m", "10m", "5m", "3m", "1m"]


def test_every_timeframe_reads_as_its_own_chart():
    client = TestClient(app)
    body = {"data_source": "synthetic", "symbol": "ES", "strategy_id": "rsi_divergence", "timeframe": "1m",
            "start_date": "2026-11-09", "end_date": "2026-11-12"}
    bid = client.post("/api/backtests", json=body).json()["backtest_id"]
    got = client.get(f"/api/backtests/{bid}/timeframe-trend").json()
    assert list(got) == MACRO_MESO_MICRO
    minutes = {"4h": 240, "1h": 60}
    for tf, s in got.items():
        zz = client.get(f"/api/backtests/{bid}/zigzag", params={"timeframe": tf, "dev_3": 0.0005, "dev_10": 0.0010}).json()["zigzag_10"]
        step = timedelta(minutes=minutes.get(tf) or int(tf[:-1]))
        assert s["swing"] == [{"t": (datetime.fromisoformat(z["t"]) + step).isoformat(), "s": z["structure"]} for z in zz], tf
        chart = client.get(f"/api/backtests/{bid}/price-data", params={"timeframe": tf}).json()
        assert len(s["t"]) == len(chart["bars"]) > 0, tf
        assert s["rsi13"] == chart["indicators"]["rsi13"], tf
        assert s["stoch"] == chart["indicators"]["stochrsi_d"], tf   # the line sir's support rule was tested on
        assert s["mfi"] == chart["indicators"]["mfi"], tf
