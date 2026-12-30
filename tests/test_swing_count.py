"""Sir's swing-count rules (email 2026-11-12), case by case from his diagrams."""
import numpy as np
import pandas as pd
import pytest

from src.analysis.swing_count import _Pt, calc_fine_swings, calc_swing_count, count_swings, current_swing_stretch, fine_letter, roman, swing_name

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


class TestMarketStructure:
    """Sir, 30 Dec 2026: every high is read against the last BIG (10 Leg) high, by the close."""

    @staticmethod
    def _run(points, close=None, big=None):
        """points: (candle, H/L, price); the other candles sit at 100. close: {candle: close}, else the point's price."""
        from src.analysis.swing_count import market_structure
        high, low, c = np.full(20, 100.5), np.full(20, 99.5), np.full(20, 100.0)
        for i, k, p in points + (big or []):
            (high if k == "H" else low)[i] = p
            c[i] = (close or {}).get(i, p)
        return market_structure(points, big or points, high, low, c)

    def test_big_points_against_the_big_point_before(self):
        pts = [(1, "L", 90.), (3, "H", 110.), (5, "L", 95.), (7, "H", 115.), (9, "L", 93.), (11, "H", 112.), (13, "L", 89.)]
        assert self._run(pts) == ["L", "H", "HL", "HH", "LL", "LH", "LL"]

    def test_small_high_over_the_small_one_but_under_the_big_one_is_lh(self):
        # 30 May 2019: 3,077 is over the small 3,072.25 and under the big 3,079.50.
        big = [(1, "L", 3060.), (3, "H", 3079.5)]
        assert self._run([(6, "H", 3072.25), (9, "H", 3077.)], big=big) == ["LH", "LH"]

    def test_only_a_wick_past_the_big_point_does_not_break_it(self):
        big = [(1, "L", 90.), (3, "H", 110.)]
        assert self._run([(6, "H", 112.), (9, "L", 88.)], close={6: 109., 9: 91.}, big=big) == ["LH", "HL"]

    def test_a_close_past_it_on_the_candle_beside_the_point_counts(self):
        from src.analysis.swing_count import market_structure
        high = np.array([100, 110, 100, 111.5, 112, 100.])
        close = np.array([99, 109, 99, 111, 109, 99.])
        big = [(1, "H", 110.), (4, "H", 112.)]
        assert market_structure(big, big, high, high - 3, close) == ["H", "HH"]

    def test_a_wick_past_it_is_a_break_once_a_close_follows_before_the_last_low_breaks(self):
        # 24 Mar 2022 1m: 4,833.25 at 9:52 was a wick over 4,831.25 (close 4,826.75); 9:55 closed at 4,831.50 with
        # the low of 4,822.75 unbroken, so it is a higher high (sir, 2026-12-30).
        from src.analysis.swing_count import market_structure
        big = [(1, "H", 4831.25), (2, "L", 4822.75), (3, "H", 4833.25), (4, "L", 4824.75), (7, "H", 4839.5)]
        high = np.array([4825, 4831.25, 4826, 4833.25, 4829.25, 4831.5, 4832.25, 4839.5])
        low = np.array([4820, 4824.25, 4822.75, 4826.25, 4824.75, 4827.25, 4829.5, 4835.75])
        close = np.array([4824, 4829, 4825.75, 4826.75, 4829, 4830, 4831.5, 4838.])
        assert market_structure(big, big, high, low, close) == ["H", "L", "HH", "HL", "HH"]
        broke = low.copy()
        broke[5] = 4822.                                   # the last low went first: the wick was the reversal
        assert market_structure(big, big, high, broke, close)[2] == "LH"
        assert market_structure(big[:4], big[:4], high[:6], low[:6], close[:6])[2] == "LH"     # not yet known
        flip = lambda a: 10000 - a                         # the same for a low
        down = [(i, "L" if k == "H" else "H", 10000 - q) for i, k, q in big]
        assert market_structure(down, down, flip(low), flip(high), flip(close))[2] == "LL"

    def test_equal_and_before_any_big_point(self):
        big = [(5, "H", 110.), (9, "H", 110.)]
        assert self._run(big) == ["H", "EH"]
        assert self._run([(1, "H", 104.), (3, "H", 106.)], big=big) == ["H", "HH"]

    def test_a_close_over_the_high_the_lower_low_fell_from_is_hh(self):
        # 29 Sep 2021 1m: big 4,709, big low 4,692 fell from the small high 4,700.50; 4,706 took that high (sir: CHoCH).
        big = [(1, "L", 4698.75), (3, "H", 4709.), (7, "L", 4692.)]
        pts = [(4, "L", 4696.), (5, "H", 4700.5), (9, "H", 4706.), (10, "L", 4702.75), (11, "H", 4705.), (12, "H", 4715.75)]
        assert self._run(pts, big=big) == ["LL", "LH", "HH", "HL", "LH", "HH"]
        assert self._run(pts[:3], close={9: 4700.25}, big=big)[-1] == "LH"            # only a wick past it

    def test_a_close_under_the_low_the_higher_high_rose_from_is_ll(self):
        big = [(1, "H", 110.), (3, "L", 95.), (7, "H", 120.)]
        assert self._run([(4, "H", 108.), (5, "L", 104.), (9, "L", 101.)], big=big) == ["LH", "HL", "LL"]

    def test_the_high_before_a_higher_low_is_no_change_of_character(self):
        big = [(1, "L", 90.), (3, "H", 110.), (7, "L", 95.)]
        assert self._run([(5, "H", 102.), (9, "H", 105.)], big=big) == ["LH", "LH"]

    def test_equal_to_the_big_high_stays_eh_when_only_a_wick_took_the_lower_one(self):
        big = [(1, "L", 90.), (3, "H", 110.), (7, "L", 85.)]
        assert self._run([(5, "H", 102.), (9, "H", 110.)], close={9: 101.}, big=big) == ["LH", "EH"]

    def test_the_finest_level_reads_the_3_leg_high_before_the_low(self):
        from src.analysis.swing_count import market_structure
        big = [(1, "L", 90.), (2, "H", 110.), (6, "L", 85.)]
        high, low = np.full(12, 80.), np.full(12, 120.)
        high[8], low[6] = 104., 85.
        close = np.where(low == 85., 85., high)
        args = ([(8, "H", 104.)], big, high, low, close)
        assert market_structure(*args) == ["LH"]
        assert market_structure(*args, coarser=[(4, "H", 100.)]) == ["HH"]

    def test_the_real_count_reads_small_points_against_10_leg(self):
        df = _es_like(7, 600)
        zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
        seen = 0
        for t, r in zz3.iterrows():
            before = zz10[zz10.index < t]
            ref = before[before["type"] == r["type"]]
            # after a LL (a high) or HH (a low) the change of character counts, tested above
            if len(ref) and before["structure"].iloc[-1] in ("LL", "HH"):
                continue
            if len(ref) and (r["price"] < ref["price"].iloc[-1]) == (r["type"] == "H"):
                seen += 1
                assert r["structure"] in ("LH", "HL", "EH", "EL")
        assert seen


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
    # Sir, 2026-12-13 (phone): a bounce of five or more waves one way is ONE 3 Leg line; its waves show as 1 Leg.
    zz1 = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3)
    inside = lambda z: z[(z.index > zz10.index[1]) & (z.index < zz10.index[2])]
    assert len(inside(zz3)) <= 2 and len(inside(zz3)) + len(inside(zz1)) >= 6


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
    # Sir, 2026-12-13 (phone): a bounce of five or more waves one way is ONE 3 Leg line; its waves show as 1 Leg.
    zz1 = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3)
    assert len(zz3) + len(zz1) > 6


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
    # Sir, 2026-12-13 (phone): a bounce of five or more waves one way is ONE 3 Leg line; its waves show as 1 Leg.
    zz1 = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3)
    assert sum(1 for t in list(zz3.index) + list(zz1.index) if t < zz10.index[1]) > 0   # the turns inside that first fall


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


def _turns_shown(rows, start, freq, zz10, zz3):
    """(time, price) of every 3 Leg and 1 Leg point the chart shows."""
    rows = [[float(x) for x in r.split()] for r in rows.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=pd.date_range(start, periods=len(rows), freq=freq))
    zz1 = calc_fine_swings(df["open"], df["high"], df["low"], df["close"], zz10, zz3)
    return set(zip(zz3.index, zz3["price"])) | set(zip(zz1.index, zz1["price"]))


def _jan6(rows, start, freq):
    rows = [[float(x) for x in r.split()] for r in rows.replace("\n", "|").split("|") if r.strip()]
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=pd.date_range(start, periods=len(rows), freq=freq))
    return calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])


def test_a_3_leg_turn_on_a_candle_its_neighbour_holds_moves_beside_it():
    # 6 Jan 2022 30m: point 4's candle (03:30) also made the next high; the turn was dropped and
    # the 10 pt drop 04:00 5046.50 -> 04:30 5036.50 vanished (2026-12-13).
    zz10, zz3 = _jan6(JAN6_2022_30M, "2022-01-05 18:00", "30min")
    # Sir, 2026-12-13 (phone): a bounce of five or more waves one way is ONE 3 Leg line; its waves show as 1 Leg.
    pts = _turns_shown(JAN6_2022_30M, "2022-01-05 18:00", "30min", zz10, zz3)
    assert (pd.Timestamp("2022-01-06 04:00"), 5046.5) in pts and (pd.Timestamp("2022-01-06 04:30"), 5036.5) in pts
    # ... and the swing's valid forming high keeps its number when its own candle breaks the swing
    assert zz10.loc["2022-01-06 09:30", "label"] == "5"


def test_a_pullback_beside_a_wide_candle_stays_when_it_does_not_extend_the_move():
    # 6 Jan 2022 20m: 22:20 made the low after vi and a high under vi; the whole 7.5 pt pullback
    # was dropped. It is a lower high, a real turn: low 22:20, high 22:40.
    zz10, zz3 = _jan6(JAN6_2022_20M, "2022-01-05 18:00", "20min")
    # Sir, 2026-12-13 (phone): a bounce of five or more waves one way is ONE 3 Leg line; its waves show as 1 Leg.
    pts = _turns_shown(JAN6_2022_20M, "2022-01-05 18:00", "20min", zz10, zz3)
    assert (pd.Timestamp("2022-01-05 22:20"), 5039.5) in pts and (pd.Timestamp("2022-01-05 22:40"), 5042.25) in pts


# ---- 31-date check, 6 Jan 2022 (2026-12-13): three placement fixes ----------------------------------

def _bars(rows, start="2022-01-06 11:16", freq="1min"):
    df = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=pd.date_range(start, periods=len(rows), freq=freq))
    return df


def test_a_turn_on_the_points_own_candle_moves_on_with_its_partner_not_dropped():
    # 6 Jan 2022 1m: 10 Leg 1 high at 11:16 (5060.25); its own candle fell to 5050.75, 11:17 bounced to
    # 5055.75 and 11:18 closed under it. The low had no room beside it before the high and both went:
    # the 5 pt bounce had no point at any level. One point per candle: low 11:17, high 11:18.
    from src.analysis.swing_count import _fit_turns
    df = _bars([[5058.75, 5060.25, 5050.75, 5054.75], [5054.5, 5055.75, 5052.75, 5055.0], [5055.0, 5055.75, 5050.75, 5051.5],
                [5051.5, 5054.0, 5050.25, 5051.0], [5051.25, 5051.5, 5046.25, 5049.0]])
    t = df.index
    majors = pd.DataFrame({"type": ["H", "L"], "price": [5060.25, 5046.25]}, index=t[[0, 4]])
    minors = pd.DataFrame({"type": ["L", "H"], "price": [5050.75, 5055.75]}, index=t[[0, 1]])
    pts = [(p[0], p[1], p[2]) for p in _fit_turns(majors, minors, df["high"], df["low"], 0.0005) if not p[3]]
    assert pts == [(t[1], "L", 5052.75), (t[2], "H", 5055.75)]


def test_the_newest_3_leg_point_must_be_a_3_leg_move():
    # 6 Jan 2022 2m: the chart's last 3 Leg "i" was 1.50 pts under 10 Leg 4 (3 Leg size 2.52).
    from src.analysis.swing_count import _fit_turns
    df = _bars([[5046.75, 5047.75, 5045.75, 5046.5], [5046.5, 5047.0, 5046.25, 5047.0], [5047.25, 5047.5, 5046.5, 5046.5]],
               start="2022-01-06 16:54", freq="2min")
    majors = pd.DataFrame({"type": ["H"], "price": [5047.75]}, index=df.index[[0]])
    minors = pd.DataFrame({"type": ["L"], "price": [5046.25]}, index=df.index[[1]])
    assert [p for p in _fit_turns(majors, minors, df["high"], df["low"], 0.0005) if not p[3]] == []
    # ... a real 3 Leg move at the chart's end stays
    minors = pd.DataFrame({"type": ["L"], "price": [5044.0]}, index=df.index[[1]])
    df.loc[df.index[1], "low"] = 5044.0
    assert len([p for p in _fit_turns(majors, minors, df["high"], df["low"], 0.0005) if not p[3]]) == 1


def test_a_turn_confirmed_by_the_last_candles_close_is_drawn():
    # 6 Jan 2022 1h RTH: 15:00, the chart's last candle, closed red under the 14:00 green close -- a 3 Leg
    # high at 5062.25 confirmed -- but the open last leg skipped turns on its last candle.
    df = _bars([[5040.0, 5064.75, 5028.5, 5031.0], [5030.75, 5057.75, 5014.75, 5047.75], [5047.75, 5060.25, 5040.75, 5052.5],
                [5052.75, 5068.5, 5047.0, 5055.75], [5056.0, 5060.25, 5044.5, 5051.0], [5051.0, 5057.25, 5043.0, 5054.5],
                [5054.25, 5062.25, 5031.5, 5039.75]], start="2022-01-06 09:00", freq="60min")
    _, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert (pd.Timestamp("2022-01-06 15:00"), "H", 5062.25) in set(zip(zz3.index, zz3["type"], zz3["price"]))


