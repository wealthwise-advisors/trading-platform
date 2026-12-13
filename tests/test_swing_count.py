"""Sir's swing-count rules (email 2026-11-12), case by case from his diagrams."""
import numpy as np
import pandas as pd
import pytest

from src.analysis.swing_count import _Pt, calc_swing_count, count_swings, current_swing_stretch, fine_letter, roman, swing_name

STEP = 4  # bars between turning points


def path(points):
    """Candidates at every STEP bars and closes walking straight between them."""
    cands = [_Pt(i * STEP, k, float(p)) for i, (p, k) in enumerate(points)]
    prices = [p for p, _ in points]
    close = np.interp(np.arange((len(points) - 1) * STEP + 1), [c.pos for c in cands], prices)
    return cands, close


def labels(points, **kw):
    cands, close = path(points)
    return [d["label"] for d in count_swings(cands, close, **kw)]


class TestBullishSequence:
    def test_diagram_valid_continuation(self):
        # 0 low, then higher highs closed above the last, higher lows above the last.
        pts = [(100, "L"), (110, "H"), (105, "L"), (115, "H"), (108, "L"), (120, "H"), (112, "L")]
        assert labels(pts) == ["0", "1", "2", "3", "4", "5", "6"]

    def test_odd_points_are_highs_even_points_lows(self):
        pts = [(100, "L"), (110, "H"), (105, "L"), (115, "H"), (108, "L")]
        cands, close = path(pts)
        out = count_swings(cands, close)
        for d in out[1:]:
            assert (int(d["label"]) % 2 == 1) == (d["kind"] == "H")

    def test_a_lower_high_is_not_point_3(self):
        # After 1 (110) and 2 (105), a high of 108 does not take out 1.
        pts = [(100, "L"), (110, "H"), (105, "L"), (108, "H"), (106, "L"), (115, "H")]
        assert labels(pts) == ["0", "1", "2", "3"]
        cands, close = path(pts)
        out = count_swings(cands, close)
        assert out[-1]["price"] == 115

    def test_point_3_needs_a_close_above_point_1(self):
        # The high wicks to 111 above 1 (110), but no candle closes above 110.
        pts = [(100, "L"), (110, "H"), (105, "L"), (111, "H"), (104.5, "L")]
        cands, close = path(pts)
        close = np.minimum(close, 109.5)
        close[STEP] = 110  # point 1's own close
        out = count_swings(cands, close)
        # No 3 yet, so the pullback is still forming: 2 moves down to 104.5,
        # which is still above 0, so the count stays up.
        assert [d["label"] for d in out] == ["0", "1", "2"]
        assert out[-1]["price"] == 104.5

    def test_even_a_small_first_push_is_point_1_and_a_break_of_0_flips(self):
        # Sir's trap rule: 0 -> 1 then a low under 0 makes the move a finished trap.
        pts = [(100, "L"), (101, "H"), (95, "L"), (99, "H"), (90, "L")]
        assert labels(pts) == ["0", "1", "1", "2", "3"]


class TestFlipToLetters:
    def test_diagram_break_of_0_flips_to_a_b_c(self):
        # 0=100, 1=110, the pullback takes out 0 -> A, bounce under old 1 -> B, C below A.
        pts = [(100, "L"), (110, "H"), (95, "L"), (105, "H"), (90, "L")]
        assert labels(pts) == ["0", "1", "1", "2", "3"]

    def test_breaking_point_2_flips_like_breaking_0(self):
        pts = [(100, "L"), (110, "H"), (105, "L"), (115, "H"), (103, "L"), (110, "H"), (98, "L")]
        assert labels(pts) == ["0", "1", "2", "3", "1", "2", "3"]

    def test_bounce_above_old_top_flips_back_to_numbers(self):
        pts = [(100, "L"), (110, "H"), (95, "L"), (112, "H"), (104, "L")]
        assert labels(pts) == ["0", "1", "1", "1", "2"]

    def test_each_direction_is_its_own_run(self):
        pts = [(100, "L"), (110, "H"), (95, "L"), (105, "H"), (90, "L")]
        out = count_swings(*path(pts))
        assert [d["seq"] for d in out] == [1, 1, 2, 2, 2]


class TestSmallCount:
    def test_roman(self):
        assert [roman(n) for n in (1, 2, 3, 4, 5, 9, 14)] == ["i", "ii", "iii", "iv", "v", "ix", "xiv"]

    def test_small_scale_is_roman_in_both_directions(self):
        up = [(100, "L"), (110, "H"), (105, "L"), (115, "H")]
        assert labels(up, scale="small") == ["0", "i", "ii", "iii"]
        flip = [(100, "L"), (110, "H"), (95, "L"), (105, "H"), (90, "L")]
        assert labels(flip, scale="small") == ["0", "i", "i", "ii", "iii"]


def _es_like(seed=3, n=1500):
    rng = np.random.default_rng(seed)
    c = 6000 + np.cumsum(rng.normal(0, 1.2, n))
    o = np.r_[c[0], c[:-1]]
    h = np.maximum(o, c) + rng.uniform(0, 1.5, n)
    lo = np.minimum(o, c) - rng.uniform(0, 1.5, n)
    idx = pd.date_range("2026-11-09 09:30", periods=n, freq="1min")
    return pd.DataFrame({"open": o, "high": h, "low": lo, "close": c}, index=idx)


class TestOnBars:
    @pytest.mark.parametrize("seed", [3, 11, 29])
    def test_every_point_sits_on_its_candle(self, seed):
        df = _es_like(seed)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"])
        assert len(zz10) > 3
        for zz in (zz10, zz3):
            for t, r in zz.iterrows():
                col = "high" if r["type"] == "H" else "low"
                assert df.loc[t, col] == r["price"]

    @pytest.mark.parametrize("seed", [3, 11, 29])
    def test_big_points_alternate_high_and_low(self, seed):
        df = _es_like(seed)
        zz10, _ = calc_swing_count(df["high"], df["low"], df["close"])
        kinds = zz10["type"].tolist()
        assert all(a != b for a, b in zip(kinds, kinds[1:]))

    @pytest.mark.parametrize("seed", [3, 11, 29])
    def test_small_points_fall_inside_their_big_swing(self, seed):
        df = _es_like(seed)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"])
        assert not zz3.empty
        assert set(zz3.index).isdisjoint(set(zz10.index))
        # points before the first big point belong to the chart's opening leg (2026-12-13): never on
        # the first candle, which is only that leg's start
        assert zz3.index.min() > df.index[0]


class TestOpeningStretch:
    def test_a_low_in_the_first_candles_becomes_point_0(self):
        # A sharp low on candle 3, then a long climb with a turn only later on.
        n = 120
        c = np.r_[np.linspace(105, 95, 4), np.linspace(95, 140, 80), np.linspace(140, 125, 20), np.linspace(125, 150, 16)]
        idx = pd.date_range("2026-11-11 09:30", periods=n, freq="5min")
        df = pd.DataFrame({"high": c + 0.5, "low": c - 0.5, "close": c}, index=idx)
        zz10, _ = calc_swing_count(df["high"], df["low"], df["close"])
        # The opening fall 105 -> 95 is a 10 Leg move: a falling swing from the first high
        # (2026-12-13); the climb then starts the next swing at that low.
        low = zz10[zz10["price"] == df["low"].min()].iloc[0]
        assert low["type"] == "L" and zz10.iloc[0]["type"] == "H" and zz10.iloc[0]["label"] == "0"
        assert zz10[zz10["swing"] > low["swing"]].iloc[0]["type"] == "H"   # the climb's first high follows it


def test_an_equal_low_is_a_break_point_2_must_stay_strictly_above():
    pts = [(100, "L"), (110, "H"), (100, "L"), (105, "H"), (95, "L")]
    assert labels(pts) == ["0", "1", "1", "2", "3"]


def test_a_flip_counts_the_new_swing_from_its_0():
    # Real /ES 1m 2022-01-06: the down swing's 1 at 10:12, then a rally of higher highs and
    # higher lows that closed above 0 only at 12:45. The new up swing counts from its 0
    # (the 10:12 low): 1, 2, 3, 4, 5 -- not one "1" at the breaking high (2026-12-09).
    pts = [(100, "H"), (90, "L"), (95, "H"), (92, "L"), (98, "H"), (94, "L"), (103, "H"), (99, "L")]
    assert labels(pts) == ["0", "1", "1", "2", "3", "4", "5", "6"]


def test_swings_are_named_by_capital_letters():
    assert [swing_name(n) for n in (1, 2, 3, 26, 27)] == ["A", "B", "C", "Z", "AA"]


class TestBigAndSmallTogether:
    """Reported 2026-11-12 with a screenshot: "3" and "i" side by side as two
    highs, small points beside the real turn. The chart draws big and small
    points as one line, so they are checked as one line."""

    @pytest.mark.parametrize("seed", [3, 11, 29, 41])
    def test_highs_and_lows_alternate_through_both_counts(self, seed):
        df = _es_like(seed)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"])
        pts = sorted([(t, r["type"]) for t, r in zz10.iterrows()] + [(t, r["type"]) for t, r in zz3.iterrows()])
        assert all(a[1] != b[1] for a, b in zip(pts, pts[1:]))

    @pytest.mark.parametrize("seed", [3, 11, 29, 41])
    def test_every_point_is_the_real_turn_between_its_neighbours(self, seed):
        df = _es_like(seed)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"])
        pts = sorted([(t, r["type"], r["price"]) for t, r in zz10.iterrows()]
                     + [(t, r["type"], r["price"]) for t, r in zz3.iterrows()])
        for p, c, n in zip(pts, pts[1:], pts[2:]):
            seg = df[(df.index > p[0]) & (df.index < n[0])]
            if seg.empty:
                continue
            # A later wick past the point with no CLOSE beyond it does not move it (close rule).
            after = seg[seg.index > c[0]]
            if c[1] == "H":
                before = seg[seg.index < c[0]]
                assert before["high"].max() <= c[2] if len(before) else True
                assert not len(after) or after["high"].max() <= c[2] or after["close"].max() <= c[2]
            else:
                before = seg[seg.index < c[0]]
                assert before["low"].min() >= c[2] if len(before) else True
                assert not len(after) or after["low"].min() >= c[2] or after["close"].min() >= c[2]

    def test_small_points_count_i_ii_iii_in_order_inside_each_big_move(self):
        df = _es_like(3)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"])
        bounds = list(zz10.index) + [df.index[-1] + pd.Timedelta(minutes=1)]
        for a, b in zip(bounds, bounds[1:]):
            inside = zz3[(zz3.index > a) & (zz3.index < b)]
            assert inside["label"].tolist() == [roman(n) for n in range(1, len(inside) + 1)]


