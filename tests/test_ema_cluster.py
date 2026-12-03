"""EMA Cluster in Python, for the Excel export (2026-12-03). The same rules and the same cases as
web/src/lib/emaCluster.test.ts, so the chart, the Market Grid and the Excel cannot disagree."""

import numpy as np
import pandas as pd

from src.analysis.ema_cluster import atr, ema_cluster_columns, es_zone, ema_spread


def test_spread_matches_the_specification_examples():
    assert round(ema_spread(100.12, 100.05, 99.98), 4) == 0.0014
    assert round(ema_spread(103.5, 101.8, 99.98), 4) == 0.0352
    assert round(ema_spread(7412.25, 7410.75, 7409.5), 6) == 0.000371


def test_zones_by_atr_and_by_points():
    assert es_zone(2, 5, 20) == "Compression"
    assert es_zone(10, 5, 20) == "Healthy trend"
    assert es_zone(30, 5, 20) == "Overextended"
    assert es_zone(5, 5, 20) == "Neutral"
    assert es_zone(230, 60, 100) == "Overextended"      # 1h: > 2.25x ATR
    assert es_zone(200, 60, 100) == "Neutral"
    assert es_zone(2.75, 5, 20, by="points") == "Compression"
    assert es_zone(15, 5, 20, by="points") == "Overextended"
    assert es_zone(2.75, 5, None) == "Compression"       # no ATR yet: points
    assert es_zone(2, 3, 20) is None and es_zone(2, 240, 20) is None


def test_atr_wilder():
    df = pd.DataFrame({"high": [102.0] * 20, "low": [100.0] * 20, "close": [101.0] * 20})
    a = atr(df, 14)
    assert np.isnan(a.iloc[12]) and abs(a.iloc[13] - 2) < 1e-9


def test_columns_per_candle():
    idx = pd.date_range("2026-12-01 09:30", periods=3, freq="5min")
    e9, e20, e50 = pd.Series([7412.25, 7420.0, np.nan], idx), pd.Series([7410.75, 7410.0, 1.0], idx), pd.Series([7409.5] * 3, idx)
    atrs = pd.Series([20.0, 20.0, 20.0], idx)
    cols = ema_cluster_columns(e9, e20, e50, atrs, timeframe="5m", symbol="ES")
    words = lambda c: [None if pd.isna(w) else w for w in c["EMA Cluster"]]   # an empty cell, however pandas stores it
    assert words(cols) == ["Compression", "Healthy trend", None]
    assert round(cols["EMA 9 − EMA 20"].iloc[0], 2) == 1.5 and round(cols["vs ATR(14)"].iloc[0], 3) == 0.075
    # 4h has no zones: the spread against delta (0.0005) decides
    four = ema_cluster_columns(e9, e20, e50, atrs, timeframe="4h", symbol="ES")
    assert words(four) == ["Tight cluster", "Not clustered", None]
    # not /ES: delta too
    assert ema_cluster_columns(e9, e20, e50, atrs, timeframe="5m", symbol="NQ")["EMA Cluster"].iloc[0] == "Tight cluster"
