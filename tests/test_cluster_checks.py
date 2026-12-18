"""Sir's entry and exit on a CVD cluster (18 Dec 2026). The swing points and the parameters are given
here, so each case changes one thing; the studies themselves have their own tests."""
import numpy as np
import pandas as pd
import pytest

import src.analysis.cluster_checks as ck

DAY = "2024-03-05"
T = lambda hhmm: pd.Timestamp(f"{DAY} {hhmm}")  # noqa: E731
CLUSTER = {"side": "Buy", "t": f"{DAY}T08:43:00", "price": 95.0, "closed": f"{DAY}T09:00:00", "enter": f"{DAY}T09:01:00"}
NAMES = ["Swing 10 Leg", "VWAP band", "EMA 9 · 20 · 50", "POC of the day", "RSI 13", "RSI 2", "StochRSI", "MFI", "Volume"]


def flat(**closes):
    """100 all day; t0905=111 closes 9:05 there (and stretches its candle to it)."""
    idx = pd.date_range("2024-03-04 18:00", T("12:00"), freq="1min", inclusive="left")
    m = pd.DataFrame({"open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0, "volume": 10.0}, index=idx)
    for k, c in closes.items():
        at = T(f"{k[1:3]}:{k[3:]}")
        m.loc[at, ["close", "high", "low"]] = [c, max(c, 101.0), min(c, 99.0)]
    return m


@pytest.fixture
def world(monkeypatch):
    """agree: how many of nine say yes (or a function of the minute). points: the swing points, each
    standing from its own minute on."""
    w = {"agree": 9, "points": [("07:00", 110.0, "H", "H"), ("08:43", 95.0, "L", "LL")]}

    def swings(self, i):
        rows = [p for p in w["points"] if T(p[0]) <= self.m.index[i]]
        return pd.DataFrame([p[1:] for p in rows], columns=["price", "type", "structure"], index=pd.DatetimeIndex([T(p[0]) for p in rows]))

    def checks(self, i, buy):
        n = w["agree"](self.m.index[i]) if callable(w["agree"]) else w["agree"]
        return [{"name": k, "need": "", "value": "", "ok": j >= 9 - n} for j, k in enumerate(NAMES)]
    monkeypatch.setattr(ck.Day, "swings", swings)
    monkeypatch.setattr(ck.Day, "checks", checks)
    monkeypatch.setattr(ck.Day, "quick", lambda self, i, buy: [k for k in checks(self, i, buy) if k["name"] not in ("Swing 10 Leg", "POC of the day")])
    return w


def run(m, c=CLUSTER, **kw):
    return ck.add_trades([c], m, None, None, **kw)[0]


def test_entry_is_the_next_open_once_structure_broke_and_enough_agree(world):
    m = flat(t0910=110.25)
    m.loc[T("09:11"), "open"] = 109.5
    got = run(m)
    assert got["structure"] == {"t": f"{DAY}T07:00:00", "price": 110.0, "broken": f"{DAY}T09:11:00"}
    assert (got["trade"]["enter"], got["trade"]["entry"], got["trade"]["stop"]) == (f"{DAY}T09:11:00", 109.5, 89.0)


def test_a_wick_through_the_structure_is_no_break(world):
    m = flat()
    m.loc[T("09:10"), "high"] = 115.0
    got = run(m)
    assert got["trade"] is None and got["waiting"] == "price never confirmed it"


def test_one_may_be_missing_two_may_not(world):
    m = flat(t0905=110.25)
    world["agree"] = 8
    assert run(m)["trade"] is not None
    world["agree"] = 7
    got = run(m)
    assert got["trade"] is None and got["waiting"] == "8 of 9 parameters never agreed"


def test_it_waits_as_long_as_it_takes(world):
    world["agree"] = lambda t: 9 if t >= T("11:20") else 3
    assert run(flat(t0905=110.25))["trade"]["enter"] == f"{DAY}T11:21:00"


def test_no_trade_once_the_stop_level_was_reached(world):
    world["agree"] = lambda t: 9 if t >= T("09:30") else 3
    got = run(flat(t0905=110.25, t0915=88.75))
    assert got["trade"] is None and got["waiting"] == "price hit the stop level first"
    assert run(flat(t0900=80.0))["waiting"] == "price hit the stop level before the entry minute"


def test_stop_is_six_points_past_the_low_and_a_gap_fills_worse(world):
    m = flat(t0905=110.25)
    m.loc[T("10:00"), "low"] = 89.0
    got = run(m)["trade"]
    assert (got["why"], got["exit"], got["exit_price"], got["points"]) == ("stop", f"{DAY}T10:00:00", 89.0, -11.0)
    m.loc[T("10:00"), ["open", "low"]] = [85.0, 84.0]
    assert run(m)["trade"]["exit_price"] == 85.0


def test_exit_on_a_close_under_the_last_confirmed_higher_low(world):
    world["points"] += [("09:30", 120.0, "H", "HH"), ("09:45", 98.0, "L", "HL"), ("10:00", 125.0, "H", "HH")]
    m = flat(t0905=110.25, t0950=97.0, t1010=97.75)
    m.loc[T("10:11"), "open"] = 97.5
    got = run(m)["trade"]
    # 9:50 closes under 98 too, but that low has no point after it yet: not confirmed.
    assert (got["why"], got["exit"], got["exit_price"]) == ("change of character", f"{DAY}T10:11:00", 97.5)


def test_a_sell_is_the_mirror(world):
    world["points"] = [("07:00", 90.0, "L", "L"), ("08:43", 105.0, "H", "HH"),
                       ("09:30", 80.0, "L", "LL"), ("09:45", 102.0, "H", "LH"), ("10:00", 78.0, "L", "LL")]
    got = run(flat(t0905=89.5, t1010=102.5), {**CLUSTER, "side": "Sell", "price": 105.0})["trade"]
    assert (got["enter"], got["stop"], got["why"], got["points"]) == (f"{DAY}T09:06:00", 111.0, "change of character", 0.0)


def test_day_end_closes_it_and_a_live_day_leaves_it_open(world):
    m = flat(t0905=110.25)
    got = run(m)["trade"]
    assert (got["why"], got["exit"], got["open"]) == ("day end", f"{DAY}T12:00:00", False)
    assert run(m, live=True)["trade"]["open"] is True


def test_no_entry_in_quiet_minutes(world):
    got = run(flat(t0905=110.25), quiet=lambda t: t < T("09:20"))
    assert got["trade"]["enter"] == f"{DAY}T09:20:00"


def test_nothing_after_the_entry_changes_the_entry(world):
    m = flat(t0905=110.25)
    crash = m.copy()
    crash.loc[T("09:40"):, ["open", "high", "low", "close"]] = 1.0
    a, b = run(m)["trade"], run(crash)["trade"]
    assert (a["enter"], a["entry"]) == (b["enter"], b["entry"])


def test_csv_prices_can_be_sent(world):
    """The CSV loads float32: json refuses those, and the app then never finished loading (2026-12-18)."""
    import json
    got = run(flat(t0905=110.25, t1000=80.0).astype("float32"))
    assert json.loads(json.dumps(got))["trade"]["why"] == "stop"


def test_the_nine_parameters_on_real_studies():
    """A day drifting up with a small wave: what each reads, and sir's own limits."""
    idx = pd.date_range("2024-03-04 18:00", T("12:00"), freq="1min", inclusive="left")
    close = pd.Series(5000 + 0.05 * np.arange(len(idx)) + np.sin(np.arange(len(idx)) / 9), index=idx)
    m = pd.DataFrame({"open": close.shift(1).fillna(close), "high": close + 0.5, "low": close - 0.5, "close": close, "volume": 100.0}, index=idx)
    day = ck.Day(m, ck.studies(m, None, None), 0.001, 0.0005)
    up, down = day.checks(900, True), day.checks(900, False)
    assert [c["name"] for c in up] == NAMES == [c["name"] for c in down]
    assert {c["name"] for c in up if c["ok"]} >= {"VWAP band", "POC of the day"}
    assert not any(c["ok"] for c in down if c["name"] in ("VWAP band", "POC of the day", "Volume"))
    assert [c["need"] for c in down if c["name"] == "RSI 2"] == ["below 5"]