def test_an_odd_point_stands_when_the_close_back_comes_after_the_pullback_low():
    # 6 Jan 2022 2m: after 4 (14:06), 14:46 made 5056.25 and closed 5053.50 over 3 (5052.50); the pullback
    # low came at 14:48 and the close back under 14:46's own close at 14:52 -- 1 "stands once a candle closes
    # below its close". Looking for that close only up to the low's own candle lost 5 and 6 (31-date check).
    close = np.array([101, 105, 108, 109, 106, 105, 105, 108, 111, 115, 115.5, 115.2, 114.0, 116, 118, 119, 119.5, 117.0])
    high, low = close + 0.25, close - 0.25
    cands = [_Pt(0, "L", 100.0), _Pt(3, "H", 110.0), _Pt(6, "L", 104.0), _Pt(9, "H", 116.0), _Pt(11, "L", 112.0), _Pt(16, "H", 120.0)]
    high[[3, 9, 16]] = [110.0, 116.0, 120.0]
    low[[0, 6, 11]] = [100.0, 104.0, 112.0]
    high[13] = 116.4                                   # the first candle past the high at 9
    out = count_swings(cands, close, high=high, low=low)
    assert [(d["pos"], d["label"]) for d in out] == [(0, "0"), (3, "1"), (6, "2"), (9, "3"), (11, "4"), (16, "5")]
    # ... a close back that comes only AFTER price went past the high does not count
    close2 = close.copy()
    close2[12] = 115.5
    close2[14] = 114.0
    out2 = count_swings(cands, close2, high=high, low=low)
    assert (9, "3") not in [(d["pos"], d["label"]) for d in out2]


def test_an_odd_point_on_the_moves_top_stands_when_the_close_beyond_comes_after_a_pullback():
    # 6 Jan 2022 2m: after 4 (14:06 5043.00) the top 14:10 5056.75 took out 3 (5052.50) by a wick; the
    # pullback 14:22 5043.75 held 4; 14:46 closed 5053.50 above 3 before price went past 14:10. Moved onto
    # its real extreme, 5 sat at 14:10 and 6 at 14:22 -- then the recount dropped both (the close above 3
    # came after the pullback) and the 13 and 18 pt moves vanished. 5 stands at the top, 6 at the pullback.
    close = np.array([101, 104, 107, 108, 106, 105, 105, 107, 108, 109, 108, 107, 107, 108, 110, 111, 111, 109, 112, 116, 117, 116.0])
    high, low = close + 0.25, close - 0.25
    cands = [_Pt(0, "L", 100.0), _Pt(3, "H", 110.0), _Pt(6, "L", 104.0), _Pt(9, "H", 113.0), _Pt(12, "L", 106.0), _Pt(20, "H", 118.0)]
    for p in cands:
        (high if p.kind == "H" else low)[p.pos] = p.price
    out = count_swings(cands, close, high=high, low=low)
    assert [(d["pos"], d["label"]) for d in out] == [(0, "0"), (3, "1"), (6, "2"), (9, "3"), (12, "4"), (20, "5")]
    # ... not when the close above 3 comes only after price went past the top (that is the next push)
    close2 = close.copy()
    close2[[14, 15, 16, 17]] = [109.0, 109.5, 109.0, 108.5]
    high2 = high.copy()
    high2[18] = 113.5
    assert (9, "3") not in [(d["pos"], d["label"]) for d in count_swings(cands, close2, high=high2, low=low)]
    # ... nor when a close went through the held low (0 at 100) before that close: the swing broke first
    close3 = close.copy()
    close3[13] = 99.5
    low3 = low.copy()
    low3[13] = 99.25
    out3 = count_swings(cands, close3, high=high, low=low3)
    assert (9, "3") not in [(d["pos"], d["label"]) for d in out3]


def test_turns_after_a_shared_candle_shift_on_one_by_one_when_each_next_candle_is_taken():
    # 5 Jan 2022 35m: 10 Leg 2's candle (20:15) also made the next low; 20:50 made a high, 21:25 a low, 22:00 a
    # high -- every next candle taken. Moving one step left 20:50/21:25 (5.75 and 4 pts) with no point.
    from src.analysis.swing_count import _fit_turns
    df = _bars([[5131.25, 5134.0, 5122.25, 5123.75], [5124.0, 5128.0, 5123.5, 5126.5], [5126.5, 5127.0, 5124.0, 5126.5],
                [5126.5, 5127.5, 5124.0, 5125.25], [5125.25, 5127.0, 5125.0, 5126.0], [5126.0, 5126.5, 5124.0, 5125.25],
                [5125.25, 5126.0, 5119.25, 5122.75]], start="2022-01-04 20:15", freq="35min")
    t = df.index
    majors = pd.DataFrame({"type": ["H", "L"], "price": [5134.0, 5119.25]}, index=t[[0, 6]])
    minors = pd.DataFrame({"type": ["L", "H", "L", "H"], "price": [5122.25, 5128.0, 5124.0, 5127.5]}, index=t[[0, 1, 2, 3]])
    pts = [(p[0], p[1]) for p in _fit_turns(majors, minors, df["high"], df["low"], 0.0005) if not p[3]]
    assert [k for _, k in pts] == ["L", "H", "L", "H"] and len({tt for tt, _ in pts}) == 4


def test_a_low_moved_past_a_wide_candle_must_still_be_below_the_high():
    # 14-15 Feb 2022 4h RTH: 14 Feb 13:00 made the high 4772.75 and then the low 4709.75 and closed between;
    # the low was moved to the next candle (15 Feb 09:00, low 4788.75) -- a "low" 16 pts ABOVE the high,
    # drawn as 0 4772.75 -> 1 4788.75 in a falling swing. A low above the high is no turn (31-date check).
    df = pd.DataFrame([[4755.75, 4771.5, 4730.25, 4765.5], [4765.75, 4772.75, 4709.75, 4747.5],
                       [4794.25, 4817.0, 4788.75, 4795.75], [4795.5, 4819.5, 4794.25, 4817.25]],
                      columns=["open", "high", "low", "close"],
                      index=pd.to_datetime(["2022-02-14 09:00", "2022-02-14 13:00", "2022-02-15 09:00", "2022-02-15 13:00"]))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    pts = list(zip(zz10["type"], zz10["price"]))
    for (k1, p1), (k2, p2) in zip(pts, pts[1:]):
        assert (p2 < p1) if k2 == "L" else (p2 > p1), pts
    assert 4709.75 in zz10["price"].tolist(), pts


def test_a_close_through_the_held_level_at_the_charts_end_starts_the_next_swing():
    # 14-15 Feb 2022 4h RTH: falling 0 4771.50 -> 1 4709.75, then 15 Feb closed 4795.75 and 4817.25 above 0
    # with no red candle to confirm a turn: the chart ended still "falling" 110 pts higher. A close beyond the
    # held level ends the swing; the rise is the next swing's forming 1 (31-date check 2026-12-13).
    df = pd.DataFrame([[4755.75, 4771.5, 4730.25, 4765.5], [4765.75, 4772.75, 4709.75, 4747.5],
                       [4794.25, 4817.0, 4788.75, 4795.75], [4795.5, 4819.5, 4794.25, 4817.25]],
                      columns=["open", "high", "low", "close"],
                      index=pd.to_datetime(["2022-02-14 09:00", "2022-02-14 13:00", "2022-02-15 09:00", "2022-02-15 13:00"]))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    last = zz10.iloc[-1]
    assert (last.name, last["type"], last["price"], last["label"]) == (pd.Timestamp("2022-02-15 13:00"), "H", 4819.5, "1")
    assert 4709.75 in zz10["price"].tolist()


def test_a_point_does_not_move_forward_past_a_deeper_turn_than_the_next_point():
    # 14 Feb 2022 3m RTH (2 days): 9 at 15:33 (4755.75), the pullback's real low 15:45 (4740.75), a wick to
    # 15:48 (4758.75, closed under 9), then 10 drawn at 15:54 (4741.75). Moved onto "its leg's extreme", 9 jumped
    # to 15:48 over the 15:45 low that is lower than 10 -- the 15 pt pullback vanished (31-date check).
    from src.analysis.swing_count import _onto_real_extremes
    hi = np.array([100.5, 104, 110, 106, 104, 111, 105, 104, 120.0])
    lo = np.array([100.0, 101, 107, 103, 101, 104, 103, 102, 115.0])
    cl = (hi + lo) / 2
    big = [{"pos": 0, "kind": "L", "price": 100.0, "label": "8", "seq": 1}, {"pos": 2, "kind": "H", "price": 110.0, "label": "9", "seq": 1},
           {"pos": 6, "kind": "L", "price": 103.0, "label": "10", "seq": 1}, {"pos": 8, "kind": "H", "price": 120.0, "label": "11", "seq": 1}]
    out = _onto_real_extremes(big, hi, lo, cl)
    assert [(p["label"], p["pos"], p["price"]) for p in out] == [("8", 0, 100.0), ("9", 2, 110.0), ("10", 4, 101.0), ("11", 8, 120.0)]


# ---- sir, 13 Dec 2026 (phone): a bounce of five or more waves one way is one 3 Leg line ----

def test_a_bounce_of_five_waves_one_way_is_one_3_leg_line():
    from src.analysis.swing_count import _one_line_bounces
    t = pd.date_range("2022-01-06 13:39", periods=6, freq="1min")
    seq = [(t[0], "L", 100.0, True), (t[1], "H", 105.0, False), (t[2], "L", 102.0, False),
           (t[3], "H", 108.0, False), (t[4], "L", 104.0, False), (t[5], "H", 110.0, True)]
    assert [p[2] for p in _one_line_bounces(seq)] == [100.0, 110.0]
    seq[2] = (t[2], "L", 99.5, False)                      # a lower low inside: not one bounce, nothing changes
    assert [p[2] for p in _one_line_bounces(seq)] == [100.0, 105.0, 99.5, 108.0, 104.0, 110.0]


def test_three_waves_stay_and_a_fall_of_five_is_one_line_too():
    from src.analysis.swing_count import _one_line_bounces
    t = pd.date_range("2022-01-06 13:39", periods=8, freq="1min")
    three = [(t[0], "L", 100.0, True), (t[1], "H", 105.0, False), (t[2], "L", 102.0, False), (t[3], "H", 108.0, True)]
    assert [p[2] for p in _one_line_bounces(three)] == [100.0, 105.0, 102.0, 108.0]
    # 6 Jan 2022 1m, EL 5044.50 up to 5052.50 (xiii ... xx, equal highs and lows): one rising bounce
    px = [("L", 5044.5), ("H", 5049.25), ("L", 5045.75), ("H", 5052.0), ("L", 5045.75), ("H", 5052.0), ("L", 5049.25), ("H", 5052.5)]
    seq = [(t[i], k, p, False) for i, (k, p) in enumerate(px)]
    assert [p[2] for p in _one_line_bounces(seq)] == [5044.5, 5052.5]
    fall = [(tt, "H" if k == "L" else "L", 10000 - p, m) for tt, k, p, m in seq]
    assert [round(10000 - p[2], 2) for p in _one_line_bounces(fall)] == [5044.5, 5052.5]


def test_the_close_beyond_the_last_odd_may_be_on_the_pullbacks_own_candle():
    # 11 Apr 2025 1m (10 -> 11 Apr): 4 at 11:30, the top 11:33 5291.25 over 3 (5287.00) by a wick, the pullback's
    # own candle 11:34 closed 5287.50 above 3, 11:35 closed back under 11:33's close. The check looked for that
    # close only AFTER the pullback candle: 5 and 6 were lost and 5 went to 11:39 (31-date check 2026-12-14).
    close = np.array([101, 104, 107, 108, 106, 105, 105, 107, 108, 109, 110.5, 108, 109.5, 114, 118, 117.0])
    high, low = close + 0.25, close - 0.25
    cands = [_Pt(0, "L", 100.0), _Pt(3, "H", 110.0), _Pt(6, "L", 104.0), _Pt(9, "H", 113.0), _Pt(10, "L", 106.0), _Pt(14, "H", 118.0)]
    for p in cands:
        (high if p.kind == "H" else low)[p.pos] = p.price
    high[13] = 115.0                                   # the first candle past the top at 9
    out = count_swings(cands, close, high=high, low=low)
    assert [(d["pos"], d["label"]) for d in out] == [(0, "0"), (3, "1"), (6, "2"), (9, "3"), (10, "4"), (14, "5")]


APR9_2025_5M_RTH = [[4982.75, 5018.75, 4982.75, 5002.5], [5002.25, 5046.0, 4989.75, 5045.25], [5045.0, 5070.5, 5021.0, 5025.25], [5025.25, 5037.0,
    5006.25, 5035.75], [5036.0, 5060.0, 5029.25, 5053.25], [5053.5, 5063.75, 5041.25, 5048.25], [5048.25, 5087.25, 5047.25, 5069.25], [5069.0,
    5071.25, 5026.25, 5033.75], [5033.5, 5053.5, 5016.0, 5022.75], [5022.5, 5041.25, 5021.75, 5037.25], [5037.0, 5054.0, 5016.25, 5038.75],
    [5038.5, 5044.25, 5020.0, 5039.75], [5040.0, 5067.0, 5034.0, 5060.5], [5060.5, 5061.75, 5033.25, 5038.25], [5038.0, 5040.0, 5024.25, 5026.25],
    [5026.5, 5048.5, 5015.0, 5018.75], [5018.25, 5024.0, 4986.0, 4995.0], [4995.0, 5002.75, 4980.0, 4981.5], [4981.5, 5006.25, 4980.0, 5004.25],
    [5004.25, 5027.75, 4999.5, 5017.5], [5017.75, 5025.75, 5008.5, 5014.5], [5014.25, 5041.25, 5014.25, 5034.25], [5034.25, 5047.5, 5032.0,
    5044.0], [5044.0, 5045.75, 5031.25, 5032.75], [5032.75, 5046.0, 5018.25, 5022.25], [5022.25, 5029.0, 5008.75, 5009.75], [5010.0, 5014.25,
    4997.5, 5002.0], [5001.5, 5040.75, 5001.25, 5026.0], [5026.0, 5033.5, 5015.5, 5018.0], [5018.0, 5020.25, 5002.0, 5009.25], [5009.0, 5016.25,
    4997.0, 5006.25], [5006.0, 5028.75, 5003.5, 5024.75], [5025.25, 5054.5, 5020.75, 5049.0], [5048.75, 5054.75, 5043.75, 5049.75], [5049.75,
    5052.25, 5040.75, 5042.75], [5042.5, 5056.0, 5040.5, 5043.0], [5042.75, 5052.0, 5036.5, 5050.25], [5050.25, 5058.0, 5043.5, 5051.75], [5052.0,
    5052.75, 5041.25, 5048.0], [5047.75, 5059.0, 5042.25, 5058.5], [5059.0, 5068.5, 5049.5, 5065.75], [5065.75, 5076.75, 5060.5, 5062.75],
    [5062.75, 5108.25, 5062.0, 5107.25], [5107.5, 5107.5, 5068.25, 5069.75], [5069.75, 5075.0, 5060.5, 5074.75], [5074.75, 5207.0, 5025.0,
    5179.75], [5180.5, 5295.25, 5125.5, 5288.5], [5289.0, 5388.0, 5283.5, 5292.5], [5293.25, 5376.0, 5283.25, 5372.5], [5372.75, 5420.5, 5324.25,
    5326.75], [5327.0, 5347.5, 5297.0, 5314.75]]


