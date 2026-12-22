"""Sir's CVD divergence cluster (PDF and answers, 2026-12-17). The swing points are given here --
the count itself has its own tests -- so each case changes one thing about the cluster."""
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import src.analysis.cvd_cluster as cc

DAY = "2024-03-05"
T = lambda hhmm, day=DAY: pd.Timestamp(f"{day} {hhmm}")  # noqa: E731
#: Two points per timeframe, newest inside the bigger candle: the 5 March 2024 shape.
TIMES = {60: ("05:00", "08:00"), 30: ("05:30", "08:30"), 15: ("07:00", "08:30"), 5: ("08:00", "08:40"), 1: ("08:20", "08:43")}


def minutes(start="2024-03-04 18:00", end=f"{DAY} 12:00", sign=1.0):
    """Delta adds up evenly: CVD rises all day (falls with sign -1)."""
    idx = pd.date_range(start, end, freq="1min", inclusive="left")
    return pd.DataFrame({"open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0, "delta": sign * 10.0}, index=idx)


@pytest.fixture
def points(monkeypatch):
    """points[timeframe] = [(time, price, type), ...]; a point stands once its candle has closed."""
    table = {n: [(T(a), 100.0, "L"), (T(b), 95.0, "L")] for n, (a, b) in TIMES.items()}

    def fake(high, low, close, dev_10, dev_3, open_):
        n = int((high.index[1] - high.index[0]).total_seconds() // 60)
        rows = [p for p in table.get(n, []) if p[0] <= high.index[-1]]
        zz = pd.DataFrame(rows, columns=["t", "price", "type"]).set_index("t")
        return zz, zz
    monkeypatch.setattr(cc, "calc_swing_count", fake)
    return table


def highs(table):
    for n, (a, b) in TIMES.items():
        table[n] = [(T(a), 100.0, "H"), (T(b), 105.0, "H")]


def test_buy_on_all_five(points):
    got = cc.find_clusters(minutes())
    ends = got[0].pop("divergences")
    assert got == [{
        "side": "Buy", "t": f"{DAY}T08:43:00", "price": 95.0, "score": 12.0, "tfs": ["1h", "30m", "15m", "5m", "1m"],
        "closed": f"{DAY}T09:00:00", "enter": f"{DAY}T09:01:00"}]
    # Both ends of each line: the minute of the low, and CVD at its candle's close (10 a minute from 6 PM).
    assert [d["tf"] for d in ends] == ["1h", "30m", "15m", "5m", "1m"]
    assert ends[0]["from"] == {"t": f"{DAY}T05:00:00", "price": 100.0, "cvd_t": f"{DAY}T05:59:00", "cvd": 7200.0}
    assert ends[0]["to"] == {"t": f"{DAY}T08:00:00", "price": 95.0, "cvd_t": f"{DAY}T08:59:00", "cvd": 9000.0}
    assert ends[-1]["to"] == {"t": f"{DAY}T08:43:00", "price": 95.0, "cvd_t": f"{DAY}T08:43:00", "cvd": 8840.0}


def test_sell_is_the_mirror(points):
    highs(points)
    got = cc.find_clusters(minutes(sign=-1))
    assert [(c["side"], c["score"], c["price"]) for c in got] == [("Sell", 12.0, 105.0)]
    assert cc.find_clusters(minutes()) == []                 # CVD rose with price: no divergence


@pytest.mark.parametrize("gone, score", [(30, 9.0), (60, 8.0)])
def test_one_anchor_is_enough(points, gone, score):
    points[gone] = []
    assert [c["score"] for c in cc.find_clusters(minutes())] == [score]


@pytest.mark.parametrize("gone", [(15,), (5,), (1,), (60, 30)])
def test_every_other_timeframe_is_compulsory(points, gone):
    for n in gone:
        points[n] = []
    assert cc.find_clusters(minutes()) == []


@pytest.mark.parametrize("price", [95.0, 96.0])
def test_equal_or_higher_low_is_not_used(points, price):
    points[5] = [(T("08:00"), 95.0, "L"), (T("08:40"), price, "L")]
    assert cc.find_clusters(minutes()) == []


@pytest.mark.parametrize("tf, t2", [(1, "08:46"), (5, "08:45"), (15, "09:00")])
def test_a_point_outside_the_bigger_candle_does_not_join(points, tf, t2):
    points[tf] = [points[tf][0], (T(t2), 95.0, "L")]
    assert cc.find_clusters(minutes()) == []


def test_nothing_before_the_last_candle_closes(points):
    m = minutes()
    assert cc.find_clusters(m[m.index < T("08:59")]) == []
    assert len(cc.find_clusters(m[m.index < T("09:00")])) == 1


def test_a_candle_closes_by_the_clock_through_a_pause_in_trading(points):
    """No minutes from 08:45 to 09:14 (in 2008 the market paused 16:15-16:30 every day): the 1h candle still closes
    at 09:00, so the cluster stands then. It waited for the next minute candle, 09:16 (4 Sep 2008: 16:31, not 16:30)."""
    m = minutes()
    got = cc.find_clusters(m[(m.index < T("08:45")) | (m.index >= T("09:15"))])
    assert [(c["closed"], c["enter"]) for c in got] == [(f"{DAY}T09:00:00", f"{DAY}T09:01:00")]
    assert cc.find_clusters(m[m.index < T("08:45")]) == []          # but never ahead of the newest minute


def test_a_cluster_stays_when_its_point_moves_later(points):
    """What was seen live stays: the 1h low moves at 10:00, the 9:00 cluster is still listed."""
    before = cc.calc_swing_count

    def moved(high, low, close, dev_10, dev_3, open_):
        zz, small = before(high, low, close, dev_10, dev_3, open_)
        return (zz.iloc[:1], small) if high.index[-1] >= T("10:00") else (zz, small)
    cc.calc_swing_count = moved      # put back by the fixture's monkeypatch
    assert len(cc.find_clusters(minutes())) == 1


def test_cvd_runs_over_midnight_and_8_am_but_not_over_6_pm(points):
    points[30] = []
    points[60] = [(T("23:00", "2024-03-04"), 100.0, "L"), (T("08:00"), 95.0, "L")]
    assert len(cc.find_clusters(minutes())) == 1
    points[60] = [(T("16:00", "2024-03-04"), 100.0, "L"), (T("08:00"), 95.0, "L")]
    assert cc.find_clusters(minutes(start="2024-03-04 09:30")) == []


def test_an_old_one_minute_point_does_not_complete_a_cluster(points):
    """More than two hours after the 1-minute low the cluster is no longer live."""
    points[30] = []
    real = dict(points)

    def late(high, low, close, dev_10, dev_3, open_):
        n = int((high.index[1] - high.index[0]).total_seconds() // 60)
        rows = [] if n == 60 and high.index[-1] < T("10:00") else [p for p in real.get(n, []) if p[0] <= high.index[-1]]
        zz = pd.DataFrame(rows, columns=["t", "price", "type"]).set_index("t")
        return zz, zz
    cc.calc_swing_count = late
    assert cc.find_clusters(minutes()) == []


def test_the_cache_gives_the_same_answer(points):
    cache: dict = {}
    m = minutes()
    for end in ("08:50", "09:00", "09:30"):                  # a live chart asking again and again
        last = cc.find_clusters(m[m.index < T(end)], cache=cache)
    assert last == cc.find_clusters(m[m.index < T("09:30")])


def test_no_data_and_no_delta():
    assert cc.find_clusters(minutes().iloc[:0]) == []
    assert cc.find_clusters(minutes().drop(columns="delta")) == []


def test_the_route_answers_for_a_run(monkeypatch):
    from api.main import app
    client = TestClient(app)
    body = {"data_source": "synthetic", "symbol": "ES", "strategy_id": "rsi_divergence", "timeframe": "1m",
            "start_date": "2026-11-09", "end_date": "2026-11-12"}
    bid = client.post("/api/backtests", json=body).json()["backtest_id"]
    r = client.get(f"/api/backtests/{bid}/cvd-clusters")
    assert r.status_code == 200 and isinstance(r.json()["clusters"], list) and r.json()["from_day"] is None
    # A long run: its newest days only, and the answer says from which.
    five = client.post("/api/backtests", json={**body, "timeframe": "5m"}).json()["backtest_id"]
    assert client.get(f"/api/backtests/{five}/cvd-clusters").status_code == 422   # demo data: no real minutes
    monkeypatch.setattr("api.routers.backtests.CLUSTER_DAYS", 1)
    monkeypatch.setattr("api.routers.backtests._as_timeframe", lambda *_: minutes(start="2024-03-04 12:00", end="2024-03-04 20:00"))
    assert client.get(f"/api/backtests/{bid}/cvd-clusters").json()["from_day"] == DAY
