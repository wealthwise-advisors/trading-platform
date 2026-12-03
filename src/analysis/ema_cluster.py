"""
EMA Cluster, for the Excel export (specification and answers, 2026-12-03).

Mirrors web/src/lib/emaCluster.ts line for line -- change one, change the other;
tests/test_ema_cluster.py and the browser's emaCluster.test.ts share their cases.

  EMA spread = (max(EMA 9, 20, 50) - min) / EMA 50; a tight cluster at or under delta.
  /ES and /MES on 1m - 1h: |EMA 9 - EMA 20| against the zone table decides instead,
  by its multiple of ATR(14) by default (or points): Compression / Neutral /
  Healthy trend / Overextended. 3m and above 1h: no zones, delta per timeframe.
"""

from __future__ import annotations

import math
import re

import numpy as np
import pandas as pd

#: [minutes, points: compression below, trend from, trend to, overextended above,
#:  then the same four as multiples of ATR(14)].
ES_ZONES = {
    1: (1.5, 3.0, 6.0, 9.0, 0.15, 0.25, 0.60, 0.85),
    5: (3.0, 5.25, 10.25, 14.75, 0.20, 0.35, 0.80, 1.10),
    10: (4.5, 7.5, 14.75, 20.75, 0.25, 0.40, 0.95, 1.30),
    15: (6.0, 9.5, 19.25, 26.75, 0.30, 0.50, 1.15, 1.50),
    20: (7.5, 11.75, 23.75, 32.5, 0.35, 0.55, 1.25, 1.65),
    30: (9.5, 14.75, 29.5, 40.75, 0.40, 0.65, 1.40, 1.85),
    45: (11.75, 18.5, 37.0, 50.25, 0.45, 0.75, 1.55, 2.00),
    60: (14.75, 22.25, 44.5, 59.25, 0.50, 0.85, 1.75, 2.25),
}
#: The app's default delta, every timeframe without a zone row.
DEFAULT_DELTA = 0.0005


def ema_spread(e9: float, e20: float, e50: float) -> float | None:
    vals = (e9, e20, e50)
    if any(v is None or (isinstance(v, float) and math.isnan(v)) for v in vals) or not e50:
        return None
    return (max(vals) - min(vals)) / e50


def es_zone(pts: float, minutes: int | None, atr_value: float | None, by: str = "atr") -> str | None:
    row = ES_ZONES.get(minutes) if minutes is not None else None
    if row is None:
        return None
    use_atr = by == "atr" and atr_value is not None and not math.isnan(atr_value) and atr_value > 0
    v = pts / atr_value if use_atr else pts
    squeeze, lo, hi, over = row[4:] if use_atr else row[:4]
    if v < squeeze:
        return "Compression"
    if v > over:
        return "Overextended"
    if lo <= v <= hi:
        return "Healthy trend"
    return "Neutral"


def atr(df: pd.DataFrame, length: int = 14) -> pd.Series:
    """Average True Range, Wilder's smoothing, NaN until `length` bars (as the browser's)."""
    h, lo, c = df["high"].to_numpy(float), df["low"].to_numpy(float), df["close"].to_numpy(float)
    out = np.full(len(h), np.nan)
    prev, total = math.nan, 0.0
    for i in range(len(h)):
        tr = h[i] - lo[i] if i == 0 else max(h[i] - lo[i], abs(h[i] - c[i - 1]), abs(lo[i] - c[i - 1]))
        if i < length:
            total += tr
            prev = total / length if i == length - 1 else math.nan
        else:
            prev = (prev * (length - 1) + tr) / length
        out[i] = prev
    return pd.Series(out, index=df.index)


def timeframe_minutes(tf: str) -> int | None:
    m = re.fullmatch(r"(\d+)(mo|m|h|d|w)", (tf or "").lower())
    return int(m.group(1)) * {"m": 1, "h": 60, "d": 1440, "w": 10080, "mo": 43200}[m.group(2)] if m else None


def ema_cluster_columns(e9: pd.Series, e20: pd.Series, e50: pd.Series, atrs: pd.Series,
                        timeframe: str, symbol: str, by: str = "atr",
                        delta: float = DEFAULT_DELTA) -> pd.DataFrame:
    """The export's EMA Cluster columns, one row per candle."""
    minutes = timeframe_minutes(timeframe)
    table = bool(re.fullmatch(r"M?ES", (symbol or "").upper())) and minutes in ES_ZONES
    spread, pts, words = [], [], []
    for a, b, c, t in zip(e9, e20, e50, atrs):
        sp = ema_spread(a, b, c)
        if sp is None:
            spread.append(np.nan)
            pts.append(np.nan)
            words.append(None)
            continue
        p = abs(a - b)
        spread.append(sp * 100)
        pts.append(p)
        words.append(es_zone(p, minutes, t, by) if table else ("Tight cluster" if sp <= delta else "Not clustered"))
    out = pd.DataFrame({"EMA spread %": spread, "EMA 9 − EMA 20": pts, "ATR(14)": atrs.to_numpy(float)}, index=e9.index)
    out["vs ATR(14)"] = out["EMA 9 − EMA 20"] / out["ATR(14)"]
    out["EMA Cluster"] = words
    return out
