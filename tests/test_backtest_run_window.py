"""The Chart page's load window: an overnight session starts at its open the evening before."""
from datetime import date, datetime, time

from api.routers.backtests import run_window


def test_globex_starts_at_the_previous_evening_open():
    # 18:00-17:00 ET: the session holding 2 Aug opened 1 Aug 18:00. Loading from 2 Aug 00:00
    # cut it at midnight, and the swing count began mid-session (19 in the report, 11 in the app).
    assert run_window(date(2024, 8, 2), date(2024, 8, 2), time(18), time(17)) == (
        datetime(2024, 8, 1, 18, 0), datetime(2024, 8, 2, 23, 59))


def test_day_session_and_24_hours_keep_calendar_days():
    for s0, s1 in [(time(9, 30), time(16)), (None, None)]:
        assert run_window(date(2024, 8, 2), date(2024, 8, 5), s0, s1) == (
            datetime(2024, 8, 2, 0, 0), datetime(2024, 8, 5, 23, 59))