def test_a_point_moved_onto_its_moves_top_is_judged_again_with_every_turn_there():
    # 9 Apr 2025 5m RTH (real candles 09:30-13:40): 3 stood at 12:15 (5054.75) and moved onto the move's top 12:25 (5056.00,
    # a candle that closed low); 4 (12:30) was confirmed by 5's close over 3. Recounted at 12:25's own close, 3 did not
    # "stand" and 3 and 4 vanished -- 3 went to 13:35, 360 pts higher (31-date check 2026-12-14).
    df = pd.DataFrame(APR9_2025_5M_RTH, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2025-04-09 09:30", periods=len(APR9_2025_5M_RTH), freq="5min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert (zz10.loc["2025-04-09 12:25", "label"], zz10.loc["2025-04-09 12:30", "label"]) == ("3", "4")
    assert zz10.loc["2025-04-09 13:35", "label"] == "5"


def test_a_swings_last_odd_that_never_closed_beyond_the_drawn_odd_before_it_starts_the_next_swing():
    # 25 Mar 2025 15m: falling C -- 3 moved onto its real low 14:00 (5810.50); 5 at 14:45 (5809.50) wicked 1 pt under it
    # and closed 5811.75, and no close went under 5810.50 before the swing ended. Judged against the 3 it was moved
    # from it read "5"; against the drawn 3 it never closed beyond: it is the next swing's start (31-date check).
    from src.analysis.swing_count import _last_odd_closed_beyond
    close = np.array([5819.25, 5823.75, 5814.5, 5818.5, 5813.75, 5819.0, 5816.75, 5814.0, 5811.75, 5814.5, 5813.5, 5821.25, 5826.0, 5832.0])
    high = np.array([5820.5, 5828.25, 5824.25, 5819.75, 5818.75, 5819.25, 5822.25, 5818.75, 5815.5, 5818.75, 5817.75, 5822.0, 5828.5, 5832.25])
    low = np.array([5814.5, 5822.0, 5812.75, 5814.25, 5813.25, 5810.5, 5815.25, 5811.75, 5809.5, 5811.25, 5813.25, 5811.25, 5819.5, 5830.25])
    big = [{"pos": 0, "kind": "L", "price": 5814.5, "label": "1", "seq": 3}, {"pos": 1, "kind": "H", "price": 5828.25, "label": "2", "seq": 3},
           {"pos": 5, "kind": "L", "price": 5810.5, "label": "3", "seq": 3}, {"pos": 6, "kind": "H", "price": 5822.25, "label": "4", "seq": 3},
           {"pos": 8, "kind": "L", "price": 5809.5, "label": "5", "seq": 3}, {"pos": 13, "kind": "H", "price": 5832.25, "label": "1", "seq": 4}]
    out = _last_odd_closed_beyond(big, high, low, close)
    assert (out[4]["label"], out[4]["seq"]) == ("0", 4)
    # ... a last odd that did close beyond the drawn odd before it keeps its number
    close2 = close.copy()
    close2[8] = 5810.0
    assert _last_odd_closed_beyond(big, high, low, close2)[4]["label"] == "5"


OCT21_2022_3M_RTH = [[4061.5, 4063.25, 4054.75, 4056.25], [4056.5, 4062.25, 4056.5, 4061.75], [4062.0, 4068.0, 4060.0, 4062.5], [4062.5, 4063.25,
    4054.5, 4056.0], [4056.25, 4061.0, 4054.5, 4060.75], [4060.75, 4065.75, 4060.5, 4064.0], [4064.0, 4071.75, 4063.0, 4063.25], [4063.25, 4069.5,
    4059.25, 4067.75], [4067.75, 4071.5, 4066.5, 4069.5], [4069.5, 4077.0, 4068.75, 4076.5], [4076.5, 4081.5, 4075.75, 4079.5], [4079.5, 4081.0,
    4078.25, 4080.5], [4080.5, 4081.25, 4074.25, 4074.75], [4074.5, 4076.75, 4073.25, 4075.5], [4075.5, 4081.0, 4074.5, 4081.0], [4081.0, 4082.5,
    4078.25, 4081.25], [4081.25, 4082.0, 4078.0, 4078.25], [4078.5, 4078.75, 4073.5, 4073.75], [4073.75, 4076.5, 4073.25, 4073.75], [4073.75,
    4076.25, 4069.25, 4076.0], [4076.25, 4078.25, 4074.75, 4077.75], [4078.0, 4079.5, 4070.5, 4072.75], [4072.75, 4077.0, 4070.25, 4077.0],
    [4077.25, 4078.25, 4075.5, 4076.0], [4076.0, 4082.25, 4076.0, 4081.75], [4082.0, 4082.25, 4075.5, 4077.5], [4077.5, 4079.5, 4074.5, 4077.0],
    [4077.25, 4082.0, 4075.75, 4079.5], [4079.75, 4084.25, 4078.75, 4079.5], [4079.75, 4084.75, 4079.5, 4084.0], [4084.25, 4089.0, 4083.5, 4088.0],
    [4088.0, 4089.5, 4086.0, 4086.5], [4086.5, 4087.75, 4084.5, 4086.25], [4086.25, 4089.0, 4085.75, 4088.75], [4089.0, 4091.5, 4088.0, 4091.25],
    [4091.25, 4092.75, 4090.0, 4092.75], [4092.75, 4095.25, 4091.0, 4094.75], [4094.75, 4096.25, 4094.0, 4094.5], [4094.5, 4096.0, 4087.75,
    4088.5], [4088.5, 4091.25, 4082.75, 4087.25], [4087.25, 4088.5, 4085.5, 4087.25], [4087.25, 4087.5, 4085.0, 4085.75], [4085.75, 4086.25,
    4083.0, 4084.25]]


def test_a_push_whose_pullback_was_closed_through_before_its_close_beyond_is_no_odd_point():
    # 21 Oct 2022 3m, rising: 3 = 12:48 4081.50, pullback 12:57 4073.25, 13:03 wicks to 4082.50 with no close over 3.
    # 13:21 closes 4072.75, under that pullback, BEFORE 13:30 closes over 3: the 13:03 push failed, so 4 is the
    # move's real low 13:15 4069.25. The check looked at the level held before the pullback (31-date check 2026-12-15).
    df = pd.DataFrame(OCT21_2022_3M_RTH, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2022-10-21 12:18", periods=len(OCT21_2022_3M_RTH), freq="3min"))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    # 3 sits on its move's real high, the 13:03 wick
    assert (zz10.loc["2022-10-21 13:03", "label"], zz10.loc["2022-10-21 13:03", "price"]) == ("3", 4082.5)
    assert "2022-10-21 12:57" not in zz10.index.strftime("%Y-%m-%d %H:%M")
    assert (zz10.loc["2022-10-21 13:15", "label"], zz10.loc["2022-10-21 13:15", "price"]) == ("4", 4069.25)
    # and no pullback that still holds the swing has a close through it before the next odd point
    pts = list(zz10.itertuples())
    for a, b in zip(pts, pts[1:]):
        if a.swing == b.swing and a.label.isdigit() and int(a.label) >= 2 and int(a.label) % 2 == 0:
            seg = df["close"].loc[a.Index:b.Index].iloc[1:]
            assert not (seg <= a.price if a.type == "L" else seg > a.price).any(), a.label


def _real(rows):
    return pd.DataFrame([r[1:] for r in rows], columns=["open", "high", "low", "close"], index=pd.to_datetime([r[0] for r in rows]))


MAY16_2023_15M_RTH = [['2023-05-16 09:30', 4413.75, 4422.75, 4411.25, 4421.75], ['2023-05-16 09:45', 4421.75, 4423.5, 4408.0, 4411.0],
    ['2023-05-16 10:00', 4411.25, 4416.25, 4401.75, 4403.5], ['2023-05-16 10:15', 4403.25, 4413.75, 4402.25, 4413.25], ['2023-05-16 10:30',
    4413.25, 4416.25, 4404.5, 4409.5], ['2023-05-16 10:45', 4409.75, 4414.0, 4407.25, 4409.75], ['2023-05-16 11:00', 4409.5, 4412.5, 4408.5,
    4409.5], ['2023-05-16 11:15', 4409.5, 4414.25, 4407.0, 4414.25], ['2023-05-16 11:30', 4414.0, 4414.75, 4405.0, 4408.75], ['2023-05-16 11:45',
    4408.75, 4415.75, 4407.75, 4414.0], ['2023-05-16 12:00', 4414.25, 4415.25, 4412.25, 4414.5], ['2023-05-16 12:15', 4414.5, 4415.5, 4410.5,
    4413.75], ['2023-05-16 12:30', 4413.75, 4418.5, 4411.25, 4416.25], ['2023-05-16 12:45', 4416.25, 4417.0, 4410.75, 4415.75],
    ['2023-05-16 13:00', 4415.75, 4416.5, 4413.25, 4415.0], ['2023-05-16 13:15', 4415.0, 4415.75, 4409.5, 4410.5], ['2023-05-16 13:30', 4410.75,
    4412.5, 4408.75, 4409.25], ['2023-05-16 13:45', 4409.25, 4414.5, 4408.5, 4413.75], ['2023-05-16 14:00', 4413.75, 4414.75, 4406.75, 4408.75],
    ['2023-05-16 14:15', 4408.5, 4410.25, 4406.75, 4407.75], ['2023-05-16 14:30', 4407.75, 4410.75, 4405.0, 4410.25], ['2023-05-16 14:45', 4410.0,
    4413.5, 4409.75, 4412.0], ['2023-05-16 15:00', 4412.0, 4413.75, 4410.5, 4411.5], ['2023-05-16 15:15', 4411.5, 4413.5, 4408.75, 4412.0],
    ['2023-05-16 15:30', 4412.0, 4413.0, 4408.0, 4408.75], ['2023-05-16 15:45', 4408.75, 4408.75, 4397.25, 4397.75], ['2023-05-17 09:30', 4418.5,
    4419.0, 4411.5, 4414.25], ['2023-05-17 09:45', 4414.25, 4415.25, 4400.75, 4402.25], ['2023-05-17 10:00', 4402.25, 4409.5, 4400.5, 4407.25],
    ['2023-05-17 10:15', 4407.25, 4412.25, 4406.25, 4411.75], ['2023-05-17 10:30', 4411.75, 4413.5, 4410.25, 4412.75], ['2023-05-17 10:45',
    4412.75, 4413.75, 4409.75, 4413.5], ['2023-05-17 11:00', 4413.5, 4415.25, 4411.25, 4413.75], ['2023-05-17 11:15', 4414.0, 4423.0, 4406.5,
    4415.5], ['2023-05-17 11:30', 4415.75, 4421.0, 4413.75, 4420.0], ['2023-05-17 11:45', 4420.0, 4422.5, 4418.25, 4420.5], ['2023-05-17 12:00',
    4420.5, 4421.75, 4419.0, 4420.0], ['2023-05-17 12:15', 4420.0, 4423.75, 4418.75, 4423.25], ['2023-05-17 12:30', 4423.5, 4433.25, 4423.5,
    4433.25], ['2023-05-17 12:45', 4433.25, 4441.25, 4432.25, 4439.0], ['2023-05-17 13:00', 4439.25, 4447.25, 4439.25, 4443.25],
    ['2023-05-17 13:15', 4443.5, 4447.75, 4440.75, 4447.0], ['2023-05-17 13:30', 4447.0, 4451.0, 4446.25, 4449.75], ['2023-05-17 13:45', 4450.0,
    4453.75, 4449.5, 4452.5], ['2023-05-17 14:00', 4452.5, 4453.25, 4445.25, 4449.25], ['2023-05-17 14:15', 4449.25, 4450.5, 4446.5, 4447.0],
    ['2023-05-17 14:30', 4447.25, 4448.5, 4442.75, 4443.75], ['2023-05-17 14:45', 4443.75, 4446.5, 4440.0, 4440.5], ['2023-05-17 15:00', 4440.5,
    4448.25, 4439.5, 4446.5], ['2023-05-17 15:15', 4446.5, 4449.25, 4440.25, 4441.75], ['2023-05-17 15:30', 4441.5, 4445.25, 4439.5, 4444.25],
    ['2023-05-17 15:45', 4444.25, 4450.0, 4443.5, 4447.0]]
SEP4_2024_45M_RTH = [['2024-09-03 09:15', 5626.25, 5630.0, 5603.0, 5612.25], ['2024-09-03 10:00', 5612.25, 5612.25, 5581.0, 5582.5],
    ['2024-09-03 11:30', 5584.0, 5584.5, 5573.75, 5581.25], ['2024-09-03 12:15', 5581.5, 5587.25, 5569.0, 5570.5], ['2024-09-03 13:00', 5570.5,
    5580.5, 5566.75, 5569.0], ['2024-09-03 13:45', 5569.0, 5571.0, 5551.0, 5552.25], ['2024-09-03 14:30', 5552.25, 5560.25, 5546.5, 5549.0],
    ['2024-09-03 15:15', 5549.25, 5552.25, 5516.75, 5542.75], ['2024-09-04 09:15', 5522.75, 5546.5, 5520.75, 5545.5], ['2024-09-04 10:00', 5545.5,
    5556.25, 5521.0, 5556.25], ['2024-09-04 10:45', 5556.0, 5565.0, 5541.5, 5542.25], ['2024-09-04 11:30', 5542.0, 5544.5, 5531.25, 5531.75],
    ['2024-09-04 12:15', 5531.75, 5551.5, 5531.75, 5543.75], ['2024-09-04 13:00', 5543.5, 5543.75, 5529.25, 5530.0], ['2024-09-04 13:45', 5530.0,
    5537.5, 5526.25, 5533.75], ['2024-09-04 14:30', 5533.75, 5538.0, 5515.0, 5517.25], ['2024-09-04 15:15', 5517.0, 5540.0, 5516.75, 5528.0]]
JUN3_2024_5M = [['2024-06-03 12:00', 5346.75, 5350.5, 5343.25, 5345.75], ['2024-06-03 12:05', 5345.75, 5346.5, 5340.0, 5342.25],
    ['2024-06-03 12:10', 5342.25, 5345.0, 5329.0, 5330.75], ['2024-06-03 12:15', 5330.75, 5334.25, 5327.75, 5328.0], ['2024-06-03 12:20', 5328.0,
    5329.75, 5322.25, 5325.0], ['2024-06-03 12:25', 5325.0, 5327.5, 5322.5, 5325.25], ['2024-06-03 12:30', 5325.5, 5328.25, 5319.25, 5320.0],
    ['2024-06-03 12:35', 5320.0, 5328.5, 5319.25, 5328.0], ['2024-06-03 12:40', 5328.25, 5329.0, 5324.0, 5325.0], ['2024-06-03 12:45', 5325.0,
    5329.0, 5324.0, 5326.25], ['2024-06-03 12:50', 5326.0, 5326.0, 5318.0, 5324.75], ['2024-06-03 12:55', 5325.0, 5326.5, 5323.0, 5323.75],
    ['2024-06-03 13:00', 5323.75, 5324.5, 5320.25, 5321.25], ['2024-06-03 13:05', 5321.0, 5324.75, 5319.25, 5319.5], ['2024-06-03 13:10', 5319.5,
    5320.0, 5311.75, 5318.0], ['2024-06-03 13:15', 5318.25, 5325.5, 5317.25, 5324.5], ['2024-06-03 13:20', 5324.5, 5328.75, 5324.0, 5326.5],
    ['2024-06-03 13:25', 5326.5, 5332.75, 5325.25, 5332.5], ['2024-06-03 13:30', 5332.5, 5338.0, 5331.5, 5335.0]]


def test_a_lower_low_with_no_green_close_before_the_gap_up_still_is_the_low():
    # 16 May 2023 15m RTH: 15:45 made 4397.25 and closed 4397.75, the day's last candle; the next day gapped up and its
    # first candle was red, so no green close ever confirmed that low. The last low (15:15 4408.75) stayed and the real
    # low had no 10 Leg point: the high after it was counted from the wrong low (31-date check 2026-12-15).
    d = _real(MAY16_2023_15M_RTH)
    zz10, _ = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert zz10.loc["2023-05-16 15:45", "price"] == 4397.25


def test_the_newest_3_leg_point_is_on_the_real_low_after_five_waves_became_one_line():
    # 4 Sep 2024 45m RTH: five waves down became one 3 Leg line ending on 15:15 5516.75, with 14:30 at 5515.00 just before it.
    d = _real(SEP4_2024_45M_RTH)
    _, zz3 = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert zz3["price"].iloc[-1] == d["low"].loc["2024-09-04 11:30":].min() == 5515.0


def test_a_turn_with_no_room_is_not_moved_into_a_fall_that_already_started():
    # 3 Jun 2024 5m: the low on 6's own candle 12:40 and its bounce 12:45 were moved on to 12:50 / 12:55, two red candles
    # inside the fall to 7: no close ever confirmed that low.
    d = _real(JUN3_2024_5M)
    _, zz3 = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert not {"12:50", "12:55"} & {t.strftime("%H:%M") for t in zz3.index}


FEB15_2022_5M = [['2022-02-15 09:00', 4797.75, 4798.75, 4795.0, 4797.5], ['2022-02-15 09:05', 4797.75, 4800.75, 4797.0, 4799.0],
    ['2022-02-15 09:10', 4798.75, 4799.0, 4793.25, 4794.0], ['2022-02-15 09:15', 4794.25, 4797.5, 4791.75, 4797.0], ['2022-02-15 09:20', 4796.75,
    4801.75, 4796.25, 4800.0], ['2022-02-15 09:25', 4800.0, 4800.75, 4792.5, 4794.25], ['2022-02-15 09:30', 4794.25, 4808.25, 4791.5, 4807.75],
    ['2022-02-15 09:35', 4807.5, 4812.75, 4805.25, 4808.5], ['2022-02-15 09:40', 4808.5, 4812.5, 4804.75, 4807.5], ['2022-02-15 09:45', 4807.25,
    4815.0, 4801.25, 4802.0], ['2022-02-15 09:50', 4802.0, 4802.75, 4796.25, 4802.0], ['2022-02-15 09:55', 4802.0, 4802.75, 4794.0, 4797.25],
    ['2022-02-15 10:00', 4797.25, 4802.0, 4792.0, 4796.5], ['2022-02-15 10:05', 4796.5, 4802.0, 4792.75, 4799.0], ['2022-02-15 10:10', 4799.0,
    4799.5, 4792.75, 4797.0], ['2022-02-15 10:15', 4797.0, 4802.75, 4796.5, 4799.25], ['2022-02-15 10:20', 4799.5, 4802.75, 4795.5, 4800.75],
    ['2022-02-15 10:25', 4801.0, 4806.75, 4794.5, 4806.5], ['2022-02-15 10:30', 4806.75, 4807.75, 4803.5, 4805.25], ['2022-02-15 10:35', 4805.5,
    4808.75, 4803.0, 4806.5], ['2022-02-15 10:40', 4806.75, 4812.75, 4806.0, 4812.0], ['2022-02-15 10:45', 4812.25, 4816.0, 4811.25, 4815.25],
    ['2022-02-15 10:50', 4815.5, 4816.25, 4812.5, 4814.5], ['2022-02-15 10:55', 4814.75, 4816.25, 4809.75, 4812.0], ['2022-02-15 11:00', 4812.25,
    4815.25, 4811.0, 4815.0], ['2022-02-15 11:05', 4815.0, 4817.0, 4810.25, 4816.25], ['2022-02-15 11:10', 4816.25, 4816.25, 4811.25, 4812.5],
    ['2022-02-15 11:15', 4812.75, 4814.25, 4810.25, 4810.75], ['2022-02-15 11:20', 4811.0, 4814.0, 4810.25, 4811.25], ['2022-02-15 11:25', 4811.5,
    4811.5, 4804.75, 4806.75], ['2022-02-15 11:30', 4807.0, 4812.75, 4806.75, 4812.5], ['2022-02-15 11:35', 4812.5, 4816.0, 4811.5, 4814.0],
    ['2022-02-15 11:40', 4813.75, 4814.5, 4810.0, 4810.25], ['2022-02-15 11:45', 4810.5, 4813.75, 4809.75, 4810.75], ['2022-02-15 11:50', 4810.75,
    4811.75, 4808.25, 4809.5], ['2022-02-15 11:55', 4809.5, 4814.75, 4809.0, 4813.0], ['2022-02-15 12:00', 4813.25, 4816.25, 4809.25, 4811.25],
    ['2022-02-15 12:05', 4811.25, 4812.5, 4806.75, 4808.0], ['2022-02-15 12:10', 4808.0, 4809.75, 4804.75, 4805.25], ['2022-02-15 12:15', 4805.25,
    4806.0, 4799.0, 4800.5], ['2022-02-15 12:20', 4800.5, 4801.0, 4797.0, 4798.0], ['2022-02-15 12:25', 4798.25, 4801.25, 4795.25, 4800.5],
    ['2022-02-15 12:30', 4800.5, 4802.5, 4796.75, 4797.75], ['2022-02-15 12:35', 4797.75, 4800.75, 4797.75, 4798.75], ['2022-02-15 12:40', 4799.0,
    4800.75, 4796.5, 4798.5], ['2022-02-15 12:45', 4798.25, 4799.25, 4788.75, 4789.25], ['2022-02-15 12:50', 4789.0, 4793.5, 4788.75, 4792.75],
    ['2022-02-15 12:55', 4792.75, 4796.0, 4791.75, 4795.75], ['2022-02-15 13:00', 4795.5, 4799.5, 4794.25, 4798.5], ['2022-02-15 13:05', 4798.5,
    4801.75, 4798.25, 4801.75], ['2022-02-15 13:10', 4801.5, 4802.5, 4799.75, 4801.75], ['2022-02-15 13:15', 4801.75, 4802.0, 4799.0, 4799.75],
    ['2022-02-15 13:20', 4800.0, 4808.5, 4800.0, 4807.5], ['2022-02-15 13:25', 4807.75, 4811.75, 4807.5, 4810.75], ['2022-02-15 13:30', 4811.0,
    4812.75, 4809.75, 4810.25], ['2022-02-15 13:35', 4810.5, 4811.25, 4808.25, 4809.75], ['2022-02-15 13:40', 4809.75, 4811.75, 4808.75, 4810.25],
    ['2022-02-15 13:45', 4810.25, 4812.5, 4809.25, 4812.0], ['2022-02-15 13:50', 4812.0, 4812.75, 4809.75, 4811.0], ['2022-02-15 13:55', 4811.0,
    4812.75, 4810.75, 4811.75], ['2022-02-15 14:00', 4812.0, 4812.75, 4808.75, 4810.25], ['2022-02-15 14:05', 4810.0, 4810.5, 4801.5, 4805.25],
    ['2022-02-15 14:10', 4805.25, 4807.5, 4804.0, 4806.75], ['2022-02-15 14:15', 4806.75, 4811.5, 4804.0, 4810.0], ['2022-02-15 14:20', 4809.75,
    4812.25, 4808.75, 4809.75], ['2022-02-15 14:25', 4809.5, 4811.25, 4808.25, 4810.5], ['2022-02-15 14:30', 4810.25, 4811.75, 4807.0, 4807.5],
    ['2022-02-15 14:35', 4807.5, 4810.5, 4807.5, 4810.0], ['2022-02-15 14:40', 4810.0, 4812.75, 4803.25, 4812.5], ['2022-02-15 14:45', 4812.5,
    4814.25, 4807.25, 4808.5], ['2022-02-15 14:50', 4808.5, 4810.0, 4805.5, 4808.5], ['2022-02-15 14:55', 4808.5, 4811.5, 4807.5, 4810.5],
    ['2022-02-15 15:00', 4810.5, 4815.0, 4809.5, 4814.75], ['2022-02-15 15:05', 4814.75, 4816.5, 4813.5, 4814.25], ['2022-02-15 15:10', 4814.5,
    4815.5, 4812.5, 4814.0], ['2022-02-15 15:15', 4814.0, 4815.0, 4811.0, 4814.75], ['2022-02-15 15:20', 4814.75, 4815.75, 4809.25, 4811.75],
    ['2022-02-15 15:25', 4811.75, 4812.75, 4809.75, 4812.75], ['2022-02-15 15:30', 4812.5, 4812.75, 4801.5, 4803.0], ['2022-02-15 15:35', 4803.0,
    4807.25, 4796.75, 4799.5], ['2022-02-15 15:40', 4799.25, 4806.25, 4795.0, 4805.5], ['2022-02-15 15:45', 4805.5, 4808.5, 4799.0, 4805.25],
    ['2022-02-15 15:50', 4805.0, 4819.5, 4805.0, 4812.75], ['2022-02-15 15:55', 4812.75, 4819.25, 4808.75, 4817.25], ['2022-02-15 16:00', 4817.25,
    4817.5, 4808.75, 4809.75], ['2022-02-15 16:05', 4809.75, 4810.25, 4806.0, 4806.75], ['2022-02-15 16:10', 4806.75, 4809.5, 4805.0, 4808.25],
    ['2022-02-15 16:15', 4808.0, 4810.75, 4807.25, 4810.5], ['2022-02-15 16:20', 4810.25, 4812.25, 4809.75, 4811.75], ['2022-02-15 16:25', 4811.75,
    4813.5, 4811.75, 4813.0], ['2022-02-15 16:30', 4813.25, 4814.0, 4812.5, 4813.25], ['2022-02-15 16:35', 4813.5, 4814.0, 4812.25, 4812.5],
    ['2022-02-15 16:40', 4812.75, 4813.25, 4809.75, 4810.25], ['2022-02-15 16:45', 4810.0, 4810.75, 4806.75, 4806.75], ['2022-02-15 16:50',
    4807.25, 4810.5, 4807.0, 4810.0], ['2022-02-15 16:55', 4809.75, 4812.0, 4808.5, 4809.75]]
FEB24_2022_35M = [['2022-02-23 17:55', 4568.25, 4576.5, 4561.5, 4568.0], ['2022-02-23 18:30', 4567.75, 4577.25, 4567.0, 4569.25],
    ['2022-02-23 19:05', 4569.5, 4573.5, 4551.25, 4555.5], ['2022-02-23 19:40', 4555.75, 4559.25, 4543.25, 4547.25], ['2022-02-23 20:15', 4547.25,
    4552.75, 4536.25, 4549.5], ['2022-02-23 20:50', 4549.5, 4562.25, 4546.5, 4551.0], ['2022-02-23 21:25', 4551.0, 4551.5, 4532.75, 4534.75],
    ['2022-02-23 22:00', 4534.5, 4537.5, 4479.0, 4483.25], ['2022-02-23 22:35', 4483.25, 4497.5, 4469.25, 4487.5], ['2022-02-23 23:10', 4487.25,
    4492.5, 4471.5, 4485.0], ['2022-02-23 23:45', 4485.25, 4497.75, 4483.5, 4492.5], ['2022-02-24 00:20', 4492.5, 4497.75, 4478.25, 4490.25],
    ['2022-02-24 00:55', 4490.25, 4492.5, 4484.25, 4485.75], ['2022-02-24 01:00', 4486.0, 4502.75, 4484.25, 4486.0], ['2022-02-24 01:35', 4485.75,
    4488.75, 4463.0, 4477.5], ['2022-02-24 02:10', 4477.25, 4477.25, 4454.5, 4474.25], ['2022-02-24 02:45', 4474.25, 4494.5, 4466.25, 4492.5],
    ['2022-02-24 03:20', 4492.75, 4501.0, 4484.0, 4490.0], ['2022-02-24 03:55', 4490.0, 4516.75, 4489.25, 4501.75], ['2022-02-24 04:30', 4502.0,
    4506.75, 4486.75, 4491.5], ['2022-02-24 05:05', 4491.5, 4502.5, 4478.0, 4491.75], ['2022-02-24 05:40', 4492.0, 4498.25, 4470.0, 4476.25],
    ['2022-02-24 06:15', 4476.25, 4487.0, 4463.0, 4482.25], ['2022-02-24 06:50', 4482.5, 4490.5, 4469.5, 4473.0], ['2022-02-24 07:25', 4472.75,
    4474.5, 4463.0, 4472.25], ['2022-02-24 08:00', 4472.25, 4475.75, 4455.75, 4464.75], ['2022-02-24 08:35', 4464.5, 4485.5, 4462.25, 4480.0],
    ['2022-02-24 09:10', 4480.0, 4496.75, 4461.5, 4482.75], ['2022-02-24 09:45', 4482.75, 4527.75, 4477.0, 4527.75], ['2022-02-24 10:20', 4527.75,
    4536.25, 4498.75, 4528.0], ['2022-02-24 10:55', 4528.25, 4549.75, 4517.25, 4532.25], ['2022-02-24 11:30', 4532.0, 4542.75, 4515.75, 4541.0],
    ['2022-02-24 12:05', 4541.25, 4542.25, 4508.0, 4528.0], ['2022-02-24 12:40', 4527.75, 4534.5, 4512.0, 4533.0], ['2022-02-24 13:15', 4533.25,
    4565.5, 4519.25, 4563.75], ['2022-02-24 13:50', 4564.0, 4569.5, 4533.25, 4558.0], ['2022-02-24 14:25', 4558.25, 4592.75, 4554.25, 4588.5],
    ['2022-02-24 15:00', 4588.5, 4620.75, 4584.5, 4620.75], ['2022-02-24 15:35', 4620.75, 4642.75, 4614.5, 4625.25], ['2022-02-24 16:10', 4625.5,
    4627.0, 4615.25, 4619.25], ['2022-02-24 16:45', 4619.5, 4633.5, 4619.5, 4622.0]]
MAY16_2023_5M_RTH = [['2023-05-16 10:00', 4411.25, 4412.25, 4408.75, 4411.75], ['2023-05-16 10:05', 4411.5, 4416.25, 4408.25, 4409.5],
    ['2023-05-16 10:10', 4409.5, 4410.0, 4401.75, 4403.5], ['2023-05-16 10:15', 4403.25, 4408.5, 4402.25, 4408.25], ['2023-05-16 10:20', 4408.25,
    4409.0, 4405.25, 4407.0], ['2023-05-16 10:25', 4406.75, 4413.75, 4406.25, 4413.25], ['2023-05-16 10:30', 4413.25, 4416.25, 4408.25, 4409.75],
    ['2023-05-16 10:35', 4409.5, 4409.75, 4405.75, 4406.5], ['2023-05-16 10:40', 4406.5, 4410.25, 4404.5, 4409.5], ['2023-05-16 10:45', 4409.75,
    4411.75, 4408.0, 4410.0], ['2023-05-16 10:50', 4410.25, 4411.25, 4407.25, 4409.25], ['2023-05-16 10:55', 4409.25, 4414.0, 4409.0, 4409.75],
    ['2023-05-16 11:00', 4409.5, 4410.75, 4408.5, 4410.5], ['2023-05-16 11:05', 4410.5, 4412.5, 4408.75, 4409.75], ['2023-05-16 11:10', 4410.0,
    4412.5, 4408.5, 4409.5], ['2023-05-16 11:15', 4409.5, 4410.5, 4407.0, 4409.75], ['2023-05-16 11:20', 4410.0, 4411.0, 4408.75, 4410.5],
    ['2023-05-16 11:25', 4410.75, 4414.25, 4410.25, 4414.25], ['2023-05-16 11:30', 4414.0, 4414.75, 4409.75, 4410.5], ['2023-05-16 11:35', 4410.5,
    4411.25, 4405.0, 4406.75], ['2023-05-16 11:40', 4406.5, 4409.25, 4405.0, 4408.75], ['2023-05-16 11:45', 4408.75, 4412.25, 4407.75, 4412.25],
    ['2023-05-16 11:50', 4412.25, 4415.75, 4411.5, 4413.75], ['2023-05-16 11:55', 4413.75, 4414.25, 4411.75, 4414.0], ['2023-05-16 12:00', 4414.25,
    4414.75, 4412.25, 4413.25], ['2023-05-16 12:05', 4413.5, 4415.25, 4413.0, 4414.75], ['2023-05-16 12:10', 4414.75, 4415.25, 4413.0, 4414.5],
    ['2023-05-16 12:15', 4414.5, 4415.5, 4412.25, 4412.75], ['2023-05-16 12:20', 4412.5, 4413.5, 4410.5, 4412.5], ['2023-05-16 12:25', 4412.5,
    4413.75, 4411.0, 4413.75], ['2023-05-16 12:30', 4413.75, 4414.75, 4411.25, 4413.0], ['2023-05-16 12:35', 4413.25, 4416.25, 4412.25, 4416.25],
    ['2023-05-16 12:40', 4416.25, 4418.5, 4414.5, 4416.25], ['2023-05-16 12:45', 4416.25, 4417.0, 4410.75, 4413.25], ['2023-05-16 12:50', 4413.5,
    4415.0, 4412.25, 4414.75], ['2023-05-16 12:55', 4414.75, 4416.75, 4414.25, 4415.75], ['2023-05-16 13:00', 4415.75, 4416.5, 4414.5, 4414.5],
    ['2023-05-16 13:05', 4414.5, 4416.5, 4413.25, 4415.75], ['2023-05-16 13:10', 4415.75, 4416.25, 4414.25, 4415.0], ['2023-05-16 13:15', 4415.0,
    4415.75, 4412.5, 4413.25], ['2023-05-16 13:20', 4413.5, 4414.25, 4412.0, 4412.75], ['2023-05-16 13:25', 4412.75, 4413.25, 4409.5, 4410.5],
    ['2023-05-16 13:30', 4410.75, 4412.25, 4409.5, 4412.25], ['2023-05-16 13:35', 4412.25, 4412.5, 4409.25, 4410.0], ['2023-05-16 13:40', 4410.0,
    4411.0, 4408.75, 4409.25], ['2023-05-16 13:45', 4409.25, 4412.5, 4408.5, 4412.25], ['2023-05-16 13:50', 4412.25, 4413.25, 4411.5, 4412.5],
    ['2023-05-16 13:55', 4412.5, 4414.5, 4412.0, 4413.75], ['2023-05-16 14:00', 4413.75, 4414.75, 4409.0, 4409.25], ['2023-05-16 14:05', 4409.25,
    4410.5, 4406.75, 4409.0], ['2023-05-16 14:10', 4409.0, 4410.0, 4407.25, 4408.75], ['2023-05-16 14:15', 4408.5, 4409.75, 4407.5, 4409.5],
    ['2023-05-16 14:20', 4409.5, 4410.25, 4407.0, 4407.75], ['2023-05-16 14:25', 4407.5, 4408.5, 4406.75, 4407.75], ['2023-05-16 14:30', 4407.75,
    4408.5, 4405.0, 4408.0], ['2023-05-16 14:35', 4407.75, 4409.0, 4406.25, 4409.0], ['2023-05-16 14:40', 4409.0, 4410.75, 4408.5, 4410.25],
    ['2023-05-16 14:45', 4410.0, 4411.0, 4409.75, 4411.0], ['2023-05-16 14:50', 4411.0, 4413.25, 4410.75, 4413.0], ['2023-05-16 14:55', 4413.25,
    4413.5, 4411.0, 4412.0], ['2023-05-16 15:00', 4412.0, 4413.5, 4411.0, 4412.75], ['2023-05-16 15:05', 4412.75, 4413.0, 4410.5, 4410.5],
    ['2023-05-16 15:10', 4410.5, 4413.75, 4410.5, 4411.5], ['2023-05-16 15:15', 4411.5, 4412.0, 4410.0, 4410.25], ['2023-05-16 15:20', 4410.5,
    4412.0, 4408.75, 4412.0], ['2023-05-16 15:25', 4412.25, 4413.5, 4411.25, 4412.0], ['2023-05-16 15:30', 4412.0, 4413.0, 4410.5, 4411.0],
    ['2023-05-16 15:35', 4411.25, 4411.25, 4409.0, 4410.0], ['2023-05-16 15:40', 4409.75, 4410.0, 4408.0, 4408.75], ['2023-05-16 15:45', 4408.75,
    4408.75, 4405.25, 4405.75], ['2023-05-16 15:50', 4405.5, 4406.0, 4398.0, 4399.25], ['2023-05-16 15:55', 4399.5, 4400.75, 4397.25, 4397.75],
    ['2023-05-17 09:30', 4418.5, 4419.0, 4415.0, 4416.0], ['2023-05-17 09:35', 4416.25, 4417.5, 4414.75, 4415.0], ['2023-05-17 09:40', 4415.25,
    4415.5, 4411.5, 4414.25], ['2023-05-17 09:45', 4414.25, 4415.25, 4408.0, 4408.25], ['2023-05-17 09:50', 4408.25, 4409.5, 4402.75, 4404.25],
    ['2023-05-17 09:55', 4404.25, 4406.5, 4400.75, 4402.25], ['2023-05-17 10:00', 4402.25, 4405.25, 4400.5, 4403.25], ['2023-05-17 10:05', 4403.5,
    4409.5, 4403.0, 4406.5], ['2023-05-17 10:10', 4406.5, 4408.25, 4404.5, 4407.25], ['2023-05-17 10:15', 4407.25, 4409.0, 4406.25, 4406.5],
    ['2023-05-17 10:20', 4406.5, 4409.5, 4406.25, 4408.75], ['2023-05-17 10:25', 4409.0, 4412.25, 4408.75, 4411.75], ['2023-05-17 10:30', 4411.75,
    4413.5, 4410.75, 4412.75], ['2023-05-17 10:35', 4412.75, 4413.5, 4411.0, 4411.25], ['2023-05-17 10:40', 4411.5, 4412.75, 4410.25, 4412.75],
    ['2023-05-17 10:45', 4412.75, 4413.25, 4410.0, 4410.5], ['2023-05-17 10:50', 4410.5, 4411.75, 4409.75, 4410.5], ['2023-05-17 10:55', 4410.75,
    4413.75, 4409.75, 4413.5], ['2023-05-17 11:00', 4413.5, 4415.25, 4413.25, 4414.75]]


def test_a_close_through_the_held_level_after_the_newest_bounce_ends_the_swing():
    # 15 Feb 2022 5m, falling: 4 = 4816.25; the bounce 15:50 wicked to 4819.50 and closed 4812.75, and the NEXT candle
    # closed 4817.25, over 4. The swing kept "6" at 4819.50: only closes up to the bounce's own candle were looked at.
    d = _real(FEB15_2022_5M)
    zz10, _ = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    p = zz10.loc["2022-02-15 15:50"]
    assert (p["price"], p["label"]) == (4819.5, "1")


def test_a_real_bounce_on_the_points_own_candle_is_still_drawn():
    # 24 Feb 2022 35m: 3's own candle 22:35 also made the bounce; moved on it is 23:45 4497.75 and 00:20 4478.25, 19 pts,
    # both confirmed by closes -- it must not go with the unconfirmed pairs of 3 Jun 2024.
    d = _real(FEB24_2022_35M)
    _, zz3 = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert {4497.75, 4478.25} <= set(zz3["price"])


def test_the_low_between_two_highs_over_a_gap_has_its_own_point():
    # 16 May 2023 5m RTH: high 15:25 4413.50, the day fell to 4397.25 at 15:55 with red candles only, and the next day
    # opened 4418.50 and fell: the high moved on to 4419.00 and the 16-point low between had no point.
    d = _real(MAY16_2023_5M_RTH)
    zz10, _ = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert zz10.loc["2023-05-16 15:55", "price"] == 4397.25


FEB11_2022_1M = [['2022-02-11 15:20', 4760.75, 4762.5, 4757.0, 4759.25], ['2022-02-11 15:21', 4759.5, 4766.5, 4759.0, 4764.5], ['2022-02-11 15:22',
    4764.5, 4766.25, 4761.25, 4761.75], ['2022-02-11 15:23', 4761.5, 4763.5, 4758.0, 4759.5], ['2022-02-11 15:24', 4759.5, 4760.75, 4757.0,
    4760.5], ['2022-02-11 15:25', 4760.5, 4764.75, 4759.0, 4763.0], ['2022-02-11 15:26', 4763.0, 4768.75, 4761.25, 4766.0], ['2022-02-11 15:27',
    4766.0, 4769.5, 4762.0, 4763.5], ['2022-02-11 15:28', 4763.75, 4765.5, 4759.25, 4763.0], ['2022-02-11 15:29', 4763.0, 4770.0, 4763.0, 4768.0],
    ['2022-02-11 15:30', 4767.75, 4768.5, 4763.75, 4764.5], ['2022-02-11 15:31', 4764.75, 4765.0, 4760.75, 4763.5], ['2022-02-11 15:32', 4763.25,
    4763.25, 4755.5, 4757.0], ['2022-02-11 15:33', 4757.0, 4761.5, 4755.75, 4760.75], ['2022-02-11 15:34', 4761.0, 4770.5, 4761.0, 4766.75],
    ['2022-02-11 15:35', 4767.0, 4767.5, 4761.25, 4762.5], ['2022-02-11 15:36', 4762.75, 4768.5, 4762.75, 4765.0], ['2022-02-11 15:37', 4765.25,
    4765.5, 4759.25, 4759.5], ['2022-02-11 15:38', 4759.25, 4765.75, 4758.75, 4762.5], ['2022-02-11 15:39', 4762.25, 4763.5, 4757.0, 4758.5],
    ['2022-02-11 15:40', 4758.75, 4760.75, 4749.25, 4750.5], ['2022-02-11 15:41', 4750.75, 4752.75, 4747.5, 4748.0], ['2022-02-11 15:42', 4748.25,
    4750.5, 4746.0, 4748.5], ['2022-02-11 15:43', 4748.75, 4758.25, 4746.75, 4757.0], ['2022-02-11 15:44', 4757.25, 4759.75, 4755.25, 4757.0],
    ['2022-02-11 15:45', 4757.0, 4764.0, 4755.5, 4762.75], ['2022-02-11 15:46', 4763.0, 4765.25, 4758.25, 4759.0], ['2022-02-11 15:47', 4759.0,
    4768.75, 4758.5, 4766.75], ['2022-02-11 15:48', 4767.0, 4773.5, 4766.75, 4770.25], ['2022-02-11 15:49', 4770.25, 4776.25, 4768.5, 4775.5],
    ['2022-02-11 15:50', 4775.75, 4779.25, 4767.75, 4769.0], ['2022-02-11 15:51', 4769.25, 4776.0, 4768.75, 4774.75], ['2022-02-11 15:52', 4774.75,
    4774.75, 4768.0, 4773.5], ['2022-02-11 15:53', 4773.75, 4775.75, 4770.5, 4771.5], ['2022-02-11 15:54', 4771.5, 4771.75, 4764.75, 4768.25],
    ['2022-02-11 15:55', 4768.25, 4780.75, 4768.25, 4779.5], ['2022-02-11 15:56', 4779.75, 4782.0, 4772.75, 4774.25], ['2022-02-11 15:57', 4774.25,
    4775.25, 4768.75, 4770.0], ['2022-02-11 15:58', 4770.0, 4771.75, 4767.5, 4768.25], ['2022-02-11 15:59', 4768.25, 4768.5, 4760.25, 4761.0]]


def test_a_bounce_that_can_only_be_drawn_a_candle_later_is_kept():
    # 11 Feb 2022 1m: 1's own candle 15:50 fell to 4767.75 and 15:51 bounced to 4776.00, 8 points. One candle holds one
    # point, so the pair sits beside it at 15:52 4768.00 / 15:53 4775.75: the same bounce, not a new move like 3 Jun 2024.
    d = _real(FEB11_2022_1M)
    _, zz3 = calc_swing_count(d["high"], d["low"], d["close"], open_=d["open"])
    assert {4768.0, 4775.75} <= set(zz3["price"])


FEB14_2022_5M = [['2022-02-14 14:05', 4716.75, 4720.5, 4709.75, 4715.0], ['2022-02-14 14:10', 4714.5, 4723.0, 4711.25, 4719.5],
    ['2022-02-14 14:15', 4719.25, 4721.0, 4713.75, 4718.25], ['2022-02-14 14:20', 4718.25, 4724.0, 4716.5, 4717.5], ['2022-02-14 14:25', 4717.5,
    4744.5, 4713.0, 4731.25], ['2022-02-14 14:30', 4731.25, 4737.25, 4722.0, 4736.25], ['2022-02-14 14:35', 4736.25, 4739.5, 4729.25, 4733.5],
    ['2022-02-14 14:40', 4733.5, 4740.75, 4729.75, 4731.5], ['2022-02-14 14:45', 4731.5, 4736.5, 4725.75, 4729.0], ['2022-02-14 14:50', 4729.25,
    4745.5, 4728.5, 4736.25], ['2022-02-14 14:55', 4736.0, 4740.5, 4732.25, 4737.5], ['2022-02-14 15:00', 4737.5, 4741.0, 4733.25, 4736.0],
    ['2022-02-14 15:05', 4735.75, 4740.25, 4724.75, 4736.5], ['2022-02-14 15:10', 4736.5, 4744.5, 4730.25, 4742.5]]


def test_a_dip_no_green_candle_confirmed_is_no_turn_without_a_gap():
    # 14 Feb 2022 5m: 14:15 and 14:20 are both red; the 14:15 low 4713.75 was never confirmed and nothing gapped, so the
    # high just goes on from 4723.00 to 4724.00. Only a gap (16 May 2023) stands in for the confirming candle.
    from src.analysis.swing_count import _trigger_turns
    a = np.array([r[1:] for r in FEB14_2022_5M])
    pts = _trigger_turns(a[:, 0], a[:, 1], a[:, 2], a[:, 3], 0.0005)
    assert 4713.75 not in [p.price for p in pts] and 4724.0 in [p.price for p in pts]

NOV6_2012_4H = [
    ("05 17:00", 1594.25, 1595, 1593.5, 1594.5),
    ("05 21:00", 1594.5, 1598, 1593.75, 1596.75),
    ("06 01:00", 1596.75, 1599.25, 1594.25, 1599),
    ("06 05:00", 1599.25, 1601.25, 1596.75, 1600.25),
    ("06 09:00", 1600.25, 1612.75, 1598.5, 1609.25),
    ("06 13:00", 1609, 1611.25, 1605.25, 1609.25),
    ("06 17:00", 1608.5, 1609.25, 1600.5, 1602.25),
    ("06 21:00", 1602.25, 1606.5, 1594.5, 1604.25),
    ("07 01:00", 1604, 1615.25, 1603, 1611.5),
    ("07 05:00", 1611.75, 1613.75, 1595, 1596.25),
    ("07 09:00", 1596, 1596.75, 1567.5, 1576.75),
    ("07 13:00", 1576.75, 1583.25, 1571.25, 1575),
]


def test_a_failed_push_before_the_break_is_the_swings_real_top():
    # 15-year check 2026-12-16 (real /ES 4h 6-7 Nov 2012): 1615.25 wicked over 1 without a close, then 1567.50
    # closed through 0 with no turn back yet, and the chart stopped at 2 with the swing still rising.
    df = pd.DataFrame([r[1:] for r in NOV6_2012_4H], columns=["open", "high", "low", "close"],
                      index=pd.to_datetime([f"2012-11-{r[0]}" for r in NOV6_2012_4H]))
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert [(int(p.swing), p.label, p.price) for p in zz10.itertuples()] == [
        (1, "0", 1593.5), (1, "1", 1615.25), (2, "1", 1567.5)]


DEC17_2013_10M = [
    ("09:30", 1994.75, 1995.5, 1989.25, 1989.75),
    ("09:40", 1989.5, 1990.25, 1987.75, 1989.25),
    ("09:50", 1989.5, 1991.75, 1987.25, 1991),
    ("10:00", 1991, 1991.75, 1990, 1991),
    ("10:10", 1991, 1992, 1989.25, 1989.5),
    ("10:20", 1989.5, 1990.5, 1989.25, 1989.75),
    ("10:30", 1989.5, 1990.75, 1988.25, 1990.5),
    ("10:40", 1990.75, 1990.75, 1985.75, 1986.5),
    ("10:50", 1986.25, 1986.5, 1984.75, 1985.75),
    ("11:00", 1986, 1986, 1984, 1985.5),
    ("11:10", 1985.25, 1986, 1984.5, 1985.75),
    ("11:20", 1985.75, 1986, 1983.5, 1984),
    ("11:30", 1984.25, 1985.25, 1983.5, 1985),
    ("11:40", 1985, 1986.25, 1984, 1986),
    ("11:50", 1986, 1986.5, 1985.25, 1986),
    ("12:00", 1986, 1986.25, 1985.5, 1985.5),
    ("12:10", 1985.5, 1987.5, 1985, 1986.75),
    ("12:20", 1987, 1987.25, 1986, 1986.5),
    ("12:30", 1986.75, 1987.25, 1986.25, 1986.5),
    ("12:40", 1986.5, 1987.75, 1986.25, 1987.5),
    ("12:50", 1987.5, 1989, 1987.5, 1988),
    ("13:00", 1988, 1989, 1987.75, 1988),
    ("13:10", 1988, 1988.5, 1987.5, 1988.25),
    ("13:20", 1988.25, 1988.5, 1987.75, 1988.25),
    ("13:30", 1988.5, 1989.25, 1988, 1988.5),
    ("13:40", 1988.75, 1988.75, 1986.75, 1987.25),
    ("13:50", 1987, 1988, 1986.75, 1988),
    ("14:00", 1988, 1991.25, 1987.75, 1991),
    ("14:10", 1991.25, 1992.5, 1990.75, 1990.75),
    ("14:20", 1990.75, 1992, 1990.75, 1991.25),
    ("14:30", 1991.25, 1991.25, 1988.5, 1988.75),
    ("14:40", 1988.75, 1990, 1988.5, 1989.75),
    ("14:50", 1989.75, 1989.75, 1988.25, 1989.25),
    ("15:00", 1989, 1990.25, 1989, 1990.25),
    ("15:10", 1990.25, 1990.75, 1989.75, 1990.75),
    ("15:20", 1990.75, 1991.25, 1990, 1990.5),
    ("15:30", 1990.5, 1991, 1988.75, 1989.5),
    ("15:40", 1989.25, 1989.5, 1988, 1989),
    ("15:50", 1988.75, 1989, 1987.25, 1987.25),
]


def test_a_wiggle_beside_a_point_does_not_push_the_next_dip_off_the_chart():
    # 15-year check 2026-12-16 (real /ES 10m 17 Dec 2013): after 2 at 14:10, the dip to 1988.50 and its
    # bounce to 1990.00 had no 3 Leg point; the 1.25 pt wiggle on 2's own candle had taken their place.
    df = pd.DataFrame([r[1:] for r in DEC17_2013_10M], columns=["open", "high", "low", "close"],
                      index=pd.to_datetime([f"2013-12-17 {r[0]}" for r in DEC17_2013_10M]))
    _, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    after = zz3[zz3.index > "2013-12-17 14:10"]
    assert list(zip(after["label"], after["price"])) == [("i", 1988.5), ("ii", 1990.0), ("iii", 1988.25), ("iv", 1991.25)]

def _candles(rows):
    return pd.DataFrame([r[1:] for r in rows], columns=["open", "high", "low", "close"], index=pd.to_datetime([r[0] for r in rows]))


MAR5_2015_20M_RTH = [
    ("2015-03-04 09:20", 2341.25, 2342, 2334, 2334),
    ("2015-03-04 09:40", 2334, 2335, 2330.75, 2333.75),
    ("2015-03-04 10:00", 2333.75, 2334.75, 2327.75, 2331),
    ("2015-03-04 10:20", 2330.75, 2333.75, 2329.75, 2332.5),
    ("2015-03-04 10:40", 2332.75, 2334.75, 2330.25, 2333.25),
    ("2015-03-04 11:00", 2333.25, 2338.25, 2332.75, 2337.75),
    ("2015-03-04 11:20", 2337.75, 2339.25, 2336.5, 2338.75),
    ("2015-03-04 11:40", 2338.5, 2339.25, 2336.75, 2337.5),
    ("2015-03-04 12:00", 2337.25, 2341, 2336.75, 2340.25),
    ("2015-03-04 12:20", 2340.25, 2341.25, 2339.75, 2340.5),
    ("2015-03-04 12:40", 2340.5, 2342.25, 2339.25, 2339.25),
    ("2015-03-04 13:00", 2339.5, 2340, 2338.5, 2339.25),
    ("2015-03-04 13:20", 2339.25, 2341.25, 2339, 2340),
    ("2015-03-04 13:40", 2340.25, 2340.5, 2335.75, 2336.5),
    ("2015-03-04 14:00", 2336.5, 2338.25, 2335, 2335.75),
    ("2015-03-04 14:20", 2335.75, 2337.5, 2335.5, 2336.5),
    ("2015-03-04 14:40", 2336.5, 2340, 2336.25, 2339.75),
    ("2015-03-04 15:00", 2339.5, 2340.25, 2337, 2338.75),
    ("2015-03-04 15:20", 2338.75, 2341, 2337.75, 2340),
    ("2015-03-04 15:40", 2340.25, 2340.25, 2338.5, 2339.75),
    ("2015-03-05 09:20", 2343.5, 2344, 2339.25, 2340),
    ("2015-03-05 09:40", 2340, 2343.75, 2338.5, 2343),
    ("2015-03-05 10:00", 2342.75, 2344.75, 2341.5, 2342.25),
    ("2015-03-05 10:20", 2342.5, 2345, 2342.25, 2343.5),
    ("2015-03-05 10:40", 2343.75, 2345.25, 2343.5, 2344),
    ("2015-03-05 11:00", 2344, 2344.25, 2338.75, 2340.75),
    ("2015-03-05 11:20", 2340.75, 2342.75, 2340, 2342),
    ("2015-03-05 11:40", 2342, 2344, 2342, 2343.5),
    ("2015-03-05 12:00", 2343.25, 2343.5, 2341.25, 2341.5),
    ("2015-03-05 12:20", 2341.75, 2341.75, 2340, 2340.75),
    ("2015-03-05 12:40", 2340.75, 2341, 2335.75, 2336.75),
    ("2015-03-05 13:00", 2336.5, 2339, 2336, 2338.5),
    ("2015-03-05 13:20", 2338.5, 2340.25, 2336.75, 2340.25),
    ("2015-03-05 13:40", 2340, 2341.25, 2339.25, 2341),
    ("2015-03-05 14:00", 2341, 2342.75, 2340.75, 2342.25),
    ("2015-03-05 14:20", 2342.25, 2342.5, 2340.75, 2340.75),
    ("2015-03-05 14:40", 2340.75, 2343.75, 2340.25, 2342.75),
    ("2015-03-05 15:00", 2342.75, 2343, 2340, 2341.5),
    ("2015-03-05 15:20", 2341.5, 2343, 2340.5, 2342.25),
    ("2015-03-05 15:40", 2342, 2343.5, 2341.25, 2341.75),
]
MAR11_2014_1H = [
    ("2014-03-10 18:00", 2089.5, 2090, 2089, 2089.25),
    ("2014-03-10 19:00", 2089.25, 2089.75, 2089, 2089.5),
    ("2014-03-10 20:00", 2089.5, 2090.5, 2089.25, 2089.75),
    ("2014-03-10 21:00", 2089.5, 2092.25, 2089.5, 2091.5),
    ("2014-03-10 22:00", 2091.5, 2092, 2090.25, 2091.5),
    ("2014-03-10 23:00", 2091.75, 2091.75, 2089.5, 2090),
    ("2014-03-11 00:00", 2089.75, 2090, 2088.5, 2088.75),
    ("2014-03-11 01:00", 2088.75, 2089.25, 2088.25, 2089),
    ("2014-03-11 02:00", 2089, 2090.75, 2088.75, 2090),
    ("2014-03-11 03:00", 2090, 2091.5, 2089.25, 2090),
    ("2014-03-11 04:00", 2089.75, 2090.75, 2088.5, 2089.5),
    ("2014-03-11 05:00", 2089.75, 2090, 2087, 2088.25),
    ("2014-03-11 06:00", 2088.5, 2090, 2087.5, 2089.25),
    ("2014-03-11 07:00", 2089.25, 2090.25, 2088, 2089),
    ("2014-03-11 08:00", 2089, 2092.75, 2088.5, 2092),
    ("2014-03-11 09:00", 2091.75, 2094, 2085, 2087.5),
    ("2014-03-11 10:00", 2087.75, 2095.5, 2084.75, 2094),
    ("2014-03-11 11:00", 2094, 2094.75, 2086.5, 2087.75),
    ("2014-03-11 12:00", 2087.5, 2088, 2082, 2084.75),
    ("2014-03-11 13:00", 2084.75, 2086, 2080.75, 2085.75),
    ("2014-03-11 14:00", 2085.75, 2086.5, 2079.25, 2079.75),
    ("2014-03-11 15:00", 2080, 2081.25, 2076.25, 2080),
    ("2014-03-11 16:00", 2080.25, 2081, 2077.5, 2077.75),
]
JUL5_2010_30M_RTH = [
    ("2010-07-05 09:30", 1146.25, 1146.75, 1145.75, 1146.25),
    ("2010-07-05 10:00", 1146.25, 1146.25, 1144.75, 1145.25),
    ("2010-07-05 10:30", 1145.25, 1145.75, 1145.25, 1145.75),
    ("2010-07-05 11:00", 1145.75, 1146.25, 1143.75, 1144.5),
    ("2010-07-06 09:30", 1163.75, 1166.25, 1161.25, 1164.5),
    ("2010-07-06 10:00", 1164.75, 1171, 1162, 1168),
    ("2010-07-06 10:30", 1168, 1169.5, 1166.75, 1166.75),
    ("2010-07-06 11:00", 1167, 1168.25, 1163.75, 1164),
    ("2010-07-06 11:30", 1164.25, 1167, 1164, 1166.25),
    ("2010-07-06 12:00", 1166.5, 1168, 1161.5, 1162.5),
    ("2010-07-06 12:30", 1162.75, 1163.5, 1157, 1158),
    ("2010-07-06 13:00", 1158.25, 1160, 1156.25, 1159),
    ("2010-07-06 13:30", 1159.25, 1160, 1151, 1152),
    ("2010-07-06 14:00", 1152.25, 1154, 1148.25, 1153),
    ("2010-07-06 14:30", 1153, 1155.25, 1150.25, 1150.75),
    ("2010-07-06 15:00", 1150.75, 1152.5, 1146, 1149.5),
    ("2010-07-06 15:30", 1149.5, 1156.25, 1148.75, 1156.25),
]


def test_waves_after_a_merged_lines_real_end_keep_their_numbers():
    # 15-year check 2026-12-16 (real /ES 20m RTH 5 Mar 2015): five waves up are one 3 Leg line, its end moved back to
    # the real high 2343.75 at 14:40, and the dip to 2340.00 and bounce after it had no number.
    df = _candles(MAR5_2015_20M_RTH)
    _, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert list(zip(zz3["label"], zz3["price"]))[-3:] == [('i', 2343.75), ('ii', 2340.0), ('iii', 2343.5)]


def test_an_even_point_closed_through_before_it_was_protected_is_no_point():
    # 15-year check 2026-12-16 (real /ES 1h 11 Mar 2014): 1 at 2088.25, 2 at 2091.50, then 2087.00 with no close under 1
    # and a close over 2: the swing's 1 is the real low, 2087.00.
    df = _candles(MAR11_2014_1H)
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert 2087.0 in list(zz10["price"]) and 2088.25 not in list(zz10["price"])


def test_two_points_less_than_a_10_leg_move_apart_are_no_pullback():
    # 15-year check 2026-12-16 (real /ES 30m RTH 5-6 Jul 2010): 1 and 2 were 1.00 pt apart, the 10 Leg size 1.14.
    df = _candles(JUL5_2010_30M_RTH)
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert list(zip(zz10["label"], zz10["price"]))[:3] == [('0', 1146.75), ('1', 1143.75), ('1', 1171.0)]

APR23_2021_45M_RTH = [
    ("2021-04-23 09:15", 4460, 4473.25, 4459, 4473),
    ("2021-04-23 10:00", 4473, 4484, 4472, 4482),
    ("2021-04-23 10:45", 4481.75, 4494.75, 4481, 4493),
    ("2021-04-23 11:30", 4493, 4497, 4491.75, 4495),
    ("2021-04-23 12:15", 4495, 4504.25, 4495, 4502.5),
    ("2021-04-23 13:00", 4502.5, 4505.25, 4500.25, 4504.25),
    ("2021-04-23 13:45", 4504.25, 4504.25, 4499, 4501.5),
    ("2021-04-23 14:30", 4501.5, 4507, 4500.5, 4506.5),
    ("2021-04-23 15:15", 4506.75, 4514, 4497.75, 4498),
    ("2021-04-26 09:15", 4505.5, 4510.75, 4503, 4508),
    ("2021-04-26 10:00", 4508, 4512.75, 4506.75, 4508.75),
    ("2021-04-26 10:45", 4508.75, 4512.5, 4507.25, 4510.25),
    ("2021-04-26 11:30", 4510, 4510.75, 4504.5, 4505.5),
    ("2021-04-26 12:15", 4505.25, 4509.25, 4504, 4507),
    ("2021-04-26 13:00", 4507, 4508, 4504, 4505.25),
    ("2021-04-26 13:45", 4505.5, 4510.5, 4505.25, 4510.25),
    ("2021-04-26 14:30", 4510.25, 4512.75, 4509.5, 4511.5),
    ("2021-04-26 15:15", 4511.5, 4513.25, 4500.5, 4507.5),
]


def test_a_new_points_own_candle_closing_through_the_level_it_holds_ends_the_swing():
    # 15-year check 2026-12-16 (real /ES 45m RTH 23 Apr 2021): 3 at 4514.00 closed 4498.00, under 2 at 4499.00,
    # and the pullback after it stayed above 2: the chart still showed the swing rising.
    df = _candles(APR23_2021_45M_RTH)
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert [(int(p.swing), p.label, p.price) for p in zz10.itertuples()] == [
        (1, "0", 4459.0), (1, "1", 4505.25), (1, "2", 4499.0), (1, "3", 4514.0), (2, "1", 4503.0), (2, "2", 4513.25)]


APR27_2022_35M = [
    ("2022-04-26 17:55", 4510.75, 4537.5, 4510.25, 4536.75),
    ("2022-04-26 18:30", 4536.75, 4538.75, 4524.5, 4529),
    ("2022-04-26 19:05", 4528.75, 4534.25, 4528.25, 4534),
    ("2022-04-26 19:40", 4533.75, 4538, 4532.75, 4535.25),
    ("2022-04-26 20:15", 4535.25, 4539.25, 4526.5, 4529.75),
    ("2022-04-26 20:50", 4529.75, 4539.25, 4525, 4539),
    ("2022-04-26 21:25", 4539, 4550.25, 4538.25, 4543.75),
    ("2022-04-26 22:00", 4543.5, 4544.5, 4533.75, 4542.25),
    ("2022-04-26 22:35", 4542, 4553.5, 4540, 4549.75),
    ("2022-04-26 23:10", 4549.75, 4552.5, 4547.5, 4550.75),
    ("2022-04-26 23:45", 4550.75, 4556, 4550.75, 4552.75),
    ("2022-04-27 00:20", 4553, 4554.25, 4549, 4552),
    ("2022-04-27 00:55", 4551.75, 4553.5, 4551.75, 4552.75),
    ("2022-04-27 01:00", 4552.75, 4557.5, 4548.75, 4551.25),
    ("2022-04-27 01:35", 4551, 4555.5, 4546.25, 4551.75),
    ("2022-04-27 02:10", 4551.75, 4558.5, 4551.25, 4553.5),
    ("2022-04-27 02:45", 4553.5, 4561.5, 4548.25, 4549.25),
    ("2022-04-27 03:20", 4549.25, 4563.75, 4525.25, 4563.25),
    ("2022-04-27 03:55", 4563.5, 4578.5, 4561.5, 4570.75),
    ("2022-04-27 04:30", 4571, 4573.25, 4560.5, 4567.5),
    ("2022-04-27 05:05", 4567.75, 4572.25, 4563.5, 4569),
    ("2022-04-27 05:40", 4569.25, 4575.5, 4564.25, 4574.5),
    ("2022-04-27 06:15", 4574.75, 4575.25, 4562.25, 4569.5),
    ("2022-04-27 06:50", 4569.75, 4576, 4549.25, 4551),
    ("2022-04-27 07:25", 4551, 4554.5, 4542.75, 4548),
    ("2022-04-27 08:00", 4548, 4558.5, 4542.75, 4544.5),
    ("2022-04-27 08:35", 4544.5, 4551, 4536.25, 4538.25),
    ("2022-04-27 09:10", 4538, 4574.25, 4536.5, 4573.5),
    ("2022-04-27 09:45", 4573.5, 4588.5, 4526.25, 4532),
    ("2022-04-27 10:20", 4532.25, 4561.25, 4518.25, 4550),
    ("2022-04-27 10:55", 4550, 4568.5, 4545.25, 4566.25),
    ("2022-04-27 11:30", 4566.5, 4578.25, 4555.5, 4563.5),
    ("2022-04-27 12:05", 4563.25, 4593.25, 4563, 4587.5),
    ("2022-04-27 12:40", 4587.5, 4597.5, 4569, 4575.5),
    ("2022-04-27 13:15", 4575.5, 4588, 4564.5, 4584),
    ("2022-04-27 13:50", 4583.75, 4589.75, 4572, 4573.5),
    ("2022-04-27 14:25", 4573.5, 4584, 4551, 4555.25),
    ("2022-04-27 15:00", 4555.25, 4558.25, 4540.5, 4548),
    ("2022-04-27 15:35", 4548, 4559.75, 4533.25, 4551.25),
    ("2022-04-27 16:10", 4551.5, 4566.5, 4548.75, 4566.5),
    ("2022-04-27 16:45", 4566.5, 4577.75, 4565.25, 4572.75),
]


def test_a_close_through_the_held_point_before_the_next_odd_point_ends_the_swing():
    # 15-year check 2026-12-17 (real /ES 35m Globex 27 Apr 2022): the swing held 2 at 4533.75; the 09:45 candle made
    # 4588.50 and closed 4532.00, under 2, and the chart still showed the swing rising, with 3 only at 12:40.
    df = _candles(APR27_2022_35M)
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert [(int(p.swing), p.label, p.price) for p in zz10.itertuples()] == [
        (1, "0", 4510.25), (1, "1", 4550.25), (1, "2", 4533.75), (1, "3", 4588.5), (2, "1", 4518.25), (2, "2", 4597.5)]


SEP2_2019_20M = [
    ("2019-08-29 18:00", 3205, 3206.25, 3203, 3205),
    ("2019-08-29 18:20", 3205.25, 3206, 3205, 3205.5),
    ("2019-08-29 18:40", 3205.5, 3205.75, 3204.75, 3205.25),
    ("2019-08-29 19:00", 3205.5, 3205.75, 3203.75, 3204.25),
    ("2019-08-29 19:20", 3204.5, 3204.5, 3202.25, 3203.25),
    ("2019-08-29 19:40", 3203.25, 3205.5, 3202.25, 3205.25),
    ("2019-08-29 20:00", 3205.5, 3208.5, 3204, 3206.5),
    ("2019-08-29 20:20", 3206.5, 3207.5, 3206, 3207),
    ("2019-08-29 20:40", 3207, 3207, 3205, 3206.75),
    ("2019-08-29 21:00", 3206.75, 3210.25, 3206.25, 3209.5),
    ("2019-08-29 21:20", 3209.5, 3210.5, 3208, 3210),
    ("2019-08-29 21:40", 3209.75, 3210.25, 3208.5, 3210),
    ("2019-08-29 22:00", 3210, 3211.25, 3209.75, 3210.75),
    ("2019-08-29 22:20", 3210.75, 3216, 3210.25, 3214.5),
    ("2019-08-29 22:40", 3214.25, 3215, 3213.75, 3214.5),
    ("2019-08-29 23:00", 3214.5, 3215, 3212.75, 3213),
    ("2019-08-29 23:20", 3213, 3214.5, 3212.75, 3214),
    ("2019-08-29 23:40", 3214.25, 3215.25, 3214, 3215.25),
    ("2019-08-30 00:00", 3215, 3215.25, 3214.25, 3214.75),
    ("2019-08-30 00:20", 3214.75, 3215, 3214, 3214.25),
    ("2019-08-30 00:40", 3214, 3214, 3213.25, 3213.75),
    ("2019-08-30 01:00", 3213.75, 3213.75, 3210.5, 3211.25),
    ("2019-08-30 01:20", 3211.25, 3211.5, 3209.25, 3210.75),
    ("2019-08-30 01:40", 3210.5, 3212.5, 3210, 3212.5),
    ("2019-08-30 02:00", 3212.5, 3212.5, 3205.5, 3206.25),
    ("2019-08-30 02:20", 3206.25, 3207, 3204.25, 3206),
    ("2019-08-30 02:40", 3206, 3210, 3205.75, 3207.75),
    ("2019-08-30 03:00", 3207.75, 3213.5, 3205.5, 3213.25),
    ("2019-08-30 03:20", 3213.5, 3215.5, 3211.5, 3214.75),
    ("2019-08-30 03:40", 3214.5, 3217.25, 3214, 3216.5),
    ("2019-08-30 04:00", 3216.5, 3218.25, 3215.5, 3217.25),
    ("2019-08-30 04:20", 3217.25, 3219, 3217, 3218.5),
    ("2019-08-30 04:40", 3218.5, 3223.5, 3218, 3222.25),
    ("2019-08-30 05:00", 3222.25, 3224.5, 3221.5, 3223),
    ("2019-08-30 05:20", 3223, 3225.5, 3223, 3224.75),
    ("2019-08-30 05:40", 3224.5, 3228.25, 3223.5, 3227.25),
    ("2019-08-30 06:00", 3227.25, 3227.75, 3225.5, 3226),
    ("2019-08-30 06:20", 3226, 3227, 3224.5, 3226.5),
    ("2019-08-30 06:40", 3226.25, 3227.5, 3225, 3227.25),
    ("2019-08-30 07:00", 3227.25, 3227.75, 3224.25, 3224.5),
    ("2019-08-30 07:20", 3224.75, 3225.25, 3222, 3224.75),
    ("2019-08-30 07:40", 3224.75, 3226.75, 3224.25, 3226.5),
    ("2019-08-30 08:00", 3226.25, 3226.5, 3223, 3224.75),
    ("2019-08-30 08:20", 3224.75, 3226.75, 3224, 3225.25),
    ("2019-08-30 08:40", 3225.25, 3226.5, 3224.25, 3225),
    ("2019-08-30 09:00", 3225, 3225.5, 3223.5, 3224.75),
    ("2019-08-30 09:20", 3224.75, 3225.25, 3219, 3220.25),
    ("2019-08-30 09:40", 3220.5, 3221, 3215.25, 3217.25),
    ("2019-08-30 10:00", 3217.25, 3222.5, 3216.25, 3217.25),
    ("2019-08-30 10:20", 3217.25, 3218, 3213.5, 3215.75),
    ("2019-08-30 10:40", 3215.75, 3216.75, 3211.25, 3211.25),
    ("2019-08-30 11:00", 3211.5, 3212.5, 3196.75, 3198.75),
    ("2019-08-30 11:20", 3199, 3205.25, 3195, 3202.25),
    ("2019-08-30 11:40", 3202.5, 3207, 3202, 3204.75),
    ("2019-08-30 12:00", 3204.5, 3207.5, 3202.25, 3207),
    ("2019-08-30 12:20", 3207, 3209, 3205.5, 3208),
    ("2019-08-30 12:40", 3208, 3210.75, 3206.5, 3209.25),
    ("2019-08-30 13:00", 3209.25, 3210.5, 3204.25, 3205.25),
    ("2019-08-30 13:20", 3205.25, 3206.75, 3203.5, 3203.5),
    ("2019-08-30 13:40", 3203.5, 3205.25, 3202.5, 3204.25),
    ("2019-08-30 14:00", 3204.25, 3208.5, 3204.25, 3208),
    ("2019-08-30 14:20", 3208, 3208.5, 3203.75, 3204.25),
    ("2019-08-30 14:40", 3204, 3205, 3200.25, 3202.25),
    ("2019-08-30 15:00", 3202, 3203.75, 3197.5, 3198.25),
    ("2019-08-30 15:20", 3198.25, 3206.25, 3198, 3203.75),
    ("2019-08-30 15:40", 3204, 3211, 3202.25, 3205),
    ("2019-08-30 16:00", 3205, 3206, 3201, 3203),
    ("2019-08-30 16:20", 3202.25, 3204.25, 3202, 3203),
    ("2019-08-30 16:40", 3203, 3205.5, 3202, 3205.5),
    ("2019-09-01 18:00", 3182.75, 3189.25, 3175.5, 3188.75),
    ("2019-09-01 18:20", 3188.75, 3189, 3184.75, 3188.75),
    ("2019-09-01 18:40", 3188.75, 3189.75, 3186.5, 3189),
    ("2019-09-01 19:00", 3189.25, 3189.25, 3186.25, 3189),
    ("2019-09-01 19:20", 3189, 3191.75, 3188.75, 3191),
    ("2019-09-01 19:40", 3191, 3191.75, 3189.75, 3190.75),
    ("2019-09-01 20:00", 3190.75, 3192.75, 3190, 3192.25),
    ("2019-09-01 20:20", 3192.5, 3193.25, 3190, 3190.5),
    ("2019-09-01 20:40", 3190.5, 3191.25, 3189.5, 3190.5),
    ("2019-09-01 21:00", 3190.5, 3194.5, 3190, 3194.25),
    ("2019-09-01 21:20", 3194.25, 3196.25, 3193, 3195.5),
    ("2019-09-01 21:40", 3195.5, 3197, 3194, 3195.25),
    ("2019-09-01 22:00", 3195.25, 3197.5, 3195.25, 3195.75),
    ("2019-09-01 22:20", 3195.75, 3197.25, 3193.25, 3193.75),
    ("2019-09-01 22:40", 3194, 3194, 3189, 3190),
    ("2019-09-01 23:00", 3190, 3191.5, 3188, 3191.25),
    ("2019-09-01 23:20", 3191.5, 3192.5, 3191.25, 3192),
    ("2019-09-01 23:40", 3191.75, 3194.5, 3191.25, 3193.75),
    ("2019-09-02 00:00", 3194, 3194.5, 3192.5, 3194),
    ("2019-09-02 00:20", 3194, 3194.5, 3192.25, 3194.5),
    ("2019-09-02 00:40", 3194.5, 3195, 3192.5, 3192.5),
    ("2019-09-02 01:00", 3192.75, 3195.5, 3192.75, 3194),
    ("2019-09-02 01:20", 3194.25, 3196.5, 3194.25, 3194.75),
    ("2019-09-02 01:40", 3194.75, 3195.75, 3193.75, 3194.75),
    ("2019-09-02 02:00", 3194.75, 3196.75, 3193.25, 3193.25),
    ("2019-09-02 02:20", 3193.25, 3194.25, 3192.5, 3193.25),
    ("2019-09-02 02:40", 3193.25, 3194, 3191.75, 3193.25),
    ("2019-09-02 03:00", 3193, 3198, 3193, 3197.5),
    ("2019-09-02 03:20", 3197.5, 3201.5, 3197.25, 3200.25),
    ("2019-09-02 03:40", 3200.25, 3200.75, 3197.25, 3199),
    ("2019-09-02 04:00", 3199, 3201.25, 3196.25, 3200.5),
    ("2019-09-02 04:20", 3200.5, 3201.75, 3199, 3199.75),
    ("2019-09-02 04:40", 3199.75, 3200.5, 3198.5, 3200.25),
    ("2019-09-02 05:00", 3200, 3200.75, 3197, 3199.25),
    ("2019-09-02 05:20", 3199, 3199.25, 3197, 3198.75),
    ("2019-09-02 05:40", 3199, 3200.75, 3198.75, 3199.75),
    ("2019-09-02 06:00", 3199.75, 3204, 3199.25, 3203.5),
    ("2019-09-02 06:20", 3203.5, 3208.25, 3203, 3208),
    ("2019-09-02 06:40", 3208, 3208.25, 3205.25, 3206.25),
    ("2019-09-02 07:00", 3206, 3206.5, 3204.5, 3204.75),
    ("2019-09-02 07:20", 3204.5, 3205.75, 3202.5, 3204),
    ("2019-09-02 07:40", 3204, 3204.5, 3201.75, 3202),
    ("2019-09-02 08:00", 3202, 3202.75, 3200, 3201.25),
    ("2019-09-02 08:20", 3201, 3201, 3199.25, 3200),
    ("2019-09-02 08:40", 3199.75, 3200.75, 3198.75, 3200.5),
    ("2019-09-02 09:00", 3200.5, 3200.75, 3197, 3197.5),
    ("2019-09-02 09:20", 3197.5, 3199.5, 3193.5, 3194),
    ("2019-09-02 09:40", 3194, 3195.75, 3192.5, 3193.5),
    ("2019-09-02 10:00", 3193.25, 3199.5, 3193.25, 3198.5),
    ("2019-09-02 10:20", 3198.5, 3199.75, 3197.5, 3199.25),
    ("2019-09-02 10:40", 3199.25, 3200.25, 3198.25, 3199.25),
    ("2019-09-02 11:00", 3199, 3200, 3192.5, 3195),
    ("2019-09-02 11:20", 3194.75, 3196.5, 3194.25, 3195.5),
    ("2019-09-02 11:40", 3195.5, 3197, 3170.75, 3186.25),
    ("2019-09-02 12:00", 3186.5, 3189, 3182.25, 3186.75),
    ("2019-09-02 12:20", 3186.5, 3186.5, 3181.5, 3184),
    ("2019-09-02 12:40", 3183.75, 3186.75, 3180, 3180.5),
]


def test_the_open_legs_last_waves_need_a_close_back_to_be_points():
    # 15-year check 2026-12-17 (real /ES 20m Globex 2 Sep 2019, early close): after the 3 Leg ii at 3189.00 the chart
    # drew iii at 3181.50 and iv at 3186.75 on its last two candles; no candle had closed back up from 3181.50.
    df = _candles(SEP2_2019_20M)
    zz10, zz3 = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert list(zz3[zz3.index > zz10.index[-1]]["price"]) == [3170.75, 3189.0]


FEB12_2025_1H_GLOBEX = [
    ("2025-02-11 18:00", 6090.75, 6095.25, 6086.25, 6092.75), ("2025-02-11 19:00", 6092.5, 6096.5, 6091.25, 6093.25),
    ("2025-02-11 20:00", 6093.25, 6096.25, 6089.75, 6095.25), ("2025-02-11 21:00", 6095.25, 6095.75, 6091.75, 6091.75),
    ("2025-02-11 22:00", 6092, 6092, 6087.75, 6088.25), ("2025-02-11 23:00", 6088, 6089.5, 6086.75, 6087.75),
    ("2025-02-12 00:00", 6088, 6088.5, 6085, 6086.25), ("2025-02-12 01:00", 6086.25, 6089, 6085.25, 6087.75),
    ("2025-02-12 02:00", 6087.75, 6089.5, 6086, 6089.25), ("2025-02-12 03:00", 6089.25, 6092.25, 6087.5, 6088.25),
    ("2025-02-12 04:00", 6088, 6088, 6075.25, 6082.5), ("2025-02-12 05:00", 6082, 6086.75, 6079.5, 6086.5),
    ("2025-02-12 06:00", 6086.75, 6087.75, 6082, 6085.75), ("2025-02-12 07:00", 6085.75, 6093.75, 6084.75, 6093),
    ("2025-02-12 08:00", 6093, 6098, 6024.5, 6031), ("2025-02-12 09:00", 6031.25, 6056, 6020.75, 6052.5),
    ("2025-02-12 10:00", 6052.5, 6072.25, 6034.25, 6063), ("2025-02-12 11:00", 6063, 6074.5, 6040, 6073.25),
    ("2025-02-12 12:00", 6073, 6084.5, 6069.25, 6083.25), ("2025-02-12 13:00", 6083.25, 6084.75, 6068.25, 6071),
    ("2025-02-12 14:00", 6071.25, 6081.5, 6064.25, 6078.25), ("2025-02-12 15:00", 6078.25, 6079.75, 6064.75, 6072.75),
    ("2025-02-12 16:00", 6073, 6080.75, 6069.25, 6079.75),
]


def test_a_swing_that_ends_on_its_first_candle_keeps_its_letter():
    # 2025 formation check 2026-12-20 (real /ES 1h Globex 12 Feb 2025): C rose from B's 3 at 6075.25 to 6098.00 and the
    # same 08:00 candle closed 6031.00 through its 0 -- C had no point of its own and the chart drew A, B, D.
    df = _candles(FEB12_2025_1H_GLOBEX)
    zz10, _ = calc_swing_count(df["high"], df["low"], df["close"], open_=df["open"])
    assert [int(s) for s in zz10.swing] == sorted(int(s) for s in zz10.swing)
    assert sorted(set(int(s) for s in zz10.swing)) == [1, 2, 3, 4]
    assert [(int(p.swing), p.label, p.price) for p in zz10.itertuples() if int(p.swing) == 3] == [(3, "1", 6098.0)]


JUL3_2008_10M = [
    [1374.75, 1380.5, 1374.75, 1379.5], [1379.5, 1381.75, 1379, 1380], [1380, 1380.75, 1379, 1379.75], [1379.75, 1381.25, 1379.25, 1380.75],
    [1380.5, 1380.75, 1374.5, 1375], [1375, 1376.5, 1363.75, 1367.75], [1367.75, 1371, 1365, 1369.25], [1369.25, 1369.25, 1359.75, 1365.75],
    [1365.75, 1371, 1364.25, 1370], [1370, 1373.75, 1368.5, 1373.5], [1373.5, 1377.75, 1372, 1377], [1377, 1377.75, 1372, 1376.5], [1376.5,
    1378.75, 1375, 1375.25], [1375.5, 1380, 1374.5, 1379.5], [1379.5, 1380.75, 1377.5, 1378.75], [1378.75, 1380.5, 1375.5, 1380.25], [1380.25,
    1380.75, 1375.75, 1377.75], [1377.75, 1377.75, 1375, 1377.75], [1377.75, 1378.25, 1374.75, 1376.5], [1376.25, 1376.75, 1371.5, 1372], [1372,
    1374, 1370.5, 1374], [1374, 1375.25, 1372.25, 1374.5], [1374.75, 1375, 1369.5, 1373.25], [1373.25, 1374.25, 1370.25, 1373.75], [1373.75,
    1373.75, 1370.5, 1371.5], [1371.25, 1373.5, 1370.75, 1372.25], [1372.5, 1373.5, 1371.5, 1373.5], [1373.5, 1373.5, 1369.75, 1369.75], [1369.75,
    1375, 1369.5, 1372.5], [1372.5, 1373, 1371.25, 1372], [1371.75, 1373.25, 1371.75, 1372.75], [1373, 1375, 1372.75, 1375], [1375, 1375.5,
    1371.25, 1373.75], [1373.25, 1376.25, 1373.25, 1375.25], [1375.25, 1375.5, 1374.75, 1374.75], [1375, 1375.5, 1374.75, 1375], [1375.25, 1375.5,
    1375.25, 1375.5], [1375.25, 1375.5, 1374.75, 1374.75], [1374.5, 1374.75, 1374.25, 1374.25], [1374, 1374, 1373.5, 1374], [1373.75, 1374,
    1373.75, 1374], [1373.75, 1374, 1373.25, 1373.25], [1373.25, 1373.75, 1373, 1373.5], [1373.25, 1373.5, 1373, 1373.25], [1373.25, 1373.5, 1373,
    1373.25], [1373, 1375, 1372.75, 1373.75], [1373.75, 1374.25, 1373.75, 1374.25], [1374.25, 1374.5, 1373.75, 1374], [1374, 1374, 1372.75,
    1372.75], [1372.75, 1373, 1372.75, 1373], [1373, 1373.25, 1373, 1373], [1373, 1373.25, 1373, 1373.25], [1373.5, 1373.75, 1373.5, 1373.5],
    [1373.5, 1373.75, 1373.5, 1373.75], [1373.5, 1373.5, 1373, 1373.5], [1373.5, 1373.5, 1373.25, 1373.25], [1373.5, 1373.5, 1373.25, 1373.25],
    [1373, 1373.25, 1372.75, 1373], [1372.75, 1373.25, 1372.75, 1373.25], [1373, 1373.75, 1373, 1373.75], [1373.5, 1373.75, 1373, 1373.5],
    [1373.5, 1373.75, 1373.5, 1373.75], [1373.5, 1373.5, 1373.5, 1373.5], [1373.5, 1373.5, 1373, 1373.5], [1373.75, 1374, 1373.5, 1373.75],
    [1373.75, 1373.75, 1373.75, 1373.75], [1373.5, 1373.75, 1373.5, 1373.5], [1373.75, 1374, 1372.75, 1373], [1373, 1373.25, 1373, 1373.25]
]


def test_two_falls_with_a_higher_bounce_between_them_are_not_one_line():
    # 3 Jul 2008 10m 24h (real candles from 08:50): after vi 1376.25 the waves fell to 1372.75 with lower highs down to
    # 1373.75, then bounced to 1374.00. Two lines already joined were joined again, and 1374.00 had no 3 Leg number.
    df = pd.DataFrame(JUL3_2008_10M, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2008-07-03 08:50", periods=len(JUL3_2008_10M), freq="10min"))
    _, zz3 = calc_swing_count(df["high"], df["low"], df["close"], dev_10=0.0010, dev_3=0.0005, open_=df["open"])
    assert list(zip(zz3["price"], zz3["label"], strict=True))[-4:] == [(1376.25, "vi"), (1372.75, "vii"), (1374.0, "viii"), (1372.75, "ix")]


def test_the_big_count_alone_is_the_same_big_count():
    # The CVD Cluster and the Market Grid read only the 10 Leg points: leaving the 3 Leg out must not move one.
    df = pd.DataFrame(APR9_2025_5M_RTH, columns=["open", "high", "low", "close"],
                      index=pd.date_range("2025-04-09 09:30", periods=len(APR9_2025_5M_RTH), freq="5min"))
    both, alone = (calc_swing_count(df["high"], df["low"], df["close"], dev_3=d, open_=df["open"]) for d in (0.0005, None))
    assert len(both[1]) and not len(alone[1])
    pd.testing.assert_frame_equal(both[0], alone[0])
