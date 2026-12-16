"""Volume Delta and Cumulative Volume Delta, as sir defined them (email, 2026-11-26).

    Delta   = Ask Vol - Bid Vol           (one candle)
    Delta % = Delta / Total Volume x 100  (his > 60% filter)
    CVD     = CVD[t-1] + Delta[t], restarting each session:
              6 PM - midnight, midnight - 8 AM, 8 AM onward (Eastern)

Schwab sells one-minute bars, not trades, so Ask Vol / Bid Vol are estimated
with sir's own buyers/sellers split (calc_volume_split): where the candle
closed inside its range.
"""

import pandas as pd
import pytest

from api import serializers
from src.analysis.indicators import calc_cvd, calc_volume_delta, calc_volume_split, with_minute_delta
from src.data.resample import resample_ohlcv


def _bars(rows, start="2026-11-24 09:30", freq="1min"):
    idx = pd.date_range(start, periods=len(rows), freq=freq)
    return pd.DataFrame(rows, columns=["high", "low", "close", "volume"], index=idx)


def test_delta_is_buyers_minus_sellers_and_percent_of_volume():
    # Sir's example: 820 at the ask, 180 at the bid, 1,000 in all -> +640, +64.0 %.
    df = _bars([(10.0, 0.0, 8.2, 1000.0)])
    delta, pct = calc_volume_delta(df["high"], df["low"], df["close"], df["volume"])
    assert delta.iloc[0] == 640 and pct.iloc[0] == pytest.approx(64.0)
    _, buyers, sellers = calc_volume_split(df["high"], df["low"], df["close"], df["volume"])
    assert delta.iloc[0] == buyers.iloc[0] - sellers.iloc[0]


def test_no_volume_and_no_range_give_zero_not_errors():
    df = _bars([(10.0, 10.0, 10.0, 500.0), (11.0, 9.0, 10.0, 0.0)])
    delta, pct = calc_volume_delta(df["high"], df["low"], df["close"], df["volume"])
    assert list(delta) == [0, 0] and list(pct) == [0, 0]


def test_cvd_is_the_running_total_of_sirs_example():
    # Pullback -600, support hold -400, breakout +850 -> CVD -600, -1,000, -150.
    d = pd.Series([-600.0, -400.0, 850.0], index=pd.date_range("2026-11-24 09:30", periods=3, freq="1min"))
    assert list(calc_cvd(d)) == [-600, -1000, -150]


@pytest.mark.parametrize("before,at", [("17:59", "18:00"), ("23:59", "00:00"), ("07:59", "08:00")])
def test_cvd_restarts_at_each_of_the_three_sessions(before, at):
    day = "2026-11-24" if at != "00:00" else "2026-11-23"
    t0 = pd.Timestamp(f"{day} {before}")
    idx = pd.DatetimeIndex([t0 - pd.Timedelta(minutes=1), t0, t0 + pd.Timedelta(minutes=1)])
    cvd = calc_cvd(pd.Series([100.0, 50.0, 30.0], index=idx))
    assert list(cvd) == [100, 150, 30]            # the third bar opens a new session


def test_the_hour_after_four_stays_in_the_day_session():
    # 4-5 PM ET still trades; nothing restarts until the 6 PM open.
    idx = pd.date_range("2026-11-24 15:00", periods=3, freq="1h")      # the 17:00 candle ends at 17:59
    assert list(calc_cvd(pd.Series([1.0, 2.0, 3.0], index=idx))) == [1, 3, 6]


def test_chart_series_carry_delta_percent_and_cvd():
    df = _bars([(10.0, 0.0, 8.2, 1000.0), (10.0, 0.0, 1.0, 500.0), (10.0, 0.0, 5.0, 200.0)])
    df["open"] = df["close"]
    ind = serializers.price_data_to_response(df)["indicators"]
    assert ind["delta"] == [640, -400, 0]
    assert ind["delta_pct"] == [64.0, -80.0, 0.0]
    assert ind["cvd"] == [640, 240, 240]


# ---- Built on 1-minute candles, added up into larger ones (sir's meeting, 2026-12-01) ----



def _minutes(n=10, start="2026-11-24 09:30"):
    rows = [(100 + i % 3, 98 + i % 2, 99 + (i * 7 % 5) * 0.4, 100.0 + 10 * i) for i in range(n)]
    df = _bars(rows, start=start)
    df["open"] = df["close"].shift(1).fillna(df["close"])
    return df[["open", "high", "low", "close", "volume"]]


def test_five_minute_delta_is_the_sum_of_its_five_one_minute_deltas():
    m = with_minute_delta(_minutes(10))
    five = resample_ohlcv(m, "5m")
    assert list(five["delta"]) == [m["delta"].iloc[:5].sum(), m["delta"].iloc[5:].sum()]
    # Not the 5m candle's own estimate, which is what disagreed before.
    own, _ = calc_volume_delta(five["high"], five["low"], five["close"], five["volume"])
    assert list(own) != list(five["delta"])


def test_daily_delta_is_the_sum_of_the_days_minutes():
    m = with_minute_delta(_minutes(30, start="2026-11-24 10:00"))
    day = resample_ohlcv(m, "1d")
    assert len(day) == 1 and day["delta"].iloc[0] == m["delta"].sum()


