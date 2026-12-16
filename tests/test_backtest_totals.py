"""The totals around a run's trades (2026-12-16), checked against trades rebuilt by hand on 31 days."""
from datetime import datetime

import numpy as np
import pandas as pd
import pytest

from src.backtesting.engine import BacktestEngine
from src.backtesting.metrics import compute_metrics, periods_per_year
from src.backtesting.results import BacktestResults
from src.strategies.ma_crossover import MACrossoverStrategy


class Rising:
    """Flat, then falling, then rising: a crossover whose trade is still open at the end."""
    serves_minutes = False

    def load(self, symbol, start, end, timeframe):
        close = np.r_[np.full(30, 5000.0), np.linspace(5000, 4980, 20), np.linspace(4980, 5040, 30)]
        idx = pd.date_range("2025-01-06 09:30", periods=len(close), freq="5min")
        df = pd.DataFrame({"open": close, "high": close + 1, "low": close - 1, "close": close, "volume": 10.0}, index=idx)
        return df[(df.index >= start) & (df.index <= end)]


def _run(end=datetime(2025, 1, 6, 23)):
    return BacktestEngine(Rising(), MACrossoverStrategy(), "ES", timeframe="5m", commission_per_contract=2.5).run(
        datetime(2025, 1, 6), end)


def test_the_last_trade_pays_to_close_too():
    r = _run()
    last = r.trades[-1]
    assert last.exit_order_id == "forced_close" and last.commission == 5.0
    assert r.equity_curve.iloc[-1] == pytest.approx(100_000 + r.total_pnl)


def test_a_run_without_trades_keeps_its_capital():
    r = _run(datetime(2025, 1, 6, 10, 30))
    assert r.total_trades == 0 and r.final_capital == 100_000


def test_sharpe_counts_the_candles_in_a_year():
    five = pd.date_range("2025-01-05 18:00", periods=276, freq="5min")
    assert periods_per_year(five) == pytest.approx(252 * 276)
    assert periods_per_year(pd.bdate_range("2025-01-06", periods=40)) == pytest.approx(252)
    assert periods_per_year(pd.date_range("2025-01-06", periods=40, freq="7D")) == pytest.approx(52.2, abs=0.1)
    rng = np.random.default_rng(1)
    r = compute_metrics(BacktestResults("ES", "x", "5m", None, None, 100_000.0, trades=_run().trades,
                                        equity_curve=pd.Series(100_000 + np.cumsum(rng.normal(2, 50, 276)), index=five)))
    x = r.equity_curve.pct_change().dropna()
    assert r.sharpe_ratio == pytest.approx(x.mean() / x.std() * np.sqrt(252 * 276))