# Real /ES 5m, 10 Nov 2026 09:30-13:30 ET -- the session sir checked.
NOV10 = [
    ("09:30", 7523.0, 7536.0, 7514.5, 7534.5), ("09:35", 7534.75, 7537.25, 7523.25, 7534.5), ("09:40", 7535.0, 7540.75, 7521.0, 7537.0),
    ("09:45", 7537.0, 7537.0, 7522.0, 7529.0), ("09:50", 7529.0, 7532.75, 7520.25, 7527.25), ("09:55", 7527.25, 7551.75, 7525.75, 7551.5),
    ("10:00", 7551.25, 7565.5, 7550.25, 7561.25), ("10:05", 7561.0, 7566.25, 7556.25, 7562.25), ("10:10", 7562.0, 7564.25, 7553.75, 7556.5),
    ("10:15", 7556.25, 7556.75, 7545.75, 7549.5), ("10:20", 7549.5, 7552.75, 7537.0, 7538.5), ("10:25", 7538.75, 7548.5, 7534.5, 7539.75),
    ("10:30", 7540.0, 7549.75, 7538.0, 7546.5), ("10:35", 7546.75, 7547.0, 7533.5, 7535.0), ("10:40", 7535.0, 7535.75, 7522.5, 7522.75),
    ("10:45", 7522.75, 7526.75, 7516.0, 7517.5), ("10:50", 7517.25, 7518.0, 7503.75, 7513.75), ("10:55", 7513.75, 7521.25, 7505.5, 7513.0),
    ("11:00", 7512.75, 7527.0, 7512.0, 7524.5), ("11:05", 7524.5, 7530.0, 7516.5, 7526.5), ("11:10", 7526.5, 7526.75, 7518.75, 7520.0),
    ("11:15", 7520.0, 7529.25, 7515.0, 7520.5), ("11:20", 7520.25, 7523.75, 7512.75, 7523.5), ("11:25", 7523.5, 7525.5, 7512.5, 7522.5),
    ("11:30", 7522.25, 7529.5, 7517.5, 7522.75), ("11:35", 7522.75, 7523.75, 7512.25, 7513.75), ("11:40", 7513.75, 7519.75, 7510.25, 7518.5),
    ("11:45", 7518.25, 7519.0, 7505.0, 7509.5), ("11:50", 7509.25, 7516.75, 7507.5, 7510.75), ("11:55", 7510.5, 7510.5, 7503.0, 7505.75),
    ("12:00", 7505.75, 7514.0, 7503.25, 7511.0), ("12:05", 7511.0, 7515.75, 7507.0, 7515.25), ("12:10", 7515.5, 7522.0, 7515.0, 7518.0),
    ("12:15", 7518.0, 7522.25, 7513.5, 7520.75), ("12:20", 7520.75, 7522.0, 7509.25, 7509.25), ("12:25", 7509.5, 7514.75, 7507.5, 7513.0),
    ("12:30", 7513.0, 7518.5, 7511.75, 7513.0), ("12:35", 7513.0, 7513.25, 7496.25, 7497.5), ("12:40", 7497.75, 7506.0, 7493.0, 7501.75),
    ("12:45", 7501.5, 7504.0, 7495.0, 7502.75), ("12:50", 7503.0, 7509.5, 7499.5, 7507.0), ("12:55", 7506.75, 7513.75, 7505.75, 7510.75),
    ("13:00", 7510.5, 7510.75, 7501.75, 7506.5), ("13:05", 7506.5, 7512.0, 7503.0, 7506.75), ("13:10", 7506.75, 7509.75, 7503.0, 7504.75),
    ("13:15", 7504.75, 7509.75, 7501.75, 7502.75), ("13:20", 7502.75, 7505.75, 7500.5, 7504.0), ("13:25", 7504.0, 7509.5, 7501.5, 7509.25),
    ("13:30", 7509.25, 7519.5, 7508.5, 7515.5),
]

NOV10_PM = [
    ("13:35", 7515.25, 7521.25, 7512.5, 7513.0), ("13:40", 7513.0, 7519.0, 7512.5, 7517.75), ("13:45", 7517.75, 7519.0, 7513.5, 7516.75),
    ("13:50", 7516.75, 7524.0, 7514.5, 7523.25), ("13:55", 7523.25, 7527.0, 7521.5, 7523.0), ("14:00", 7522.75, 7526.0, 7520.75, 7525.75),
    ("14:05", 7525.5, 7534.0, 7522.0, 7533.5), ("14:10", 7533.5, 7535.25, 7523.0, 7524.25), ("14:15", 7524.25, 7528.0, 7521.0, 7527.5),
    ("14:20", 7527.5, 7529.75, 7526.25, 7528.25), ("14:25", 7528.25, 7531.5, 7527.5, 7530.0), ("14:30", 7530.25, 7534.5, 7528.0, 7534.0),
    ("14:35", 7534.0, 7535.0, 7526.25, 7526.5), ("14:40", 7526.5, 7532.25, 7526.5, 7530.5), ("14:45", 7530.5, 7541.0, 7529.75, 7539.5),
    ("14:50", 7539.5, 7542.75, 7534.0, 7534.25), ("14:55", 7534.0, 7536.75, 7531.5, 7533.75), ("15:00", 7533.5, 7534.0, 7524.75, 7526.0),
    ("15:05", 7525.75, 7530.25, 7524.0, 7528.75), ("15:10", 7528.5, 7534.25, 7528.0, 7534.0), ("15:15", 7534.0, 7535.75, 7531.5, 7535.75),
    ("15:20", 7535.75, 7541.5, 7535.0, 7538.5), ("15:25", 7538.25, 7540.5, 7537.0, 7538.75), ("15:30", 7538.5, 7538.75, 7535.0, 7538.25),
    ("15:35", 7538.25, 7540.25, 7536.25, 7538.0), ("15:40", 7538.0, 7539.75, 7536.75, 7537.25), ("15:45", 7537.5, 7547.75, 7536.75, 7547.25),
    ("15:50", 7547.5, 7559.0, 7544.75, 7549.25), ("15:55", 7549.25, 7552.5, 7542.0, 7544.5), ("16:00", 7544.75, 7551.5, 7542.25, 7547.5),
]


def _nov10(rows):
    idx = pd.to_datetime([f"2026-11-10 {r[0]}" for r in rows])
    df = pd.DataFrame([r[1:] for r in rows], index=idx, columns=["open", "high", "low", "close"])
    return calc_swing_count(df["high"], df["low"], df["close"])


class TestNewestPointIsNotLate:
    """The turn finder cannot see the last few candles of a chart, so the
    newest point waited ~6 candles to appear. Real /ES 5m 10 Nov: 15:45 closed
    above C's point 1 (7542.75), 15:50 made 7559, 15:55 closed back below
    15:50's close -- sir's rules make 7559 point 3 there and then."""

    def test_the_high_at_7559_shows_on_the_last_candles(self):
        # Point 5 since the long-leg split was removed (2026-12-12, it repainted on a live chart):
        # C is counted from its 0 (12:40): 12:55, 13:20, 14:50, 15:05, 15:50.
        zz10, _ = _nov10(NOV10 + NOV10_PM)
        c = zz10[zz10["swing"] == 3]
        top = c[c["label"] == "5"]
        assert list(top.index.strftime("%H:%M")) == ["15:50"]
        assert top["price"].iloc[0] == 7559.0

    def test_the_pullback_after_it_is_shown_as_the_forming_point_6(self):
        zz10, _ = _nov10(NOV10 + NOV10_PM)
        last = zz10.iloc[-1]
        assert (last["label"], last["type"], last["price"]) == ("6", "L", 7542.0)
        assert _legs_too_small(zz10, 0.0010) == []


class TestSirNov10:
    """Sir, on the 10 Nov picture: "Swing B starts lower than the last iii".

    The 10:50 low (7503.75) broke point 0, and the bounce to 7530 at 11:05 was
    26 pts with closes above the low -- B's points 1 and 2. A 10:40 candle
    (7535.75) from the fall BEFORE that low hid the bounce from the turn
    finder, so the app merged 7503.75 with 11:55's 7503.00 (a wick 0.75 lower
    that never closed below) and started B there.
    """

    def _count(self):
        idx = pd.to_datetime([f"2026-11-10 {r[0]}" for r in NOV10])
        df = pd.DataFrame([r[1:] for r in NOV10], index=idx, columns=["open", "high", "low", "close"])
        return calc_swing_count(df["high"], df["low"], df["close"])

    def test_swing_b_counts_from_its_0_and_the_low_that_broke_0_is_point_3(self):
        # Since 2026-12-09 a new swing is counted from its 0 (A's top, 10:05): the lower
        # low 10:25 and lower high 10:30 made before the break are B's 1 and 2.
        zz10, _ = self._count()
        b = zz10[zz10["swing"] == 2]
        assert list(b["label"])[:5] == ["1", "2", "3", "4", "5"]
        assert list(b.index.strftime("%H:%M"))[:5] == ["10:25", "10:30", "10:50", "11:05", "12:40"]
        assert b[b["label"] == "3"]["price"].iloc[0] == 7503.75

    def test_the_bounce_to_7530_is_point_4(self):
        zz10, _ = self._count()
        b = zz10[zz10["swing"] == 2]
        four = b[b["label"] == "4"]
        assert list(four.index.strftime("%H:%M")) == ["11:05"]
        assert four["price"].iloc[0] == 7530.0

    def test_a_wick_below_1_without_a_close_is_not_a_point(self):
        zz10, _ = self._count()
        assert "11:55" not in set(zz10.index.strftime("%H:%M"))
        five = zz10[(zz10["swing"] == 2) & (zz10["label"] == "5")]
        assert list(five.index.strftime("%H:%M")) == ["12:40"]


