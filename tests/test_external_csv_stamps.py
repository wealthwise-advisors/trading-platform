"""The ES vendor files switched to bar-END stamps at 2024-06-28 00:00 ET (found 2026-12-08):
from there every bar is labelled one minute late (the 09:30 open spike sits at 09:31, the 08:30
news spike at 08:31, sessions run 18:01-17:00). The loader moves them back to bar-start stamps."""
from datetime import datetime

import pandas as pd

from src.data.external_csv_provider import ExternalCSVProvider


def _write(tmp_path, rows):
    pd.DataFrame(rows, columns=["Datetime", "Open", "High", "Low", "Close", "Volume"]).to_csv(
        tmp_path / "ES_FULL_2024.csv", index=False)
    return ExternalCSVProvider(str(tmp_path))


def test_bars_from_the_switch_on_are_moved_back_one_minute(tmp_path):
    p = _write(tmp_path, [
        ("2024-06-27 23:58:00", 1, 1, 1, 1, 10),
        ("2024-06-27 23:59:00", 2, 2, 2, 2, 20),   # start-stamped: 23:59-00:00
        ("2024-06-28 00:00:00", 3, 3, 3, 3, 30),   # end-stamped duplicate of 23:59-00:00
        ("2024-06-28 00:01:00", 4, 4, 4, 4, 40),   # end-stamped: really 00:00-00:01
        ("2024-06-28 09:31:00", 5, 5, 5, 5, 50),   # really the 09:30 open
    ])
    df = p.load("ES", datetime(2024, 6, 27), datetime(2024, 6, 29))
    assert [t.strftime("%d %H:%M") for t in df.index] == ["27 23:58", "27 23:59", "28 00:00", "28 09:30"]
    assert df.loc["2024-06-27 23:59", "open"] == 2      # the start-stamped bar is kept
    assert df.loc["2024-06-28 00:00", "open"] == 4
    assert df.loc["2024-06-28 09:30", "open"] == 5


def test_a_window_ending_on_a_bar_keeps_that_bar_after_the_move(tmp_path):
    p = _write(tmp_path, [("2024-07-01 09:30:00", 1, 1, 1, 1, 1), ("2024-07-01 09:31:00", 2, 2, 2, 2, 2)])
    df = p.load("ES", datetime(2024, 7, 1, 9, 29), datetime(2024, 7, 1, 9, 30))
    assert df["open"].tolist() == [1, 2]


def test_bars_before_the_switch_and_other_symbols_are_untouched(tmp_path):
    rows = [("2024-01-02 09:30:00", 1, 1, 1, 1, 1)]
    p = _write(tmp_path, rows)
    assert p.load("ES", datetime(2024, 1, 2), datetime(2024, 1, 3)).index[0] == pd.Timestamp("2024-01-02 09:30")
    pd.DataFrame([("2025-01-02 09:30:00", 1, 1, 1, 1, 1)], columns=["Datetime", "Open", "High", "Low", "Close", "Volume"]).to_csv(
        tmp_path / "GC_FULL.csv", index=False)
    assert p.load("GC", datetime(2025, 1, 2), datetime(2025, 1, 3)).index[0] == pd.Timestamp("2025-01-02 09:30")


def test_a_large_file_is_read_from_the_dates_asked_for(tmp_path):
    """2026-12-15: every load read the 18-year file from 2008. The same bars, whichever way."""
    idx = pd.date_range("2020-01-01", periods=150_000, freq="1min")
    pd.DataFrame({"Datetime": idx, "Open": range(len(idx)), "High": 1, "Low": 1, "Close": 1, "Volume": 1}).assign(
        High="4000.25", Low="4000.00", Close="4000.00").to_csv(tmp_path / "ES_FULL.csv", index=False)
    p = ExternalCSVProvider(str(tmp_path))
    path = tmp_path / "ES_FULL.csv"
    assert path.stat().st_size > 5_000_000
    for start, end in ((datetime(2020, 3, 20, 9, 30), datetime(2020, 3, 20, 16)),        # the middle
                       (datetime(2020, 1, 1), datetime(2020, 1, 1, 5)),                   # the first line
                       (datetime(2020, 4, 13), datetime(2020, 5, 1))):                    # past the last
        want = idx[(idx >= start) & (idx <= end)]
        got = p.load("ES", start, end)
        assert list(got.index) == list(want)
        assert got["open"].iloc[0] == idx.get_loc(want[0])
    assert p._offset_near(path, datetime(2020, 3, 20)) > 3_000_000


def test_a_file_out_of_order_is_still_read_whole(tmp_path):
    idx = pd.date_range("2020-01-01", periods=150_000, freq="1min")
    df = pd.DataFrame({"Datetime": idx, "Open": "4000.25", "High": "4000.25", "Low": "4000.00", "Close": "4000.00", "Volume": 1})
    pd.concat([df[75_000:], df[:75_000]]).to_csv(tmp_path / "ES_FULL.csv", index=False)
    p = ExternalCSVProvider(str(tmp_path))
    assert p._offset_near(tmp_path / "ES_FULL.csv", datetime(2020, 1, 3)) == 0
