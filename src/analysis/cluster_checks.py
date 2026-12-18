"""Sir's entry and exit on a CVD cluster (his answers, 18 Dec 2026), on closed 1-minute candles.

Enter   after the wait minute, once a minute has closed beyond the last 10 Leg point against the
        cluster (the PDF's Market Structure Shift) and at least 8 of the 9 parameters agree. No time
        limit: it stays open until price reaches the stop level, or the trading day ends.
Stop    6 points beyond the cluster's low (Buy) or high (Sell).
Exit    change of character: a minute closes beyond the last higher low (Buy) or lower high (Sell)
        that a new point has already confirmed. "Will touch base later on this but now fix this way."

Mine, not his, until he says otherwise: the trading day's end closes a trade (the CVD day is the
cluster's), and a fill is the next minute's open, the stop its own price or a worse open.
"""
from __future__ import annotations

import pandas as pd

from src.analysis.cvd_cluster import trading_day
from src.analysis.indicators import calc_mfi, calc_rsi, calc_stochrsi, calc_volume_profile, calc_vwap_bands
from src.analysis.swing_count import calc_swing_count
from src.data.warmup import with_warmup

MINUTE = pd.Timedelta(minutes=1)
STOP_POINTS = 6.0
MAY_MISS = 1
#: RSI 13, RSI 2, StochRSI, MFI: above for a Buy, below for a Sell. RSI 2 Sell is 5, sir's own correction.
LIMITS = (("RSI 13", "rsi13", 60, 40), ("RSI 2", "rsi2", 94, 5), ("StochRSI", "stoch", 80, 20), ("MFI", "mfi", 55, 45))


class Day:
    """One trading day's minutes with every study, and its swing points as they stood at any minute."""

    def __init__(self, minutes: pd.DataFrame, studies: pd.DataFrame, dev_10: float, dev_3: float, cache: dict | None = None):
        self.m, self.s, self.dev, self._zz = minutes, studies, (dev_10, dev_3), {} if cache is None else cache

    def swings(self, i: int) -> pd.DataFrame:
        """10 Leg points counted on the first i + 1 candles."""
        key = ("swings", self.m.index[0], i, float(self.m["close"].iloc[i]), self.dev)
        if key not in self._zz:
            x = self.m.iloc[:i + 1]
            self._zz[key] = calc_swing_count(x["high"], x["low"], x["close"], dev_10=self.dev[0], dev_3=self.dev[1], open_=x["open"])[0]
        return self._zz[key]

    def quick(self, i: int, buy: bool) -> list[dict]:
        """The seven parameters that need no recount."""
        s, px, out = self.s.iloc[i], float(self.m["close"].iloc[i]), []

        def add(name: str, need: str, value: str, ok) -> None:
            out.append({"name": name, "need": need, "value": value, "ok": bool(ok)})

        if pd.notna(s["vwap"]) and pd.notna(s["band"]):
            band = float(s["vwap"] - s["band"] if buy else s["vwap"] + s["band"])
            add("VWAP band", "above −1" if buy else "below +1", f"{band:.2f}", px > band if buy else px < band)
        a, m, z = s["ema9"], s["ema20"], s["ema50"]
        order = "up" if a > m > z else "down" if a < m < z else "mixed"
        add("EMA 9 · 20 · 50", "up" if buy else "down", order, order == ("up" if buy else "down"))
        for name, key, up, down in LIMITS:
            if pd.notna(s[key]):
                add(name, f"above {up}" if buy else f"below {down}", f"{s[key]:.1f}", s[key] > up if buy else s[key] < down)
        if pd.notna(s["vol_avg"]):
            add("Volume", "above its 20 average", f"{s['volume'] / s['vol_avg']:.2f}x" if s["vol_avg"] else "–", s["volume"] > s["vol_avg"])
        return out

    def checks(self, i: int, buy: bool) -> list[dict]:
        """All nine, in sir's order."""
        quick, x, px = self.quick(i, buy), self.m.iloc[:i + 1], float(self.m["close"].iloc[i])
        zz = self.swings(i) if i > 1 else pd.DataFrame()
        last = {k: g["structure"].iloc[-1] for k, g in zz.groupby("type")} if len(zz) else {}
        out = [{"name": "Swing 10 Leg", "need": "HH and HL" if buy else "LH and LL", "value": " ".join(last.get(k, "–") for k in "HL"),
                "ok": (last.get("H"), last.get("L")) == (("HH", "HL") if buy else ("LH", "LL"))}]
        poc = calc_volume_profile(x["high"], x["low"], x["close"], x.get("volume")).get("poc")
        out += [k for k in quick if k["name"] in ("VWAP band", "EMA 9 · 20 · 50")]
        if poc is not None:
            out.append({"name": "POC of the day", "need": "price above" if buy else "price below", "value": f"{poc:.2f}",
                        "ok": bool(px > poc if buy else px < poc)})
        return out + [k for k in quick if k["name"] not in ("VWAP band", "EMA 9 · 20 · 50")]


def studies(minutes: pd.DataFrame, warmup: pd.DataFrame | None, session_start) -> pd.DataFrame:
    full = with_warmup(minutes, warmup)
    close, nan = full["close"], float("nan")
    volume = full["volume"] if "volume" in full else pd.Series(nan, index=full.index)
    vwap, upper, _ = calc_vwap_bands(minutes["high"], minutes["low"], minutes["close"], minutes.get("volume"),
                                     session_start=session_start, price=minutes.get("vwap_price"))
    out = pd.DataFrame({**{f"ema{n}": close.ewm(span=n, adjust=False).mean() for n in (9, 20, 50)},
                        "rsi2": calc_rsi(close, 2), "rsi13": calc_rsi(close, 13), "stoch": calc_stochrsi(close)[0],
                        "mfi": calc_mfi(full["high"], full["low"], close, full.get("volume")),
                        "volume": volume, "vol_avg": volume.rolling(20).mean()}).reindex(minutes.index)
    return out.assign(vwap=vwap, band=(upper - vwap) / 2)          # the bands returned are the 2 deviation ones