def test_point_3_sits_on_the_top_even_when_the_close_above_1_comes_later():
    # 0=100, 1=110, 2=105. The move wicks to 112 (no close over 110), dips to
    # 107, then a candle at 111.5 closes over 110. Point 3 is the move's top,
    # 112, confirmed by that later close -- not the lower 111.5 (real /ES 3m
    # 2026-11-09: 15:15 wick 7600.50, 15:24 close over point 7 at a 7600.00 high).
    pts = [(100, "L"), (110, "H"), (105, "L"), (112, "H"), (111, "H"), (104, "L")]
    cands, close = path(pts)
    close = np.minimum(close, 109.5)
    close[STEP] = 110          # point 1's own close
    close[4 * STEP] = 110.5    # a later candle of the SAME push closes over 110
    out = count_swings(cands, close)
    three = [d for d in out if d["label"] == "3"]
    assert [d["price"] for d in three] == [112]


def test_a_push_that_turns_back_before_closing_beyond_is_not_the_point():
    # 112 wicks over 1 (110) with no close above, then a real turn back to 107;
    # only the NEXT push (111.5) closes over 110. "Takes out AND closes beyond"
    # is one move: point 3 is 111.5, not 112 (real /ES 3m 2026-11-10 10:48).
    pts = [(100, "L"), (110, "H"), (105, "L"), (112, "H"), (107, "L"), (111.5, "H"), (104, "L")]
    cands, close = path(pts)
    close = np.minimum(close, 109.5)
    close[STEP] = 110
    close[5 * STEP] = 110.5
    out = count_swings(cands, close)
    assert [d["price"] for d in out if d["label"] == "3"] == [111.5]


class TestDownSwingFlipsBackOnlyOnAClose:
    """Sir's email: "If the bounce at 2/B breaks AND CLOSES above the old Point 1
    high, the bearish count fails and flips back to bullish." The up swing ends
    on a close as well (see test_an_up_swing_ends_only_on_a_close_too)."""

    PTS = [(100, "L"), (110, "H"), (95, "L"), (112, "H"), (104, "L")]

    def test_a_wick_above_the_old_high_does_not_flip(self):
        cands, close = path(self.PTS)
        close = np.minimum(close, 109.5)          # the bounce to 112 never closes above 110
        out = count_swings(cands, close)
        assert max(d["seq"] for d in out) == 2, "still the down swing that began after A"

    def test_a_close_above_the_old_high_flips_back(self):
        cands, close = path(self.PTS)             # closes walk straight through 112
        out = count_swings(cands, close)
        assert [d["seq"] for d in out][-2:] == [3, 3]

    def test_an_up_swing_ends_only_on_a_close_too(self):
        # Decided 2026-11-12 (the user's call, after cross-checking common
        # practice): the email let a WICK end an up swing, but every other rule
        # in it -- 1, 3 and the flip back up -- needs a close, and the common
        # standard is "bodies break structure, wicks sweep". Both directions now
        # end on a close; a close AT the level counts (2 must stay STRICTLY above 0).
        cands, close = path([(100, "L"), (110, "H"), (95, "L"), (105, "H"), (90, "L")])
        close = np.maximum(close, 100.5)          # wicks under 0 (100), never closes there
        out = count_swings(cands, close)
        assert max(d["seq"] for d in out) == 1, "a wick under 0 does not end the up swing"

    def test_a_close_under_0_ends_the_up_swing(self):
        cands, close = path([(100, "L"), (110, "H"), (95, "L"), (105, "H"), (90, "L")])
        out = count_swings(cands, close)          # closes walk straight through 95
        assert [(d["seq"], d["price"]) for d in out][:3] == [(1, 100), (1, 110), (2, 95)]



class TestCandleCloseTrigger:
    """Sir's tagging rules (2026-11-13): a high is confirmed when a RED candle
    closes below the close of the last GREEN candle, and tagged on the highest
    wick of the move; a low when a GREEN candle closes above the close of the
    last RED candle, tagged on the lowest wick. Mirrored in a down swing."""

    @staticmethod
    def turns(rows, dev=0.0):
        from src.analysis.swing_count import _trigger_turns
        o, h, l, c = (np.array(col, float) for col in zip(*rows))
        return [(p.pos, p.kind, p.price) for p in _trigger_turns(o, h, l, c, dev)]

    def test_a_red_close_under_the_green_close_confirms_the_high(self):
        rows = [(100, 101, 99, 100.5),   # 0 green
                (100.5, 105, 100, 104),  # 1 green, close 104
                (104, 104.5, 102, 103)]  # 2 red, closes 103 < 104 -> high confirmed
        assert self.turns(rows)[-1] == (1, "H", 105)

    def test_the_red_trigger_that_wicked_higher_is_the_high(self):
        rows = [(100, 104, 99, 103.5),   # 0 green
                (103.5, 106, 102, 103)]  # 1 red, wick 106, closes under 103.5
        assert self.turns(rows)[-1] == (1, "H", 106)

    def test_a_red_close_that_holds_the_green_close_confirms_nothing(self):
        rows = [(100, 105, 99, 104),
                (104.5, 105, 104, 104.2)]   # red, but closes above 104
        assert all(k != "H" for _, k, _ in self.turns(rows))

    def test_a_green_close_over_the_red_close_confirms_the_low(self):
        rows = [(100, 105, 99, 104),      # 0 green
                (104, 104, 98, 99),       # 1 red -> high 105 confirmed
                (99, 99.5, 96, 97),       # 2 red, close 97
                (97, 99, 96.5, 98)]       # 3 green, 98 > 97 -> low confirmed
        assert self.turns(rows)[-1] == (2, "L", 96)

    def test_the_low_is_the_lowest_wick_of_the_whole_pullback(self):
        # Sir's 10 Nov catch: the low one candle before the last red still counts.
        rows = [(100, 105, 99, 104),      # 0 green
                (104, 104, 95, 96),       # 1 red, the pullback's lowest wick 95
                (96, 97, 95.5, 95.8),     # 2 red, the last red before the trigger
                (95.8, 98, 95.6, 97)]     # 3 green, closes over 95.8 -> low confirmed
        assert self.turns(rows)[-1] == (1, "L", 95)

    def test_a_doji_is_neither_green_nor_red(self):
        rows = [(100, 105, 99, 104),
                (104, 104.5, 103, 104)]   # doji: no trigger
        assert self.turns(rows) == []

    def test_a_turn_smaller_than_the_leg_size_is_not_counted(self):
        rows = [(100, 101, 99, 100.5), (100.5, 102, 100, 101.8), (101.8, 101.9, 101.5, 101.6),
                (101.6, 101.8, 101.4, 101.7)]   # a 0.5-point dip: under 0.10%? no -- 0.5% here
        assert len(self.turns(rows, dev=0.01)) == 1, "a 0.5% turn is not a 1% turn"

    def test_a_wide_red_candle_takes_the_low_and_the_high_moves_before_it(self):
        # Real /ES 1W 2025-07-28: a red candle from its high down to the move's
        # low. One candle, one point: the low takes it, and the high moves to the
        # best candle before it (its own higher wick never closed there).
        rows = [(100, 106, 99, 105),      # 0 green
                (105, 105.5, 101, 102),   # 1 red -> high 106 confirmed
                (102, 104, 101.5, 103.5), # 2 green, 103.5 > 102 -> low 101 confirmed
                (104, 104, 95, 97),       # 3 red, high 104 FIRST, then down to 95
                (97, 103, 98, 102)]       # 4 green, 102 > 97 -> low confirmed
        assert self.turns(rows)[-2:] == [(2, "H", 104), (3, "L", 95)]

    def test_a_wide_red_candle_right_after_the_low_extends_that_low(self):
        # Real /ES 1D 2025-06-13: the red candle straight after the low opened at
        # its high and fell below everything -- no candle to keep a high on.
        rows = [(100, 106, 99, 105),      # 0 green
                (105, 105.5, 101, 102),   # 1 red -> high 106
                (102, 103, 100, 102.5),   # 2 green -> low 100 (bar 2)
                (102.5, 104, 95, 97),     # 3 red: high 104 then down to 95
                (97, 103, 98, 102)]       # 4 green -> low
        assert self.turns(rows)[-2:] == [(0, "H", 106), (3, "L", 95)]

    def test_the_count_uses_the_candle_open_for_its_colour(self):
        idx = pd.date_range("2026-11-13 09:30", periods=6, freq="5min")
        df = pd.DataFrame({"open": [100, 100.5, 104, 102, 99, 98], "high": [101, 105, 104.5, 102.5, 99.5, 101],
                           "low": [99, 100, 101, 98, 97, 97.5], "close": [100.5, 104, 102, 99, 98, 100.5]}, index=idx)
        zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], dev_10=0.0, open_=df["open"])
        assert ("H", 105) in list(zip(zz10["type"], zz10["price"]))


def test_a_pullback_candle_closing_above_1_counts_for_point_3():
    # Point 2's own candle closes above point 1: its low came first, so the
    # next higher high is point 3 (real /ES 10m 2026-11-10 14:40).
    pts = [(100, "L"), (110, "H"), (105, "L"), (112, "H"), (104, "L")]
    cands, close = path(pts)
    close = np.minimum(close, 109.5)
    close[STEP] = 110            # point 1's own close
    close[2 * STEP] = 111        # point 2's candle closes above 110
    out = count_swings(cands, close)
    assert [d["price"] for d in out if d["label"] == "3"] == [112]


def test_every_point_is_named_hh_hl_lh_ll_against_the_last_of_its_kind():
    from src.analysis.swing_count import market_structure
    types = ["L", "H", "L", "H", "L", "H", "L"]
    prices = [100, 110, 105, 115, 103, 112, 99]
    assert market_structure(types, prices) == ["L", "H", "HL", "HH", "LL", "LH", "LL"]


