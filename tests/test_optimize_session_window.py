"""The optimizer and walk-forward run each day over the same session window as a plain backtest.
They ran midnight to 23:59 by the calendar: on Globex (18:00-17:00) that dropped the evening
before and took in the next session's first hours, so every ranked row differed from the run the
chart shows for the same settings (year check, 2018-03-05..13, 2026-12-23)."""
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from api import research
from api.main import app
from api.routers import optimize
from api.schemas.optimize import OptimizeRequest

client = TestClient(app)
BODY = {"data_source": "synthetic", "symbol": "ES", "timeframe": "15m", "start_date": "2026-11-03",
        "end_date": "2026-11-05", "session_start": "18:00:00", "session_end": "17:00:00"}
GLOBEX = (datetime(2026, 11, 2, 18, 0), datetime(2026, 11, 5, 16, 59))


@pytest.fixture
def seen(monkeypatch):
    got = []
    fake = lambda r, s, e, **k: got.append((s, e)) or []      # noqa: E731
    monkeypatch.setattr(optimize, "sweep", fake)
    monkeypatch.setattr(research, "sweep", fake)
    return got


def test_the_optimizer_runs_the_session_a_backtest_runs(seen):
    client.post("/api/optimize", json={**BODY, "strategy_id": "ma_crossover"})
    assert seen[0] == GLOBEX


def test_walk_forward_windows_open_the_evening_before(seen):
    research.walk_forward(OptimizeRequest(**{**BODY, "strategy_id": "ma_crossover"}), folds=1, train_blocks=1)
    s, e = seen[0]
    assert (s.hour, s.day, e.hour, e.minute) == (18, 2, 16, 59)
