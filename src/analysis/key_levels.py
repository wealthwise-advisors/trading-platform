"""Price levels everyone watches (sir's cluster PDF, 2026-12-17: "PDH / PDL, Weekly Open"): the
previous day's high and low, the week's open, and the night's high and low, each with the minute
price reached it. A day runs 6 PM to 6 PM ET; the night is 6 PM to 9:30 AM ET."""
from __future__ import annotations

import pandas as pd

from src.analysis.cvd_cluster import trading_day

CASH_OPEN = pd.Timedelta(hours=9, minutes=30)


def key_levels(minutes: pd.DataFrame, first: pd.Timestamp) -> list[dict]:
    """Levels of every trading day from `first` on. `minutes` (open, high, low, close) must reach back
    over the day and the week before it; a level whose source is missing is left out."""
    if minutes.empty:
        return []
    day_of = trading_day(minutes.index)
    days = day_of.unique()
    out: list[dict] = []
    for i, day in enumerate(days):
        if day < first:
            continue
        today = minutes[day_of == day]
        opens = day + CASH_OPEN
        night, cash = today[today.index < opens], today[today.index >= opens]
        # Monday to Friday by the trading day; the week opens with its first day's first minute.
        monday = day - pd.Timedelta(days=day.weekday())
        week = minutes[(day_of >= monday) & (day_of <= day)]
        rows = []
        if i:
            before = minutes[day_of == days[i - 1]]
            rows += [("Previous day high", float(before["high"].max()), today), ("Previous day low", float(before["low"].min()), today)]
        # Only when the data holds the week's start: a run from Wednesday on has no week open.
        if day_of[0] < monday or week.index[0].weekday() == 6:
            rows.append(("Week open", float(week["open"].iloc[0]), today[today.index > week.index[0]]))
        if len(night) and len(cash):
            rows += [("Overnight high", float(night["high"].max()), cash), ("Overnight low", float(night["low"].min()), cash)]
        for name, price, after in rows:
            if after.empty:
                continue
            hit = after.index[(after["high"] >= price) & (after["low"] <= price)
                              | (after["open"] < price) & (after["high"] >= price)
                              | (after["open"] > price) & (after["low"] <= price)]
            out.append({"name": name, "price": price, "from": after.index[0].isoformat(), "to": today.index[-1].isoformat(),
                        "taken": hit[0].isoformat() if len(hit) else None})
    return out