class TestOneLeg:
    """The finest level (2026-11-13): every candle-close turn between the
    10 Leg / 3 Leg points, labelled a, b, c ... in each stretch."""

    def _run(self):
        # Minute bars with small wiggles: on 5m every turn is already a 3 Leg
        # turn (0.05%+), so the 1 Leg level is empty there by design.
        from src.analysis.swing_count import calc_fine_swings
        df = _es_like(7, 600)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
        return df, zz10, zz3, calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3)

    def test_it_finds_points_and_each_sits_on_its_candle(self):
        df, _, _, zz1 = self._run()
        assert len(zz1) > 0
        for t, r in zz1.iterrows():
            assert r["price"] == (df.loc[t, "high"] if r["type"] == "H" else df.loc[t, "low"])

    def test_all_three_levels_together_alternate_high_and_low(self):
        _, zz10, zz3, zz1 = self._run()
        pts = sorted([(t, r["type"]) for zz in (zz10, zz3, zz1) for t, r in zz.iterrows()])
        assert all(a[1] != b[1] for a, b in zip(pts, pts[1:]))

    def test_a_minimum_size_drops_the_smaller_turns(self):
        # The side panel's 1-Leg Deviation (2026-11-14): 0 keeps every turn; a
        # minimum keeps only the turns at least that big, never adds any.
        from src.analysis.swing_count import calc_fine_swings
        df, zz10, zz3, every = self._run()
        some = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3, deviation=0.0003)
        assert 0 < len(some) < len(every)
        none = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3, deviation=0.05)
        assert len(none) == 0

    def test_letters_run_a_b_c_in_each_stretch(self):
        _, zz10, zz3, zz1 = self._run()
        anchors = sorted(list(zz10.index) + list(zz3.index))
        for a, b in zip(anchors, anchors[1:] + [zz1.index.max() + pd.Timedelta("1min")]):
            inside = zz1[(zz1.index > a) & (zz1.index < b)]["label"].tolist()
            assert inside == [fine_letter(i + 1) for i in range(len(inside))]   # a, b, c ... without i, l, v, x

    def test_10_and_3_leg_points_carry_their_hh_hl_label(self):
        _, zz10, zz3, _ = self._run()
        assert set(zz10["structure"]) <= {"H", "L", "HH", "HL", "LH", "LL", "EH", "EL"}
        assert len(zz3) and "structure" in zz3.columns


def test_3_leg_points_start_in_the_first_swing():
    # Every 3 Leg trigger turn inside a big move is shown, from Swing A on --
    # they used to start only at Swing B point 4 on some charts (2026-11-13).
    df = _es_like(3, 800)
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    first_swing = zz10[zz10["swing"] == zz10["swing"].min()]
    end = first_swing.index.max()
    assert len(zz3[zz3.index <= end]) > 0


class TestCurrentSwingStretch:
    """The newest swing's 10 Leg stretch for the Market Grid -- the same stretch the chart's
    swing box measures (CandlestickChart.tsx `tenLeg`)."""

    @staticmethod
    def _zz(rows):
        idx = pd.DatetimeIndex([pd.Timestamp("2026-11-16 09:30") + pd.Timedelta(minutes=m) for m, *_ in rows])
        return pd.DataFrame({"price": [r[1] for r in rows], "type": [r[2] for r in rows],
                             "swing": [r[3] for r in rows], "label": [r[4] for r in rows]}, index=idx)

    LAST = pd.Timestamp("2026-11-16 12:00")

    def test_no_points_no_stretch(self):
        assert current_swing_stretch(self._zz([]), self.LAST) is None

    def test_first_point_to_last_point_of_the_newest_swing(self):
        zz = self._zz([(0, 100, "L", 1, "0"), (5, 110, "H", 1, "1"), (9, 104, "L", 1, "2"),
                       (20, 90, "L", 2, "1"), (26, 96, "H", 2, "2"), (31, 85, "L", 2, "3")])
        assert current_swing_stretch(zz, self.LAST) == {
            "swing": 2, "name": "B", "up": False, "label": "1 to 3",
            "from": "2026-11-16T09:50:00", "to": "2026-11-16T10:01:00"}

    def test_a_swing_with_one_point_runs_from_where_the_last_swing_ended(self):
        zz = self._zz([(0, 100, "L", 1, "0"), (5, 110, "H", 1, "1"), (20, 90, "L", 2, "1")])
        assert current_swing_stretch(zz, self.LAST) == {
            "swing": 2, "name": "B", "up": False, "label": "start to 1",
            "from": "2026-11-16T09:35:00", "to": "2026-11-16T09:50:00"}

    def test_a_lone_first_point_runs_to_the_latest_candle(self):
        s = current_swing_stretch(self._zz([(0, 100, "L", 1, "0")]), self.LAST)
        assert (s["from"], s["to"], s["up"]) == ("2026-11-16T09:30:00", "2026-11-16T12:00:00", True)


# ── 10 Leg point on the real extreme of its leg (swing report for sir, 2026-12-07) ──
# Sir's trigger confirms a turn a candle or two after it happens, and the 10 Leg point
# stayed on the confirming candle although an earlier candle of the same leg went further.
# 3 Jan 2023 3m: high 6 at 4149.25 when 11:21 ET made 4150.75; low 7 at 4139.00 when
# 11:30 ET made 4135.50.

def _es_3m_2023_01_03():
    from datetime import datetime, time as t
    from src.data.external_csv_provider import ExternalCSVProvider
    from api.routers.replay import _apply_session
    df = ExternalCSVProvider("data/sample", session_start=t(18)).load(
        "ES", datetime(2023, 1, 2), datetime(2023, 1, 3, 23, 59), timeframe="3m")
    df = _apply_session(df, t(18), t(17))
    return df[(df.index >= datetime(2023, 1, 2, 18)) & (df.index < datetime(2023, 1, 3, 17))]


def test_no_earlier_candle_of_its_leg_beats_a_10_leg_point():
    df = _es_3m_2023_01_03()
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    pos = [df.index.get_loc(ts) for ts in zz10.index]
    for k in range(1, len(pos)):
        before = df.iloc[pos[k - 1] + 1:pos[k]]   # strictly after the previous point
        if before.empty:
            continue
        row = zz10.iloc[k]
        if row["type"] == "H":
            assert before["high"].max() <= row["price"], f"high {row['label']} at {zz10.index[k]}"
        else:
            assert before["low"].min() >= row["price"], f"low {row['label']} at {zz10.index[k]}"


def test_the_reported_points_sit_on_their_real_extremes():
    df = _es_3m_2023_01_03()
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert zz10.loc["2023-01-03 11:21", "price"] == 4150.75
    assert zz10.loc["2023-01-03 11:30", "price"] == 4135.50
    assert not set(zz10.index) & set(zz3.index)   # one candle, one point


class TestOneMinuteTenLeg:
    """Sir, 19 Dec 2024 (1m): a rise with 10-12 pt pullbacks must be ONE 10 Leg, as on 3m/5m.
    On 1-minute candles the 10 Leg size is 1.5x the setting (0.10% -> 0.15%, ~6 -> ~9 pts);
    every other timeframe keeps the setting as it is."""

    @staticmethod
    def _rise_with_a_small_pullback(freq):
        # 5000 up to 5030, a 6-point pullback (0.12%: above 0.10%, below 0.15%), up to 5060, then down
        path = list(np.linspace(5000, 5030, 31)) + list(np.linspace(5029, 5024, 6)) \
            + list(np.linspace(5025, 5060, 36)) + list(np.linspace(5059, 5000, 60))
        close = pd.Series(path, index=pd.date_range("2025-01-02 09:30", periods=len(path), freq=freq))
        open_ = close.shift(1).fillna(close.iloc[0])
        return close + 0.25, close - 0.25, close, open_

    def test_on_1_minute_the_small_pullback_is_not_a_10_leg_point(self):
        h, lo, c, o = self._rise_with_a_small_pullback("1min")
        zz10, _ = calc_swing_count(h, lo, c, open_=o)
        assert not ((zz10.index > "2025-01-02 10:00") & (zz10.index < "2025-01-02 10:08")).any()

    def test_on_5_minute_the_same_pullback_still_counts(self):
        h, lo, c, o = self._rise_with_a_small_pullback("5min")
        zz10, _ = calc_swing_count(h, lo, c, open_=o)
        one = self._rise_with_a_small_pullback("1min")
        assert len(zz10) > len(calc_swing_count(*one[:3], open_=one[3])[0])


def _bars_through(prices, start="2026-11-09 09:30", step="5min"):
    """5-minute candles walking 1 point per candle through the turning prices."""
    closes = [prices[0]]
    for a, b in zip(prices, prices[1:]):
        n = int(abs(b - a))
        closes += list(np.linspace(a, b, n + 1)[1:])
    closes = np.array(closes, float)
    opens = np.r_[closes[0], closes[:-1]]
    idx = pd.date_range(start, periods=len(closes), freq=step)
    return pd.DataFrame({"open": opens, "high": np.maximum(opens, closes) + 0.25,
                         "low": np.minimum(opens, closes) - 0.25, "close": closes}, index=idx)


def test_a_slow_slide_of_small_waves_is_one_leg_with_its_waves_in_order():
    # Sir, 2026-12-09, real /ES 1m 6 Jan 2022: a slide in small waves (3-4 pts, under the 10 Leg
    # size). Since the audit of 2026-12-11 it is one 10 Leg leg -- no wave reaches the 10 Leg size
    # -- and its waves are 3 Leg points that step down (each high and each low below the last).
    df = _bars_through([5040, 5070, 5060, 5064, 5057, 5061, 5054, 5058, 5051, 5055, 5048,
                        5052, 5049, 5053.5, 5050.5, 5055, 5052, 5040])
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _legs_too_small(zz10, 0.0010) == []
    assert len(zz3[(zz3.index > zz10.index[1]) & (zz3.index < zz10.index[2])]) >= 6


def _legs_too_small(zz10, size):
    """Finished 10 Leg legs (the last, still forming, left out) smaller than `size` of price."""
    p = list(zz10["price"])
    return [(a, b) for a, b in zip(p[:-2], p[1:-1]) if abs(b - a) < size * a * 0.999]