def trade_of(c: dict, day: Day, quiet=lambda t: False) -> dict:
    """`checks` at the entry (or where most agreed), `structure`, and `trade` {enter, entry, stop, exit,
    exit_price, why, points, best}; `trade` None with `waiting` saying what never came. `quiet(t)`: no new
    trade at that time (news)."""
    m, buy, sign = day.m, c["side"] == "Buy", 1 if c["side"] == "Buy" else -1
    # float64: the CSV loads float32, which the server cannot send and which rounds.
    t, (o, h, lo, cl) = m.index, (m[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    made, first = t.searchsorted(pd.Timestamp(c["t"])), t.searchsorted(pd.Timestamp(c["enter"])) - 1     # the wait minute's candle
    stop = c["price"] - sign * STOP_POINTS
    out = {**c, "checks": [], "structure": None, "trade": None, "stop": stop, "waiting": None}
    closed = t.searchsorted(pd.Timestamp(c["closed"])) - 1
    zz = day.swings(closed)
    back = zz[(zz["type"] == ("H" if buy else "L")) & (zz.index < pd.Timestamp(c["t"]))] if len(zz) else zz
    level = float(back["price"].iloc[-1]) if len(back) else None
    broke = next((i for i in range(made, len(m)) if (cl[i] - level) * sign > 0), None) if level is not None else None
    if level is not None:
        out["structure"] = {"t": back.index[-1].isoformat(), "price": level, "broken": (t[broke] + MINUTE).isoformat() if broke is not None else None}

    def hit(i: int) -> bool:
        return lo[i] <= stop if buy else h[i] >= stop

    if any(hit(i) for i in range(closed + 1, min(first + 1, len(m)))):
        return {**out, "waiting": "price hit the stop level before the entry minute"}
    entry, best = None, -1
    for i in range(first, len(m) - 1):
        if i > first and hit(i):
            out["waiting"] = "price hit the stop level first"
            break
        quick = day.quick(i, buy)
        sure = sum(k["ok"] for k in quick)
        # The two slow ones add two at most: worked out only where an entry is possible.
        if i == first or sure + 2 >= 9 - MAY_MISS:
            now = day.checks(i, buy)
            n = sum(k["ok"] for k in now)
            if n > best:
                best, out["checks"], out["checked"] = n, now, (t[i] + MINUTE).isoformat()
            if n >= len(now) - MAY_MISS and len(now) == 9 and broke is not None and broke <= i and not quiet(t[i + 1]):
                entry, out["checks"], out["checked"] = i + 1, now, (t[i] + MINUTE).isoformat()
                break
    if entry is None:
        out["waiting"] = out["waiting"] or ("price never confirmed it" if broke is None else "8 of 9 parameters never agreed")
        return out
    price, top, why, at, leave = float(o[entry]), 0.0, "day end", len(m) - 1, float(cl[-1])
    for i in range(entry, len(m)):
        if hit(i):                                                         # the worst first, inside one candle
            why, at, leave = "stop", i, float(min(stop, o[i]) if buy else max(stop, o[i]))
            break
        top = max(top, (h[i] - price) if buy else (price - lo[i]))
        # The last higher low (lower high) with a later point after it, as it stood one candle ago.
        zz = day.swings(i - 1)
        kind, other = ("L", "HL") if buy else ("H", "LH")
        held = zz[(zz["type"] == kind) & (zz.index < zz.index[-1])] if len(zz) else zz
        if len(held) and held["structure"].iloc[-1] == other and (cl[i] - float(held["price"].iloc[-1])) * sign < 0:
            nxt = i + 1 < len(m)
            why, at, leave = "change of character", i + 1 if nxt else i, float(o[i + 1]) if nxt else float(cl[i])
            break
    # The minute it left in; a trade still on at the last candle leaves when that one closes.
    left = t[at] + MINUTE if why == "day end" else t[at]
    out["trade"] = {"enter": t[entry].isoformat(), "entry": price, "stop": stop, "exit": left.isoformat(), "exit_price": leave,
                    "why": why, "points": (leave - price) * sign, "best": float(top), "open": False}
    return out


def add_trades(clusters: list[dict], minutes: pd.DataFrame, warmup: pd.DataFrame | None, session_start,
               dev_10: float = 0.0010, dev_3: float = 0.0005, live: bool = False, quiet=lambda t: False,
               cache: dict | None = None) -> list[dict]:
    """Every cluster with its checklist, structure and trade. `live`: the last day is still running, so a
    trade at its end is open, not closed."""
    if not clusters:
        return clusters
    s, day_of, days = studies(minutes, warmup, session_start), trading_day(minutes.index), {}
    out = []
    for c in clusters:
        key = trading_day(pd.DatetimeIndex([pd.Timestamp(c["t"])]))[0]
        if key not in days:
            part = day_of == key
            days[key] = Day(minutes[part], s[part], dev_10, dev_3, cache)
        x = trade_of(c, days[key], quiet)
        if x["trade"]:
            x["trade"]["open"] = bool(live and x["trade"]["why"] == "day end" and key == day_of[-1])
        out.append(x)
    return out
