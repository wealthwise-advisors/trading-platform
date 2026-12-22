"""Sir's multi-timeframe CVD divergence cluster (PDF and answers, 2026-12-17).

    Buy   price lower low,   CVD higher low
    Sell  price higher high, CVD lower high

on 1h or 30m, and on 15m, 5m and 1m, between two 10 Leg points of that kind in a row, each
newer point inside the bigger timeframe's candle. Score 4 / 3 / 2.5 / 1.5 / 1.
CVD is counted once a day here, from 6 PM ET (5 PM CT); the CVD study keeps its three sessions.
Section 4 of the PDF (pivot settings, stale pivots) is left out, on sir's word.

Judged minute by minute on the candles closed by then: a swing point can move when price goes on,
so the finished chart loses clusters that were there live (5 Mar 2024: three, then none).
"""
from __future__ import annotations

import pandas as pd

from src.analysis.swing_count import calc_swing_count

WEIGHTS = {60: 4.0, 30: 3.0, 15: 2.5, 5: 1.5, 1: 1.0}
NAMES = {60: "1h", 30: "30m", 15: "15m", 5: "5m", 1: "1m"}
#: The PDF's anchor window: the 1-minute point is at most this old when the cluster completes.
WINDOW = pd.Timedelta(minutes=120)
_AGG = {"open": "first", "high": "max", "low": "min", "close": "last"}


def _min(n: int) -> pd.Timedelta:
    return pd.Timedelta(minutes=n)


def trading_day(index: pd.DatetimeIndex) -> pd.DatetimeIndex:
    """6 PM ET to 6 PM ET, named by the date it ends on."""
    return (index + pd.Timedelta(hours=6)).normalize()


def day_clusters(minutes: pd.DataFrame, dev_10: float, dev_3: float, cache: dict) -> list[dict]:
    """Clusters of one trading day's closed 1-minute bars (open, high, low, close, delta)."""
    cvd = minutes["delta"].cumsum()
    frames = {n: minutes if n == 1 else minutes.groupby(minutes.index.floor(f"{n}min")).agg(_AGG) for n in WEIGHTS}
    ends = {n: f.index + _min(n) for n, f in frames.items()}

    def end(t: pd.Timestamp, price: float, total: float, n: int, kind: str) -> dict:
        """One end of a divergence as it is drawn: the minute of the low / high, and the candle's last minute with its CVD."""
        x = minutes.loc[t:t + _min(n - 1)]
        at = x["low"].idxmin() if kind == "L" else x["high"].idxmax()
        return {"t": at.isoformat(), "price": price, "cvd_t": x.index[-1].isoformat(), "cvd": total}

    def divergences(n: int, now: pd.Timestamp, kind: str) -> list[tuple[pd.Timestamp, float, dict]]:
        """(time, price, both ends) of every 10 Leg point of `kind` standing at `now` that diverges from the one before."""
        k = int(ends[n].searchsorted(now, side="right"))
        if k < 3:
            return []
        x = frames[n].iloc[:k]
        key = (x.index[0], n, k, float(x["close"].iloc[-1]), dev_10, dev_3)
        if key not in cache:
            zz = calc_swing_count(x["high"], x["low"], x["close"], dev_10=dev_10, dev_3=None, open_=x["open"])[0]
            found: dict[str, list] = {"L": [], "H": []}
            for t, g in zz.groupby("type") if len(zz) else ():
                at = [(i, float(p), float(cvd.asof(i + _min(n - 1)))) for i, p in zip(g.index, g["price"], strict=True)]
                for (t1, p1, c1), (t2, p2, c2) in zip(at, at[1:], strict=False):
                    if (p2 < p1 and c2 > c1) if t == "L" else (p2 > p1 and c2 < c1):
                        found[t].append((t2, p2, {"tf": NAMES[n], "from": end(t1, p1, c1, n, t), "to": end(t2, p2, c2, n, t)}))
            cache[key] = found
        return cache[key][kind]

    def inside(t: pd.Timestamp, n: int, big: pd.Timestamp, size: int) -> bool:
        return big <= t and t + _min(n) <= big + _min(size)

    out, seen = [], set()
    # Every minute candle's close, and every bigger candle's close by the clock: through a pause in trading (16:15-16:30
    # every day until 2012, 17:00-18:00 now) a candle still closes on time. Never past the newest minute.
    last = minutes.index[-1] + _min(1)
    checks = sorted({*(minutes.index + _min(1)), *(e for n, x in ends.items() if n > 1 for e in x if e <= last)})
    for now in checks:
        for kind in "LH":
            # Biggest first: the 1-minute recount, the slow one, runs only when the rest agree.
            for q, _, mid in divergences(15, now, kind):
                if (kind, q) in seen or now > q + _min(15) + WINDOW:
                    continue
                anchors = {n: d for n in (60, 30) for a, _, d in divergences(n, now, kind) if inside(q, 15, a, n)}
                fives = [d for f, _, d in divergences(5, now, kind) if inside(f, 5, q, 15)]
                if not anchors or not fives:
                    continue
                # The last one inside the 15m candle: its final sweep.
                ones = [x for x in divergences(1, now, kind) if inside(x[0], 1, q, 15) and now <= x[0] + WINDOW]
                if not ones:
                    continue
                seen.add((kind, q))
                tfs = [*anchors, 15, 5, 1]
                out.append({"side": "Buy" if kind == "L" else "Sell", "t": ones[-1][0].isoformat(), "price": ones[-1][1],
                            "score": sum(WEIGHTS[n] for n in tfs), "tfs": [NAMES[n] for n in tfs],
                            "closed": now.isoformat(), "enter": (now + _min(1)).isoformat(),
                            "divergences": [*anchors.values(), mid, fives[-1], ones[-1][2]]})
    return out


def find_clusters(minutes: pd.DataFrame, dev_10: float = 0.0010, dev_3: float = 0.0005,
                  cache: dict | None = None) -> list[dict]:
    """Every cluster in closed 1-minute bars, oldest first. `cache` keeps the swing counts between
    calls: a live chart asks again every minute and only the newest candles are new."""
    cache = {} if cache is None else cache
    if minutes.empty or "delta" not in minutes:
        return []
    return [c for _, day in minutes.groupby(trading_day(minutes.index)) for c in day_clusters(day, dev_10, dev_3, cache)]