def test_small_waves_in_a_long_leg_are_not_10_leg_points():
    # Audit 2026-12-11 (1,382 days, 2008-2026): inside long legs every small wave became a 10 Leg
    # point -- 58% of 1m legs under the 10 Leg size. A rise in 3-point steps (5m: 10 Leg = 0.10%,
    # ~5 pts) is one 10 Leg leg with its waves as 3 Leg points, however many there are.
    prices = [5000]
    for _ in range(9):
        prices += [prices[-1] + 6, prices[-1] + 3]
    df = _bars_through(prices + [prices[-1] - 40])
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _legs_too_small(zz10, 0.0010) == []
    assert len(zz3) > 6


def test_3_leg_numbers_every_swing_inside_a_leg_without_gaps():
    # Sir, 2026-12-12 (7 Apr 2025 1m): inside a 10 Leg leg every 3 Leg-size swing is numbered --
    # a filter dropped the ones against the leg's direction (a higher low in a falling leg) and they
    # showed as 1 Leg letters with gaps in the count. Each fitted 3 Leg turn stays a 3 Leg point.
    for seed in (3, 11, 29):
        df = _es_like(seed)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
        assert len(zz3) > 10
        # high, low, high ... through the 10 Leg and 3 Leg points together: no two in a row
        both = pd.concat([zz10[["type"]], zz3[["type"]]]).sort_index()
        both = both[~both.index.duplicated()]
        assert not (both["type"] == both["type"].shift()).any()


# Real /ES 1h, Globex 7 Mar 2019 17:00 ET to 8 Mar 16:00 ET (the audit's case).
MAR8_2019_1H = [
    ("07 18:00", 3040.25, 3042.0, 3038.75, 3042.0),
    ("07 19:00", 3042.0, 3042.5, 3036.0, 3036.0),
    ("07 20:00", 3036.0, 3039.0, 3034.25, 3038.75),
    ("07 21:00", 3038.75, 3041.25, 3036.75, 3039.25),
    ("07 22:00", 3039.0, 3040.25, 3036.0, 3036.75),
    ("07 23:00", 3036.75, 3036.75, 3033.0, 3034.25),
    ("08 00:00", 3034.25, 3035.5, 3032.0, 3033.75),
    ("08 01:00", 3033.5, 3034.25, 3029.5, 3030.75),
    ("08 02:00", 3030.75, 3031.75, 3026.5, 3027.0),
    ("08 03:00", 3027.25, 3033.25, 3027.0, 3029.25),
    ("08 04:00", 3029.0, 3033.0, 3028.75, 3029.5),
    ("08 05:00", 3029.5, 3031.0, 3025.75, 3029.0),
    ("08 06:00", 3029.0, 3031.25, 3027.0, 3027.5),
    ("08 07:00", 3027.75, 3030.0, 3026.5, 3026.5),
    ("08 08:00", 3026.5, 3029.75, 3015.75, 3018.75),
    ("08 09:00", 3018.75, 3023.25, 3013.5, 3018.25),
    ("08 10:00", 3018.0, 3027.25, 3012.25, 3020.5),
    ("08 11:00", 3020.25, 3027.0, 3018.25, 3021.0),
    ("08 12:00", 3020.75, 3021.25, 3013.25, 3014.0),
    ("08 13:00", 3014.0, 3020.0, 3013.25, 3018.75),
    ("08 14:00", 3018.75, 3030.5, 3016.0, 3026.25),
    ("08 15:00", 3026.5, 3035.25, 3021.25, 3033.75),
    ("08 16:00", 3033.75, 3039.5, 3032.75, 3039.5),
]


def test_the_forming_point_past_the_held_level_starts_the_next_swing():
    # Audit 2026-12-11 (real /ES 1h 8 Mar 2019): a falling swing held 4 at 3033.25, 15:00 closed
    # at 3033.75 and 16:00 made 3039.50 -- moved onto that high, the last point read "6" of the old
    # swing. Past the level the swing must hold, the newest point starts the next swing as its 1.
    idx = pd.to_datetime([f"2019-03-{r[0]}" for r in MAR8_2019_1H])
    df = pd.DataFrame([r[1:] for r in MAR8_2019_1H], index=idx, columns=["open", "high", "low", "close"])
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    last, prev = zz10.iloc[-1], zz10.iloc[-2]
    assert last["price"] == 3039.5
    assert (last["label"], last["swing"]) == ("1", prev["swing"] + 1)


def test_no_swing_is_only_a_0():
    # Audit 2026-12-11 (real /ES 1m 2 Jan 2008 18:00-18:49): the session's first swing flipped
    # before its high was confirmed, and that high was shown as the NEXT swing's "0" -- the first
    # swing was a lone "0". The turn between two swings carries the old swing's last number.
    for seed in (3, 11, 29, 41):
        df = _es_like(seed)
        zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
        assert all((g["label"] != "0").any() for _, g in zz10.groupby("swing")), seed


def test_the_newest_1_leg_point_sits_on_the_real_extreme():
    # Audit 2026-12-11 (real /ES 15m 14 May 2025): the chart's newest 1 Leg point "a" sat at 16:15
    # 5910.25, the candle after the real high (16:00 5911.25). As for the 3 Leg, the still-open
    # last point moves back onto the extreme since the point before it.
    from src.analysis.swing_count import _last_onto_extreme
    idx = pd.date_range("2025-05-14 15:30", periods=4, freq="15min")
    high = pd.Series([5905.0, 5911.25, 5910.25, 5908.0], index=idx)
    low = high - 3
    pts = [(idx[0], "L", 5902.0, True), (idx[2], "H", 5910.25, False)]
    assert _last_onto_extreme(pts, high, low)[-1][:3] == (idx[1], "H", 5911.25)


# Real /ES 1h, Globex 15 May 2025 18:00 ET to 16 May 16:00 ET (audit 2026-12-12).
MAY16_2025_1H = [
    ("15 18:00", 5935.0, 5936.0, 5930.75, 5931.25),
    ("15 19:00", 5931.25, 5936.75, 5930.5, 5936.0),
    ("15 20:00", 5936.0, 5940.0, 5924.5, 5925.5),
    ("15 21:00", 5925.25, 5928.75, 5923.0, 5926.75),
    ("15 22:00", 5926.75, 5934.0, 5925.0, 5933.0),
    ("15 23:00", 5932.75, 5935.75, 5931.75, 5933.0),
    ("16 00:00", 5933.0, 5935.75, 5932.0, 5933.0),
    ("16 01:00", 5932.75, 5934.25, 5930.25, 5930.5),
    ("16 02:00", 5930.75, 5936.25, 5927.25, 5929.0),
    ("16 03:00", 5929.25, 5945.75, 5927.25, 5944.25),
    ("16 04:00", 5944.0, 5952.5, 5943.25, 5948.5),
    ("16 05:00", 5948.75, 5950.25, 5944.75, 5945.25),
    ("16 06:00", 5945.5, 5952.25, 5943.0, 5948.5),
    ("16 07:00", 5948.5, 5956.5, 5946.75, 5954.75),
    ("16 08:00", 5954.75, 5958.0, 5944.75, 5945.25),
    ("16 09:00", 5945.25, 5951.25, 5931.75, 5945.0),
    ("16 10:00", 5945.0, 5948.25, 5924.75, 5936.5),
    ("16 11:00", 5936.75, 5948.5, 5935.75, 5942.25),
    ("16 12:00", 5942.5, 5957.25, 5941.0, 5954.5),
    ("16 13:00", 5954.75, 5967.25, 5953.25, 5960.5),
    ("16 14:00", 5960.5, 5972.75, 5958.75, 5968.0),
    ("16 15:00", 5968.0, 5977.5, 5964.25, 5975.25),
    ("16 16:00", 5975.25, 5975.5, 5938.5, 5948.5),
]


def test_the_first_swing_is_never_only_its_0():
    # Audit 2026-12-12 (real /ES 1h 16 May 2025): "0" at 19:00 5930.50, the 20:00 candle made
    # 5940.00 and closed at 5925.50 -- the count flipped before its 1 stood and 5930.50 was a swing
    # alone. With no point yet no swing ends: the start moves to the top.
    idx = pd.to_datetime([f"2025-05-{r[0]}" for r in MAY16_2025_1H])
    df = pd.DataFrame([r[1:] for r in MAY16_2025_1H], index=idx, columns=["open", "high", "low", "close"])
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert all((g["label"] != "0").any() for _, g in zz10.groupby("swing"))
    assert zz10["swing"].iloc[0] == 1