def test_chart_uses_the_minute_built_delta_and_falls_back_per_candle():
    m = with_minute_delta(_minutes(10))
    five = resample_ohlcv(m, "5m")
    five.loc[five.index[1], "delta"] = float("nan")      # a candle the minutes did not reach
    ind = serializers.price_data_to_response(five)["indicators"]
    own, _ = calc_volume_delta(five["high"], five["low"], five["close"], five["volume"])
    assert ind["delta"] == [five["delta"].iloc[0], own.iloc[1]]
    assert ind["cvd"][1] == ind["delta"][0] + ind["delta"][1]
    assert ind["delta_pct"][0] == pytest.approx(ind["delta"][0] / five["volume"].iloc[0] * 100)


def test_frames_without_delta_resample_as_before():
    out = resample_ohlcv(_minutes(10), "5m")
    assert "delta" not in out.columns


class _MinuteSource:
    """A provider whose candles are built from its own minutes, like the CSV and Schwab ones."""
    real_minutes = True

    def __init__(self, minutes):
        self.minutes = minutes

    def load(self, symbol, start, end, timeframe):
        from src.data.resample import bar_anchor, day_session_anchor, is_daily_or_longer
        if timeframe == "1m":
            return self.minutes.copy()
        anchor = day_session_anchor(symbol) if is_daily_or_longer(timeframe) else bar_anchor(symbol)
        return resample_ohlcv(self.minutes, timeframe, anchor)


@pytest.mark.parametrize("session", [None, (pd.Timestamp("09:30").time(), pd.Timestamp("16:00").time())])
def test_engine_price_data_carries_the_minute_built_delta(session):
    from datetime import datetime
    from src.backtesting.engine import BacktestEngine
    from src.strategies.ma_crossover import MACrossoverStrategy as MACrossover
    m = _minutes(60, start="2026-11-24 10:00")
    eng = BacktestEngine(_MinuteSource(m), MACrossover(), "ES", timeframe="5m",
                         session_start=session[0] if session else None,
                         session_end=session[1] if session else None)
    pd_ = eng.run(datetime(2026, 11, 24), datetime(2026, 11, 25)).price_data
    expect = with_minute_delta(m)["delta"]
    assert pd_["delta"].sum() == expect.sum()
    assert pd_["delta"].iloc[0] == expect.iloc[:5].sum()


def test_market_grid_panes_add_up_the_one_minute_delta():
    from src.backtesting.multi_replay import MultiReplaySession
    from src.strategies.rsi_divergence import RSIDivergenceStrategy
    m = _minutes(60, start="2026-11-24 10:00")
    sess = MultiReplaySession(df=m, timeframes=["1m", "5m"], strategy_factory=lambda: RSIDivergenceStrategy(),
                              symbol="ES", source_timeframe="1m")
    want = with_minute_delta(m)["delta"]
    five = sess.panes["5m"]
    assert five.engine.vwap_at(0)["delta"] == want.iloc[:5].sum()
    assert sess.panes["1m"].engine.vwap_at(3)["delta"] == want.iloc[3]
    frames = sess.tick()
    assert serializers.frame_to_dict(frames["1m"])["bar"]["delta"] == want.iloc[0]


def test_daily_candles_stamped_one_am_get_their_days_minutes():
    """Schwab stamps a daily candle 01:00; it still gets that trading day's minutes."""
    from datetime import datetime
    from src.backtesting.engine import BacktestEngine
    from src.strategies.ma_crossover import MACrossoverStrategy as MACrossover

    class Schwabish(_MinuteSource):
        def load(self, symbol, start, end, timeframe):
            out = super().load(symbol, start, end, timeframe)
            if timeframe == "1d":
                out = out.drop(columns="delta", errors="ignore")
                out.index = out.index + pd.Timedelta(hours=1)
            return out

    m = _minutes(60, start="2026-11-24 10:00")
    pd_ = BacktestEngine(Schwabish(m), MACrossover(), "ES", timeframe="1d").run(
        datetime(2026, 11, 24), datetime(2026, 11, 25)).price_data
    assert pd_["delta"].iloc[0] == with_minute_delta(m)["delta"].sum()


@pytest.mark.parametrize("opening, minutes", [("17:40", 25), ("17:30", 45), ("17:00", 120), ("17:00", 240)])
def test_a_candle_holding_the_six_pm_open_starts_the_new_cvd(opening, minutes):
    """2026-12-15: a 25m candle labelled 17:40 holds only trades from 18:00, yet its Delta was added
    to the day session's CVD and the evening count began one candle late."""
    start = pd.Timestamp(f"2022-01-05 {opening}")
    idx = pd.DatetimeIndex([start - pd.Timedelta(minutes=2 * minutes), start - pd.Timedelta(minutes=minutes),
                            start, start + pd.Timedelta(minutes=minutes)])
    assert calc_cvd(pd.Series([5.0, 7.0, 3.0, 4.0], index=idx)).tolist()[2:] == [3.0, 7.0]

def test_a_globex_chart_that_starts_late_restarts_cvd_at_midnight():
    # 15-year check 2026-12-16 (4h, 25 Aug 2014): the data starts at 10 PM, so the first candle is the 21:00 one; it was
    # taken for a 24-hour chart's first candle and the midnight restart was missed.
    d = pd.Series([1543.0, -1079.0, 2567.0], index=pd.to_datetime(["2014-08-24 21:00", "2014-08-25 01:00", "2014-08-25 05:00"]))
    assert list(calc_cvd(d, whole_day=False)) == [1543.0, -1079.0, 1488.0]
    assert list(calc_cvd(d)) == [1543.0, 464.0, 3031.0]
