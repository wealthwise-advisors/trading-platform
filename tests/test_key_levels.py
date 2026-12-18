"""Previous day, week open and night levels (sir's cluster PDF), and the minute each was reached."""
import pandas as pd

from src.analysis.key_levels import key_levels


def day(d: str, night=(100, 110, 90), cash=(100, 105, 95)):
    """One trading day: (open, high, low) of its night and of its cash session, each touched once."""
    end = pd.Timestamp(d)
    idx = pd.date_range(end - pd.Timedelta(hours=6), end + pd.Timedelta(hours=17), freq="1min", inclusive="left")
    df = pd.DataFrame(index=idx, columns=["open", "high", "low", "close"], dtype=float)
    for (o, h, lo), part in ((night, idx < end + pd.Timedelta(hours=9, minutes=30)), (cash, idx >= end + pd.Timedelta(hours=9, minutes=30))):
        df.loc[part, :] = o
        at = df.index[part]
        df.loc[at[10], "high"], df.loc[at[20], "low"] = h, lo
    return df


def named(levels):
    return {x["name"]: (x["price"], x["taken"]) for x in levels}


def test_a_monday_after_a_friday():
    m = pd.concat([day("2024-03-01", cash=(100, 120, 80)), day("2024-03-04", night=(101, 110, 90), cash=(101, 115, 95))])
    got = named(key_levels(m, pd.Timestamp("2024-03-04")))
    assert got["Previous day high"] == (120.0, None)                       # never reached
    assert got["Previous day low"] == (80.0, None)
    assert got["Week open"][0] == 101.0                                    # Sunday 6 PM's first price
    assert got["Overnight high"] == (110.0, "2024-03-04T09:40:00")             # the cash session's 115 passes it
    assert got["Overnight low"] == (90.0, None)


def test_the_night_is_only_looked_at_after_it_ended():
    got = {x["name"]: x for x in key_levels(pd.concat([day("2024-03-01"), day("2024-03-04")]), pd.Timestamp("2024-03-04"))}
    assert got["Overnight high"]["from"] == "2024-03-04T09:30:00"
    assert got["Previous day high"]["from"] == "2024-03-03T18:00:00"


def test_missing_history_leaves_its_levels_out():
    assert set(named(key_levels(day("2024-03-06"), pd.Timestamp("2024-03-06")))) == {"Overnight high", "Overnight low"}
    assert key_levels(day("2024-03-06").iloc[:0], pd.Timestamp("2024-03-06")) == []