# Real /ES 5m, 15 Dec 2021 18:00 ET to 16 Dec 01:30 ET, every 5 minutes: open high low close.
DEC15_2021_5M = """
    5055.5 5060.5 5054.25 5059.5 | 5059.75 5061.75 5059 5059.5 | 5059.5 5062.75 5058.75 5062.5 | 5062.5 5063.75 5061.5 5063.75 | 5063.75 5064.75 5062.75 5063.25
    5063.5 5064 5062.25 5063 | 5063.25 5064.25 5062.5 5063.25 | 5063.25 5063.25 5057.5 5058.75 | 5058.75 5060.25 5058.75 5059.5 | 5059.75 5062 5059.25 5061.5
    5061.5 5062.25 5059 5060.25 | 5060 5061 5059.5 5060.75 | 5060.75 5060.75 5055.75 5056 | 5056.25 5057.75 5054.5 5055.25 | 5055.25 5057.25 5054.5 5055
    5055.25 5057 5053.75 5054.75 | 5054.25 5056 5053.5 5056 | 5056 5056.25 5054.25 5055.25 | 5055.25 5057.25 5054.5 5056.75 | 5056.75 5057.75 5056.5 5057.5
    5057.5 5060 5057.25 5058.5 | 5058.5 5059.5 5058.5 5058.75 | 5058.75 5059.25 5057 5057.5 | 5057.25 5057.75 5056 5056.25 | 5056.25 5058.25 5055.75 5057.75
    5057.5 5057.75 5055.5 5055.75 | 5055.75 5057.75 5055.5 5057.25 | 5057.5 5057.75 5055.25 5055.5 | 5055.75 5058.5 5055.75 5058 | 5058 5058.25 5057 5057.75
    5057.75 5060.25 5057.75 5060 | 5060.25 5060.25 5057.25 5057.75 | 5057.75 5058.25 5056.5 5057.25 | 5057 5057 5052.75 5053 | 5053 5053.75 5050 5051
    5051 5052.5 5049.75 5051.25 | 5051 5053.75 5051 5053.25 | 5053.5 5053.75 5052.25 5052.75 | 5052.5 5054 5052 5054 | 5054.25 5058.5 5054 5057.25
    5057.25 5058.5 5057 5057.5 | 5057.5 5058 5056.75 5057.25 | 5057.25 5057.5 5055.75 5055.75 | 5055.75 5056.5 5055 5055.5 | 5055.5 5055.75 5054.5 5055.25
    5055.5 5056.75 5054.5 5054.75 | 5054.5 5056.25 5054.25 5055.5 | 5055.25 5057.5 5055 5056.5 | 5056.5 5057 5056 5056.25 | 5056.25 5057.75 5056.25 5057.75
    5058 5058.25 5056.25 5056.5 | 5056.75 5057.5 5056.5 5057 | 5056.75 5057.75 5056.5 5056.75 | 5057 5057 5055.5 5056.25 | 5056.25 5058 5055.75 5057.25
    5057.25 5059.75 5057.25 5058.75 | 5058.75 5059 5058.25 5058.5 | 5058.25 5059.25 5058.25 5058.75 | 5058.75 5059.75 5058 5058.25 | 5058.5 5059.5 5058 5059
    5059 5062 5058.75 5060.25 | 5060 5062 5059.75 5061 | 5061 5061 5060 5060.75 | 5060.5 5061 5059.75 5060.25 | 5060.25 5060.75 5058.75 5060.5
    5060.5 5062.75 5060.25 5061.75 | 5062 5062.25 5061 5062.25 | 5062.25 5062.5 5061.75 5062.25 | 5062.25 5063 5062 5062.5 | 5062.5 5062.5 5061.75 5062
    5062 5062.75 5062 5062 | 5062 5063.25 5061.5 5063.25 | 5063.25 5063.75 5007 5063.25 | 5063.25 5063.75 5061.75 5062 | 5061.75 5063.25 5061.5 5062.25
    5062.75 5063.25 5062.25 5063 | 5063 5063.75 5062.25 5062.25 | 5062.5 5063.75 5062.5 5063.5 | 5063.75 5067.25 5063.75 5066 | 5066 5067.5 5066 5066.25
    5066.25 5066.5 5065.25 5065.5 | 5065.5 5068.25 5065.5 5067 | 5067 5068.25 5066.75 5067.75 | 5067.75 5067.75 5066.75 5067.75 | 5067.75 5068.75 5066.75 5068
    5068 5070.75 5068 5070 | 5069.75 5070 5068.5 5070 | 5070 5070.5 5069.25 5070.5 | 5070.75 5071 5069.75 5069.75 | 5070.25 5072.75 5070 5070.75
    5070.5 5071 5068.75 5069.25
"""


def _closed_past_held(zz10, close):
    """Even points of a swing whose previous even (or 0) was closed beyond after the odd point
    between them: the swing should have ended there."""
    bad, pts = [], list(zz10.itertuples())
    for k, p in enumerate(pts[:-2]):
        a, odd, b = p, pts[k + 1], pts[k + 2]
        if b.swing != odd.swing or not b.label.isdigit() or int(b.label) % 2 or b.label == "0":
            continue
        cl = close[(close.index > odd.Index) & (close.index <= b.Index)]
        if ((cl < a.price) if a.type == "L" else (cl > a.price)).any():
            bad.append((a.Index, b.Index))
    return bad


