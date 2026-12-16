"""Morning / Evening Star need a small middle candle (2026-12-16)."""
import pandas as pd
import pytest

from src.analysis.candlestick_patterns import detect_candlestick_patterns


def _names(*candles):
    df = pd.DataFrame(candles, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2025-01-06 09:30", periods=len(candles), freq="5min"), dtype=float)
    return {p.pattern for p in detect_candlestick_patterns(df)}


@pytest.mark.parametrize("middle_close, star", [(5000.5, True), (4995.0, False)])     # a body of 0.5, then of 5 points
def test_a_morning_star_has_a_small_middle_candle(middle_close, star):
    got = _names((5010, 5011, 4999, 5000), (5000, 5001, 4994, middle_close), (5000, 5010, 4999, 5009))
    assert ("morning_star" in got) is star


@pytest.mark.parametrize("middle_close, star", [(5009.5, True), (5015.0, False)])
def test_an_evening_star_has_a_small_middle_candle(middle_close, star):
    got = _names((5000, 5011, 4999, 5010), (5010, 5016, 5009, middle_close), (5010, 5011, 5000, 5001))
    assert ("evening_star" in got) is star