def test_no_even_point_sits_past_a_close_beyond_the_last():
    # Audit 2026-12-12 (real /ES 5m 15 Dec 2021): the long-leg recount lost the 20:55 low (5049.75)
    # and the "2" of a rising swing, moved onto it, sat under its 0 (5053.50) after 20:45 closed at
    # 5053.00. Gone with the long-leg split; no even point may sit past a close beyond the last.
    rows = [[float(x) for x in r.split()] for r in DEC15_2021_5M.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2021-12-15 18:00", periods=len(rows), freq="5min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _closed_past_held(zz10, df["close"]) == []


# Real /ES 1h, Globex 14 Jan 2009 18:00 ET to 15 Jan 16:00 ET (full-check case, 2026-12-13).
JAN15_2009_1H = """
    940.5 943.25 938.25 942.25 | 942.25 943.5 940.75 941.25 | 941.5 943.0 939.0 939.75 | 940.0 941.75 939.75 940.5
    940.5 941.25 938.75 938.75 | 939.0 940.0 938.25 939.5 | 939.5 940.25 938.75 939.75 | 939.5 941.25 938.5 940.75
    940.75 945.25 939.25 945.25 | 945.25 948.75 935.5 938.0 | 938.0 944.75 936.5 944.0 | 944.0 946.75 941.5 945.75
    945.75 949.25 940.75 945.5 | 945.5 946.75 936.75 939.25 | 939.0 948.0 938.0 945.25 | 945.5 946.25 932.0 936.0
    935.75 938.0 923.0 926.5 | 926.75 931.5 925.75 927.75 | 927.75 929.25 920.0 924.25 | 924.0 941.5 923.75 939.75
    939.75 955.75 938.5 949.0 | 949.0 953.5 936.25 948.25 | 948.0 950.75 945.0 948.25
"""


def test_a_point_moved_onto_its_real_extreme_is_judged_there():
    # Full check 2026-12-13 (real /ES 1h 15 Jan 2009): the count put 2 at 23:00 (938.25); moved onto
    # the leg's real low, the 03:00 outside candle (high 948.75, low 935.50, close 938.00), it sits
    # past the 0 at 938.25. Fixed 2026-12-13: the high candle's own close now counts as a break.
    rows = [[float(x) for x in r.split()] for r in JAN15_2009_1H.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2009-01-14 18:00", periods=len(rows), freq="60min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _closed_past_held(zz10, df["close"]) == []
    assert _legs_too_small(zz10, 0.0010) == []


def test_the_first_leg_of_a_chart_is_a_full_10_leg_move():
    # Full check 2026-12-13 (real /ES 5m 29 Jan 2008 18:00): the count's start (the lowest low before
    # the first turn) was 1.25 pts under the first high -- under the 10 Leg size (1.47) -- yet it
    # stood as 0 and the high as 1. The first leg needs the 10 Leg size like every other.
    df = _bars_through([5000, 5001.5, 5001, 5002, 4970, 4990, 4960], step="5min")
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _legs_too_small(zz10, 0.0010) == []


def test_1_leg_letters_never_look_like_3_leg_numbers():
    # User 2026-12-12 (11 Apr 2025 1m): a 1 Leg "i" beside the 3 Leg "i" read as the same point.
    from src.analysis.swing_count import fine_letter
    assert [fine_letter(n) for n in range(1, 10)] == ["a", "b", "c", "d", "e", "f", "g", "h", "j"]
    assert not any(ch in fine_letter(n) for n in range(1, 400) for ch in "ilvx")
    assert len({fine_letter(n) for n in range(1, 400)}) == 399


# Real /ES 30m, RTH 7 Jun 2010 09:30-15:30 ET (random check in the app, 2026-12-12).
JUN7_2010_30M = """
    1195.0 1197.25 1188.75 1195.75 | 1195.75 1199.0 1194.25 1196.25 | 1196.25 1196.5 1186.5 1187.25
    1187.25 1190.5 1185.75 1189.5 | 1189.5 1193.25 1189.0 1193.25 | 1193.25 1196.0 1192.0 1192.5
    1192.5 1195.25 1192.0 1194.25 | 1194.5 1196.25 1192.5 1196.25 | 1196.25 1197.0 1189.75 1191.0
    1191.0 1192.75 1188.0 1190.25 | 1190.25 1191.25 1184.5 1186.25 | 1186.25 1189.75 1179.75 1179.75
    1179.75 1183.0 1177.0 1178.0
"""


def test_the_newest_point_shows_once_a_close_takes_out_the_last_one():
    # Random check in the app (2026-12-12, 7 Jun 2010 30m RTH): falling swing, 1 at 1185.75, 2 at
    # 1197.00; 15:00 closed at 1179.75, below 1 -- the next low (3) already stands, forming at the
    # low so far (1177.00), but the chart stopped at 2 until price turned back up.
    rows = [[float(x) for x in r.split()] for r in JUN7_2010_30M.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2010-06-07 09:30", periods=len(rows), freq="30min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    last = zz10.iloc[-1]
    assert (last["label"], last["type"], last["price"]) == ("3", "L", 1177.0)


# Real /ES 1m, 11 Apr 2025 12:40-14:40 CT (sir on Zoom, 2026-12-12).
APR11_2025_1M = """
    5380.0 5395.5 5379.0 5390.5 | 5390.5 5391.25 5380.25 5385.75 | 5385.75 5396.0 5382.75 5395.0 | 5395.25 5409.75 5395.0 5409.0
    5408.75 5414.5 5405.75 5406.75 | 5407.0 5408.0 5396.75 5401.5 | 5400.75 5405.75 5392.75 5395.25 | 5395.75 5395.75 5384.75 5391.5
    5391.75 5399.5 5391.0 5399.5 | 5399.5 5402.75 5396.75 5400.0 | 5399.75 5402.75 5394.25 5402.75 | 5402.5 5403.75 5395.5 5401.0
    5401.0 5406.25 5396.75 5402.25 | 5402.25 5411.0 5400.25 5410.75 | 5410.75 5418.25 5409.5 5410.5 | 5410.75 5410.75 5403.5 5406.75
    5406.5 5411.75 5399.5 5399.75 | 5400.0 5407.25 5396.5 5404.75 | 5405.0 5407.5 5397.5 5398.75 | 5398.75 5400.75 5394.25 5399.5
    5399.5 5403.0 5392.5 5394.5 | 5394.5 5395.75 5391.0 5395.25 | 5395.5 5401.0 5393.25 5396.5 | 5397.0 5399.5 5389.5 5399.0
    5399.25 5402.0 5396.5 5400.25 | 5400.25 5401.75 5393.75 5395.25 | 5395.5 5395.75 5386.75 5389.25 | 5389.25 5390.25 5381.0 5386.25
    5386.5 5393.0 5385.75 5389.5 | 5389.5 5390.75 5386.0 5386.0 | 5386.0 5387.5 5379.75 5385.0 | 5385.25 5393.75 5384.75 5390.25
    5390.5 5392.5 5387.0 5391.0 | 5391.75 5395.25 5386.5 5390.5 | 5390.75 5392.5 5386.75 5388.0 | 5388.25 5393.75 5387.25 5392.5
    5392.75 5393.75 5385.25 5387.75 | 5387.75 5388.5 5380.25 5383.5 | 5383.75 5384.0 5377.5 5380.5 | 5380.5 5380.5 5372.0 5376.25
    5376.25 5381.5 5375.0 5377.5 | 5377.5 5377.5 5368.0 5373.75 | 5373.75 5384.25 5372.5 5384.0 | 5384.0 5385.0 5375.0 5378.75
    5378.75 5382.25 5377.0 5381.25 | 5381.5 5382.75 5375.0 5376.75 | 5376.5 5382.0 5376.0 5379.25 | 5379.5 5380.25 5370.5 5375.5
    5375.25 5379.5 5372.75 5377.75 | 5377.75 5385.25 5376.75 5384.0 | 5384.25 5388.25 5381.75 5385.75 | 5385.5 5386.0 5378.75 5382.25
    5382.5 5385.0 5378.5 5385.0 | 5385.0 5387.5 5383.5 5385.5 | 5385.5 5386.0 5378.75 5382.5 | 5382.5 5384.5 5376.25 5384.25
    5384.25 5390.5 5382.75 5389.75 | 5390.0 5393.25 5385.5 5385.75 | 5386.0 5387.0 5377.75 5380.0 | 5380.25 5386.75 5379.25 5385.5
    5385.5 5392.5 5385.0 5390.25 | 5390.25 5395.25 5387.75 5389.75 | 5390.0 5392.25 5383.5 5388.0 | 5388.0 5390.0 5384.5 5388.25
    5388.25 5390.25 5386.0 5389.5 | 5389.25 5395.0 5387.5 5393.5 | 5393.25 5393.75 5389.25 5391.25 | 5391.25 5392.25 5388.0 5390.5
    5390.75 5398.25 5389.5 5394.5 | 5394.5 5395.5 5390.75 5394.0 | 5394.5 5396.0 5390.5 5392.5 | 5392.25 5392.25 5380.0 5380.75
    5380.5 5385.0 5372.0 5383.5 | 5383.5 5390.75 5382.25 5388.0 | 5388.0 5394.75 5388.0 5388.75 | 5388.5 5392.25 5383.0 5384.0
    5384.0 5387.75 5379.5 5380.0 | 5380.0 5382.25 5374.25 5377.0 | 5377.0 5379.75 5374.75 5378.5 | 5378.5 5380.5 5372.75 5374.5
    5374.5 5382.25 5373.25 5381.5 | 5381.5 5384.5 5377.75 5383.75 | 5383.5 5394.0 5380.25 5393.75 | 5393.75 5395.75 5391.75 5392.25
    5392.25 5395.25 5390.0 5390.0 | 5390.0 5392.0 5383.5 5384.25 | 5384.25 5395.75 5383.25 5394.5 | 5394.5 5398.75 5394.0 5397.75
    5397.75 5399.25 5394.0 5394.75 | 5394.75 5400.75 5394.25 5399.5 | 5399.5 5400.75 5394.5 5400.25 | 5400.0 5403.75 5398.5 5399.5
    5399.25 5402.0 5397.5 5400.25 | 5400.0 5405.75 5399.75 5404.75 | 5404.75 5406.0 5401.5 5402.75 | 5402.75 5405.0 5395.5 5397.25
    5397.0 5400.25 5396.25 5399.0 | 5398.75 5399.5 5391.5 5391.5 | 5391.5 5398.5 5388.5 5397.0 | 5396.5 5403.75 5396.5 5402.25
    5402.25 5403.5 5397.5 5401.25 | 5401.0 5404.0 5399.0 5402.0 | 5402.0 5405.25 5399.75 5403.75 | 5403.75 5408.5 5401.75 5408.0
    5407.75 5409.0 5404.0 5405.0 | 5405.0 5408.0 5402.0 5403.5 | 5403.25 5406.25 5398.75 5406.0 | 5406.0 5410.0 5402.5 5403.75
    5403.75 5405.0 5398.25 5399.0 | 5399.0 5401.75 5396.5 5399.75 | 5399.5 5400.0 5393.25 5395.0 | 5394.75 5399.25 5393.75 5395.5
    5395.25 5401.25 5391.75 5399.25 | 5399.5 5403.75 5396.75 5402.75 | 5402.75 5404.25 5400.0 5402.25 | 5402.0 5402.25 5392.25 5394.75
    5395.0 5400.25 5394.0 5397.5 | 5397.25 5397.25 5387.0 5388.25 | 5388.0 5394.0 5387.75 5391.25 | 5391.25 5398.5 5390.5 5398.25
    5398.0 5403.0 5396.25 5396.5
"""


def test_a_10_leg_point_sits_on_its_own_legs_real_extreme():
    # Sir on Zoom (2026-12-12, 11 Apr 2025 1m): 3 sat at 13:19 (5372.00) though 13:21 wicked to
    # 5368.00 in the same leg -- the lower low was drawn as the 3 Leg "ii" below the 10 Leg 3.
    # A 10 Leg point is the lowest low / highest high of its own leg, wick or close; the close rule
    # decides only when a swing ends.
    rows = [[float(x) for x in r.split()] for r in APR11_2025_1M.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2025-04-11 12:40", periods=len(rows), freq="1min"))
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    pts = list(zz10.itertuples())
    for a, b in zip(pts, pts[1:]):
        leg = df[(df.index > a.Index) & (df.index < b.Index)]
        if leg.empty:
            continue
        if a.type == "L":
            assert leg["low"].min() >= a.price, (a.Index, a.price, leg["low"].min())
        else:
            assert leg["high"].max() <= a.price, (a.Index, a.price, leg["high"].max())
    assert ((zz10["type"] == "L") & (zz10["price"] == 5368.0)).any()


# Real /ES 25m, Globex 5 Jan 2022 18:05 ET to 6 Jan 17:00 ET (sir's 31 dates, 2026-12-13).
JAN6_2022_25M = """
5041.25 5048.25 5034.5 5048.25 | 5048.25 5050 5045.75 5049 | 5049 5055.75 5049 5053.75 | 5053.75 5055.75 5046.75 5046.75
5046.75 5052.5 5044.25 5044.5 | 5044.25 5055.5 5041.75 5055.25 | 5055 5055.75 5049.25 5051 | 5051 5051.5 5043.75 5046.5
5046.75 5047 5040.75 5042.5 | 5042.25 5047 5039.5 5041 | 5041 5043.75 5039 5042.5 | 5042.25 5042.25 5026.25 5026.75
5026.75 5028.5 5026 5026.75 | 5026.75 5027 5020.75 5022.5 | 5022.5 5026.5 5020.75 5026 | 5026 5029.5 5024.5 5027.5
5027.5 5029 5024.25 5027.5 | 5027.5 5028.25 5021.25 5025 | 5025.25 5030.75 5024.5 5028.5 | 5028.5 5037.5 5027 5037.5
5037.75 5048.5 5036.5 5048.5 | 5048.75 5049.5 5038.5 5046.25 | 5046 5048.5 5033 5036.5 | 5036.5 5041.75 5032 5041.5
5041.75 5047 5037.25 5044.5 | 5044.5 5046.5 5037.25 5039.75 | 5039.75 5047 5036.5 5045.75 | 5045.75 5052.5 5045.5 5050.75
5051 5055.25 5046 5048 | 5048.25 5052.5 5044.25 5044.75 | 5044.5 5048.25 5040.75 5041.25 | 5041 5050 5041 5049.25
5049.25 5050 5039.5 5044.5 | 5044.25 5045.75 5039.5 5043.5 | 5043.5 5050.5 5042 5048 | 5048.25 5049 5042.25 5045
5045 5048.5 5042.75 5046 | 5046.25 5064.75 5038 5060.5 | 5060.5 5061 5019.5 5021.5 | 5021.5 5052.25 5014.75 5048.25
5048.25 5057.75 5043.5 5047.75 | 5047.75 5060.25 5041.25 5052 | 5051.75 5052 5040.75 5048 | 5047.75 5057.75 5044.5 5053
5053 5062 5049.5 5058.5 | 5058.5 5068.5 5053 5057.25 | 5057.25 5060.25 5045.75 5046.5 | 5046.75 5052 5044.5 5050
5050 5056.75 5043 5046.5 | 5046.5 5052.75 5043.75 5050.25 | 5050.25 5062.25 5050.25 5057 | 5057 5059.5 5042.75 5044
5043.75 5046.25 5031.5 5039.75 | 5040 5046.5 5038.75 5046 | 5046 5047.25 5042.75 5045.75 | 5045.75 5047.75 5045.75 5046.5
"""


def test_the_close_of_the_candle_that_made_the_high_can_end_the_swing():
    # 6 Jan 2022 25m: rising swing holds 4 (5032.00); the 09:45 candle (high 5061.00) CLOSED at
    # 5021.50, below 4 -- a candle's close is its last price, after its high, so the swing ends
    # there. The break check started after that candle and missed its own close: 6 sat at 5014.75.
    rows = [[float(x) for x in r.split()] for r in JAN6_2022_25M.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2022-01-05 18:05", periods=len(rows), freq="25min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert _closed_past_held(zz10, df["close"]) == []
    assert _legs_too_small(zz10, 0.0010) == []


def test_a_chart_that_opens_falling_counts_the_fall_from_its_first_high():
    # User 2026-12-13 (16 May 2023 1m, Globex): the chart fell from 4430 at 17:00 to 4410 at 02:05
    # with no 10 Leg-size bounce, and the count started at that low -- nine hours with no 10 Leg,
    # 3 Leg or 1 Leg point. A rising start already gets its start low as 0; a falling one gets its
    # start high.
    df = _bars_through([5000, 4985, 4988, 4975, 4978, 4960, 4990, 4970], step="5min")
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    first = zz10.iloc[0]
    assert first["type"] == "H" and first["label"] == "0" and first["price"] == df["high"].iloc[:3].max()
    assert zz10.iloc[1]["type"] == "L" and zz10.iloc[1]["label"] == "1"
    assert len(zz3[zz3.index < zz10.index[1]]) > 0        # the 3 Leg turns inside that first fall


# Real /ES 1h, Globex 5 Jan 2022 18:00 ET to 6 Jan 16:00 ET (sir's 31 dates, 2026-12-13).
JAN6_2022_1H = """
5044.75 5051.75 5034.5 5051 | 5050.75 5055.75 5044.5 5051 | 5051 5055.75 5041.75 5051 | 5051 5051.5 5040.75 5046.25 | 5046.25 5047 5026.25 5026.75
5027 5028.75 5020.75 5022 | 5022 5029.5 5020.75 5027.5 | 5027.5 5030.75 5021.25 5029.25 | 5029 5049.5 5028 5040 | 5040.25 5048.5 5032 5044.75
5044.75 5046.5 5036.5 5042.75 | 5043 5055.25 5041.25 5048 | 5048.25 5052.5 5040.75 5043.5 | 5043.25 5050 5039.5 5043.75 | 5043.5 5050.5 5041.75 5045.75
5045.5 5064.75 5028.5 5031 | 5030.75 5057.75 5014.75 5047.75 | 5047.75 5060.25 5040.75 5052.5 | 5052.75 5068.5 5047 5055.75 | 5056 5060.25 5044.5 5051
5051 5057.25 5043 5054.5 | 5054.25 5062.25 5031.5 5039.75 | 5040 5047.75 5038.75 5046.5
"""


def test_a_point_moves_to_a_deeper_wick_only_within_its_own_move():
    # 6 Jan 2022 1h: Swing B's 1 at 23:00 (5020.75) moved past the 02:00 rise (5049.50) to a 10:00
    # wick (5014.75) and dragged the points before it along: the whole night became two points.
    rows = [[float(x) for x in r.split()] for r in JAN6_2022_1H.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2022-01-05 18:00", periods=len(rows), freq="60min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert len(zz10) >= 4
    assert zz10.loc["2022-01-05 23:00", "price"] == 5020.75
    assert _closed_past_held(zz10, df["close"]) == []

# real /ES 20m, Globex 5 Jan 2022 18:00 ET on
JAN6_2022_20M = """
5044.75 5047 5034.5 5042 | 5042 5050 5041.5 5048.25 | 5048.25 5051.75 5046.75 5051 | 5050.75 5055.75 5050.25 5053.75 | 5053.75 5055.75 5049 5049.5
5049.25 5052 5044.5 5051 | 5051 5052.5 5041.75 5048.25 | 5048 5055.75 5047.5 5051 | 5051 5054 5049.25 5051 | 5051 5051.5 5043.75 5047.75
5048 5048.25 5042.25 5045 | 5044.75 5046.25 5040.75 5046.25 | 5046.25 5047 5039 5040.5 | 5040.5 5043.75 5039.5 5042.5 | 5042.25 5042.25 5026.25 5026.75
5027 5028.75 5026 5026.5 | 5026.5 5028 5026 5026.5 | 5026.5 5026.5 5020.75 5022 | 5022 5026.5 5020.75 5026 | 5026 5029.5 5024.5 5027.75
5027.75 5029 5024.25 5027.5 | 5027.5 5028.25 5021.5 5022.25 | 5022 5030 5021.25 5029.5 | 5029.5 5030.75 5027 5029.25 | 5029 5039.5 5028 5039
5039 5048.5 5039 5048.5 | 5048.75 5049.5 5039.25 5040 | 5040.25 5048.5 5038.5 5044 | 5043.75 5045 5032 5035.5 | 5035.75 5047 5034.25 5044.75
5044.75 5046.25 5037.25 5044.5 | 5044.5 5046.5 5037.25 5040 | 5040 5043.25 5036.5 5042.75 | 5043 5048.25 5041.25 5046.25 | 5046.5 5054.25 5046.25 5054.25
5054.25 5055.25 5046 5048 | 5048.25 5052.5 5045.5 5047.25 | 5047.25 5048.25 5043.25 5044 | 5043.75 5047 5040.75 5043.5 | 5043.25 5050 5043 5047.75
5047.75 5048 5039.5 5044.5 | 5044.25 5044.75 5039.5 5043.75 | 5043.5 5050 5041.75 5049.5 | 5049.25 5050.5 5043.5 5046.25 | 5046 5047.75 5042.25 5045.75
5045.5 5048.5 5042.75 5046 | 5046.25 5060.75 5038 5060 | 5060 5064.75 5028.5 5031 | 5030.75 5036.5 5014.75 5025 | 5025 5053.25 5024.25 5050
5050.25 5057.75 5043.5 5047.75 | 5047.75 5060.25 5041.25 5051 | 5051.25 5052.5 5040.75 5045.75 | 5045.75 5054.25 5041 5052.5 | 5052.75 5057.75 5047 5051.75
5051.75 5062 5049.5 5058.5 | 5058.5 5068.5 5055.5 5055.75 | 5056 5060.25 5051.25 5056 | 5056 5057.25 5044.5 5047.25 | 5047 5052 5045 5051
5051 5056.75 5043 5046.5 | 5046.5 5052.75 5043.75 5051.5 | 5051.75 5057.25 5048 5054.5 | 5054.25 5062.25 5046.25 5048 | 5048 5051.5 5039 5041.75
5041.75 5045 5031.5 5039.75 | 5040 5046.5 5038.75 5044.75 | 5044.5 5046.25 5042.75 5043.25 | 5043.5 5047.75 5043.25 5046.5
"""

# real /ES 30m, Globex 5 Jan 2022 18:00 ET on
JAN6_2022_30M = """
5044.75 5048.25 5034.5 5048.25 | 5048.25 5051.75 5045.75 5051 | 5050.75 5055.75 5050.25 5053.75 | 5054 5055.75 5044.5 5051 | 5051 5052.5 5041.75 5049.75
5049.75 5055.75 5047.5 5051 | 5051 5051.5 5042.25 5043 | 5043 5046.5 5040.75 5046.25 | 5046.25 5047 5039 5042.75 | 5042.5 5043.75 5026.25 5026.75
5027 5028.75 5026 5026.75 | 5026.75 5027 5020.75 5022 | 5022 5029.5 5020.75 5029.5 | 5029.25 5029.25 5024.25 5027.5 | 5027.5 5028.25 5021.25 5025.75
5026 5030.75 5025.25 5029.25 | 5029 5046.75 5028 5046.25 | 5046.5 5049.5 5039.25 5040 | 5040.25 5048.5 5033 5036.5 | 5036.5 5047 5032 5044.75
5044.75 5046.5 5037.25 5041 | 5041 5043.25 5036.5 5042.75 | 5043 5051.25 5041.25 5049.75 | 5050 5055.25 5046 5048 | 5048.25 5052.5 5043.5 5045
5045 5048.25 5040.75 5043.5 | 5043.25 5050 5039.5 5040.75 | 5040.75 5046.25 5039.5 5043.75 | 5043.5 5050.5 5041.75 5048 | 5048.25 5049 5042.25 5045.75
5045.5 5048.75 5038.75 5039.75 | 5040 5064.75 5028.5 5031 | 5030.75 5047.5 5014.75 5037 | 5037 5057.75 5037 5047.75 | 5047.75 5060.25 5041.25 5046.25
5046.5 5054.25 5040.75 5052.5 | 5052.75 5057.75 5047 5056.5 | 5056.5 5068.5 5053.25 5055.75 | 5056 5060.25 5045.75 5046.5 | 5046.75 5052 5044.5 5051
5051 5056.75 5043 5047.75 | 5047.75 5057.25 5046 5054.5 | 5054.25 5062.25 5043.75 5049.75 | 5049.75 5051.5 5031.5 5039.75 | 5040 5046.5 5038.75 5045.25
5045.5 5047.75 5042.75 5046.5
"""


def _jan6(rows, start, freq):
    rows = [[float(x) for x in r.split()] for r in rows.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=pd.date_range(start, periods=len(rows), freq=freq))
    return calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])


def test_a_3_leg_turn_on_a_candle_its_neighbour_holds_moves_beside_it():
    # 6 Jan 2022 30m: point 4's candle (03:30) also made the next high; the turn was dropped and
    # the 10 pt drop 04:00 5046.50 -> 04:30 5036.50 vanished (2026-12-13).
    zz10, zz3 = _jan6(JAN6_2022_30M, "2022-01-05 18:00", "30min")
    pts = set(zip(zz3.index, zz3["price"]))
    assert (pd.Timestamp("2022-01-06 04:00"), 5046.5) in pts and (pd.Timestamp("2022-01-06 04:30"), 5036.5) in pts
    # ... and the swing's valid forming high keeps its number when its own candle breaks the swing
    assert zz10.loc["2022-01-06 09:30", "label"] == "5"


def test_a_pullback_beside_a_wide_candle_stays_when_it_does_not_extend_the_move():
    # 6 Jan 2022 20m: 22:20 made the low after vi and a high under vi; the whole 7.5 pt pullback
    # was dropped. It is a lower high, a real turn: low 22:20, high 22:40.
    _, zz3 = _jan6(JAN6_2022_20M, "2022-01-05 18:00", "20min")
    pts = set(zip(zz3.index, zz3["price"]))
    assert (pd.Timestamp("2022-01-05 22:20"), 5039.5) in pts and (pd.Timestamp("2022-01-05 22:40"), 5042.25) in pts
