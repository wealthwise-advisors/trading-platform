"""
Swing count by sir's rules (email of 2026-11-12).

Turning points come from sir's candle-close trigger (2026-11-13, see
_trigger_turns): a red candle closing below the last green candle's close
confirms a high, a green candle closing above the last red candle's close
confirms a low. These rules decide which of them count and what they are
called. The same rules run on both scales: 10 Leg (turns of 0.10%+) gives the
big count, 3 Leg (0.05%+) the small count inside each big swing.

UPTREND (numbers; odd = highs, even = lows)
  0  the swing low where the move starts
  1  the first high; it stands once a later candle closes below its close
  2  the pullback low; must stay above 0
  3  takes out the high of 1 and a candle closes above it
  4, 5, 6 ... alternate the same way: each even a higher low that holds the
     previous even, each odd a new high closed above the previous odd

FLIP (a new swing)
  When a pullback takes out the protected low (0, or the last even low), the
  pending even is cancelled and the count flips into a new swing: the old top
  is its origin, the new low is 1, a bounce that stays below the top is 2, a
  low that takes out 1 and closes below it is 3, and so on (the email's
  "1 or A ... a reverse 1, 2, 3"). Taking out the top flips again. The
  downtrend mirrors the uptrend exactly.

Breaking 0 is by the wick ("takes out the low"); confirming a new odd point is
by a close beyond the previous odd ("takes out ... and closes above it").
Breaking a later even low (4 below 2) flips the same way as breaking 0: the
email's checklist says an even "never breaks the prior even low".

Labels: each swing (one run of a direction) is named A, B, C ...; inside it
the 10 Leg points are 0, 1, 2, 3 ... and the 3 Leg points i, ii, iii ...
A flip starts the next swing letter and the count restarts at 1.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from src.analysis.zigzag import _alternate_with_majors, _snap_to_extremes, spreadsheet_letter


@dataclass
class _Pt:
    pos: int        # bar position
    kind: str       # "H" or "L"
    price: float


def roman(n: int) -> str:
    """1 -> i, 4 -> iv, 9 -> ix, 14 -> xiv (lower case)."""
    out = []
    for value, sym in ((1000, "m"), (900, "cm"), (500, "d"), (400, "cd"), (100, "c"), (90, "xc"),
                       (50, "l"), (40, "xl"), (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i")):
        while n >= value:
            out.append(sym)
            n -= value
    return "".join(out)


def _label(scale: str, up: bool, n: int) -> str:
    """n >= 1 is the n-th point of a count; n == 0 is an origin."""
    # Sir via the user, 2026-11-12: each new swing (a run in one direction)
    # is named A, B, C...; inside it the 10 Leg points are 1, 2, 3... and the
    # 3 Leg points i, ii, iii..., in either direction. A flip starts a new
    # swing and the count restarts at 1 (the email's "a reverse 1, 2, 3").
    if n == 0:
        return "0"
    return str(n) if scale == "big" else roman(n)


FINE_LETTERS = "abcdefghjkmnopqrstuwyz"   # no i, l, v, x: they read as 3 Leg numerals (user, 2026-12-12)


def fine_letter(n: int) -> str:
    """1 Leg label: 1 -> a, 8 -> h, 9 -> j (no i), 22 -> z, 23 -> aa ... never i, l, v or x,
    which beside the 3 Leg's i, ii, iv, v, x read as 3 Leg points (11 Apr 2025 1m)."""
    out = ""
    while n > 0:
        n, r = divmod(n - 1, len(FINE_LETTERS))
        out = FINE_LETTERS[r] + out
    return out


def swing_name(run: int) -> str:
    """Run 1 -> "A", 2 -> "B", 27 -> "AA": the name in a swing's title."""
    return spreadsheet_letter(run)


def count_swings(
    cands: list[_Pt],
    close: np.ndarray,
    scale: str = "big",
    origin: _Pt | None = None,
    high: np.ndarray | None = None,
    low: np.ndarray | None = None,
    stood: set[int] | None = None,
    walk_tail: bool = False,
) -> list[dict]:
    """
    Walk alternating candidate turning points and tag them by the rules above.

    `origin` forces the starting point and direction (used for the small count
    inside one big swing); without it the first candidate is the origin.
    Returns dicts {pos, kind, price, label, seq} in time order, where `seq`
    counts the run of one direction (1 first; +1 at every flip). The last
    point still forming is included with its would-be label.
    """
    if origin is None:
        if not cands:
            return []
        origin, cands = cands[0], cands[1:]

    out: list[dict] = []
    shown: set[int] = set()

    def emit(p: _Pt, label: str, seq: int) -> None:
        out.append({"pos": p.pos, "kind": p.kind, "price": p.price, "label": label, "seq": seq})
        shown.add(p.pos)

    seq = 1
    up = origin.kind == "L"          # a low origin starts an uptrend
    emit(origin, "0", seq)
    org = origin                     # current run's origin (protected until a first even)
    s = 1.0 if up else -1.0          # work in "v" space: odd = max, even = min
    odd_kind = "H" if up else "L"
    n = 0                            # points confirmed in this run
    last_odd: _Pt | None = None
    last_even: _Pt = org             # the protected level
    tent: _Pt | None = None
    far_odd: _Pt | None = None       # the furthest push whose even point was closed through before it was confirmed
    best_odd: _Pt | None = None      # even phase: highest odd candidate not yet closed beyond
    phase = "odd"

    def v(p: _Pt) -> float:
        return s * p.price

    def closes_beyond(a: int, b: int, level: float) -> bool:
        """Some close in bars (a, b] is beyond `level` in v space.

        Callers start at the even point's OWN bar (pos - 1): its low came first and
        its close after, so a pullback candle that closes above the last high
        already counts (real /ES 10m 2026-11-10 14:40: low 7526.50, close 7539.50
        over point 1's 7535.25 -- point 3 was lost)."""
        seg = s * close[a + 1:b + 1]
        return bool(seg.size) and bool((seg > level).any())

    def closes_back(a: int, b: int, level: float) -> bool:
        seg = s * close[a + 1:b + 1]
        return bool(seg.size) and bool((seg < level).any())

    def past(t: _Pt) -> int:
        """The last candle before price goes past t (the chart's last candle when it never does)."""
        ext = high if t.kind == "H" else low
        out = np.nonzero((ext[t.pos + 1:] > t.price) if t.kind == "H" else (ext[t.pos + 1:] < t.price))[0]
        return t.pos + int(out[0]) if out.size else len(close) - 1

    def closed_beyond_later(t: _Pt, c: _Pt, held: _Pt | None = None) -> bool:
        """The odd candidate t took out the last odd by a wick; the close beyond it came only after the
        pullback c, before price went past t and with c holding the swing -- t, the move's top, is the odd
        point (6 Jan 2022 2m: top 14:10, pullback 14:22, close above 3 at 14:46; 31-date check 2026-12-13)."""
        if high is None or low is None or last_odd is None:
            return False
        end = past(t)
        # from the pullback's OWN candle on: its close comes after its low (11 Apr 2025 1m 11:34; 31-date check 2026-12-14)
        # its own close counts: it comes after its high (5-6 Nov 2009 4h: 1188.50 closed 1175.00 under 2 at 1180.00)
        if held is not None and closes_held_before(_Pt(t.pos - 1, t.kind, t.price), end, held):
            # the pullback t would confirm was itself closed through first: that push failed
            # (21 Oct 2022 3m: 12 at 4073.25, closed 4072.75 at 13:21, over 11 only at 13:30; 2026-12-15)
            return False
        return end >= c.pos and closes_beyond(c.pos - 1, end, v(last_odd)) and not breaks(c) and not closes_held_before(c, end, last_even)

    def closes_held_before(c: _Pt, end: int, held: _Pt) -> bool:
        """A close through the held level after c and before the closing-beyond candle: the swing broke first."""
        seg = close[c.pos + 1:end + 1]
        first = np.nonzero(s * seg > v(last_odd))[0]
        seg = seg[:first[0]] if first.size else seg
        return bool(seg.size) and bool(((seg <= held.price) if up else (seg > held.price)).any())

    def stands(t: _Pt, c: _Pt) -> bool:
        """Sir: an odd point stands once a later candle closes back beyond ITS close. That close may come
        after the pullback low's own candle, as long as price has not gone past the point first (6 Jan 2022
        2m: 14:46's close back came at 14:52, the low at 14:48; 31-date check 2026-12-13)."""
        if closes_back(t.pos, c.pos, s * close[t.pos]) or (stood is not None and t.pos in stood):
            # an odd point that stood and whose pullback the next odd confirmed keeps standing after it was moved
            # onto its move's real extreme (9 Apr 2025 5m: 23:40 -> 23:55 and 12:15 -> 12:25; 31-date check 2026-12-14)
            return True
        if high is None or low is None:
            return False
        end = past(t)
        return end > c.pos and closes_back(c.pos, end, s * close[t.pos])

    def breaks(c: _Pt) -> bool:
        """Does c break the protected level (0, or the last even point)?

        Only on a CLOSE, in both directions. Sir's email has the down swing flip
        back up when the bounce "breaks AND CLOSES above" the old high. For the
        up swing it said "takes out the low" (a wick); decided 2026-11-12 to use
        a close there too -- every other rule in the email (1, 3, the flip back)
        needs a close, and the common standard is "bodies break structure, wicks
        sweep". A close AT the low counts: 2 must stay STRICTLY above 0."""
        if v(c) > v(last_even):
            return False
        # The breaking close belongs to THIS pullback: after the swing's latest
        # odd point, not anywhere since the protected level. Real /ES 3m: a
        # close equal to 0 came before the swing's first high, and a gap two
        # days later used it as the break.
        a = last_even.pos + 1
        ref = tent if (phase == "odd" and tent is not None and tent.kind == odd_kind) else last_odd
        if ref is not None and ref.pos >= a:
            # The odd candle's OWN close counts: a close is the candle's last price, after its
            # high (real /ES 25m 6 Jan 2022 09:45: high 5061.00, closed 5021.50 under 4 at 5032.00).
            a = ref.pos
        seg = close[a:c.pos + 1]
        if not seg.size:
            return False
        if up:
            return bool((seg <= last_even.price).any())
        return bool((seg > last_even.price).any())

    def flip(c: _Pt) -> None:
        nonlocal seq, up, s, odd_kind, n, last_odd, last_even, tent, phase, org, best_odd, far_odd
        best_odd = None
        # A forming odd point that already closed beyond the last odd is that swing's next number:
        # the break is its turn back (6 Jan 2022 30m: 5 at 09:30 5064.75 closed above 3 earlier, then
        # its own candle closed under 4 -- it was drawn as the next swing's "0" and the 5 was lost).
        if (tent is not None and phase == "odd" and tent.kind == odd_kind and last_odd is not None
                and v(tent) > v(last_odd) and closes_beyond(last_even.pos - 1, c.pos, v(last_odd))):
            n += 1
            emit(tent, _label(scale, up, n), seq)
            last_odd = tent
        # New origin: the top of the run that just failed.
        top = last_odd
        if tent is not None and phase == "odd" and (top is None or v(tent) > v(top)):
            top = tent
        # A push past the last odd point that no candle closed beyond is no number, but it is the run's real top:
        # the next swing starts there (11 Mar 2014 1h: 1 at 2088.25, then 2087.00; from 2088.25 the count drew
        # four swings of one point each).
        if phase == "even" and far_odd is not None and top is not None and v(far_odd) > v(top) and top.pos < far_odd.pos < c.pos:
            top = far_odd
        far_odd = None
        if top is None:
            top = org
        if n == 0 and len(out) == 1:
            # The count's first swing has no point yet: no swing ends, the start moves to the top
            # (audit 2026-12-12, real /ES 1h 16 May 2025: "0" at 19:00 5930.50 was a swing alone).
            shown.discard(org.pos)
            out.pop()
            seq -= 1
        elif n == 0 and top.pos not in shown and not any(p["seq"] == seq for p in out):
            # A swing that ended before any point of its own (its 0 is drawn as the last swing's point): its top is
            # its 1, or the chart skips its letter (12 Feb 2025 1h: C ran 6075.25 -> 6098.00 and closed through its 0
            # on that same 08:00 candle; A, B, D was drawn).
            emit(top, _label(scale, up, 1), seq)
        seq += 1
        up = not up
        s = -s
        odd_kind = "H" if up else "L"
        n = 0
        last_odd = None
        last_even = top
        org = top
        if top.pos not in shown:
            emit(top, "0", seq)
        tent = c
        phase = "odd"
        # The new swing is counted from its 0: the turns between 0 and this break (the
        # higher highs / higher lows the old swing took as its pullback) are walked again
        # in the new direction (2026-12-09, real /ES 1m 2022-01-06 10:12-12:45 showed one
        # "1" at the breaking high). `floor` only grows, so no stretch is walked twice.
        nonlocal rewind, floor
        j = next((k for k, q in enumerate(cands) if q.pos > top.pos), cur)
        if floor < j < cur:
            rewind, floor, tent = j, j, None

    def even_broke_first(t: _Pt, end: int) -> bool:
        """After the push t a candle closed through the pending even point before any closed beyond the last odd: that
        even was never protected, so a later close beyond makes no new number (23 Jun 2009 30m: 2 at 1004.50 was
        closed over at 03:00, under 1 only at 10:00; the rule of 25 Mar 2025 5m)."""
        nonlocal far_odd
        if tent is None or last_odd is None:
            return False
        beyond = np.nonzero(s * close[tent.pos:end + 1] > v(last_odd))[0]
        seg = close[t.pos:end + 1]
        through = np.nonzero((seg <= tent.price) if up else (seg > tent.price))[0]
        broke = bool(through.size) and (not beyond.size or tent.pos + int(beyond[0]) > t.pos + int(through[0]))
        if broke and beyond.size and (far_odd is None or far_odd.pos < last_odd.pos or v(t) > v(far_odd)):
            far_odd = t
        return broke

    def odd_confirmed_by(end: int) -> bool:
        """Even phase: the best odd candidate so far took out the last odd and
        some close beyond the last odd came after the even point, by bar `end`."""
        return (best_odd is not None and tent is not None and last_odd is not None
                and v(best_odd) > v(last_odd)
                and closes_beyond(tent.pos - 1, end, v(last_odd)) and not even_broke_first(best_odd, end))

    def promote_best_odd() -> None:
        """Confirm the even point; the best odd candidate becomes the forming odd."""
        nonlocal n, last_even, tent, phase, best_odd
        assert tent is not None and best_odd is not None   # every caller checks both first
        n += 1
        emit(tent, _label(scale, up, n), seq)
        last_even, tent, phase, best_odd = tent, best_odd, "odd", None

    def closed_through_held(t: _Pt, end: int) -> bool:
        """The pending even t is past the held level and some candle from the swing's last odd point through bar `end`
        closed through it: the swing has ended, even when that close came after t's own candle."""
        if last_odd is None or v(t) > v(last_even):
            return False
        seg = close[last_odd.pos:end + 1]
        return bool(((seg <= last_even.price) if up else (seg > last_even.price)).any())

    cur, rewind, floor, tail_walked = 0, None, -1, False
    while cur < len(cands):
        c = cands[cur]
        again = True
        while again:             # a candidate is looked at again after a phase change
            again = False
            is_odd = c.kind == odd_kind
            if phase == "odd":
                if is_odd:
                    if tent is None or v(c) > v(tent):
                        tent = c
                    break
                # an even-type point after a tentative odd
                if tent is None:
                    if n == 0 and v(c) < v(org) and out and out[-1]["pos"] == org.pos and out[-1]["label"] == "0":
                        # no first point yet: the origin was not the real low
                        shown.discard(org.pos)
                        out.pop()
                        emit(c, "0", seq)
                        org = last_even = c
                    elif breaks(c):
                        flip(c)
                    break
                # The close beyond the last odd may come after the top itself, up
                # to this pullback (see best_odd below).
                valid = last_odd is None or (
                    v(tent) > v(last_odd) and (closes_beyond(last_even.pos - 1, c.pos, v(last_odd))
                                               or closed_beyond_later(tent, c))
                )
                pulled_back = stands(tent, c)
                if valid and pulled_back:
                    n += 1
                    emit(tent, _label(scale, up, n), seq)
                    last_odd, tent, phase = tent, None, "even"
                    best_odd = None
                    # fall through: c is the first candidate for the pullback
                elif breaks(c) or (valid and last_odd is not None and (
                        (close[tent.pos] <= last_even.price) if up else (close[tent.pos] > last_even.price))):
                    # ... or the new odd point's own candle closed through the even point it holds, and the pullback
                    # stayed inside (23 Apr 2021 45m RTH: 3 at 4514.00 closed 4498.00 under 2 at 4499.00)
                    flip(c)
                    break
                else:
                    break

            # phase == "even"
            if not is_odd:
                # A close beyond the last odd may have come AFTER the best odd
                # candidate and before this pullback: real /ES 3m 2026-11-09,
                # 7 = 7598, 8 = 14:54 7575.75, 15:15 wicked to 7600.50, 15:24
                # closed at 7598.75 -- that makes 9, and this low is its pullback.
                if odd_confirmed_by(c.pos - 1) or (
                        best_odd is not None and tent is not None and last_odd is not None and c.pos > best_odd.pos
                        and v(best_odd) > v(last_odd) and closed_beyond_later(best_odd, c, tent)):
                    promote_best_odd()
                    again = True
                    continue     # look at c again, now as the pullback of the new odd
                # A real turn back with no close beyond yet: that push failed, and
                # the next push is judged on its own -- "takes out AND closes
                # beyond" is one move (real /ES 3m 2026-11-10: 10:48 wicked under
                # point 3, bounced 26 points, and only the NEXT push closed beyond).
                # The three structure flips of 2026-12-09/10 (xv, vi and the forward-leg turn) were
                # removed after the audit of 2026-12-11: they cut ranges into swings that stop at 1
                # (45% of 1m swings).
                if best_odd is not None and c.pos > best_odd.pos:
                    best_odd = None
                if breaks(c):
                    flip(c)
                elif tent is None or v(c) < v(tent):
                    tent = c
                break
            if tent is None:
                break
            if high is not None and closed_through_held(tent, c.pos) and not odd_confirmed_by(c.pos):
                flip(tent)                   # 15 Feb 2022 5m: 15:50 wicked over 4, 15:55 closed over it
                again = rewind is None       # this candidate is then the new swing's
                continue
            assert last_odd is not None   # the even phase begins only once an odd point exists
            if v(c) > v(last_odd) and closes_beyond(tent.pos - 1, c.pos, v(last_odd)) and not (
                    best_odd is not None and even_broke_first(best_odd, c.pos)):
                # The new odd point is the TOP of the move since the even point,
                # even when the candle that closed beyond came later and lower.
                if best_odd is None and high is not None and low is not None:
                    # a candle closed through the pending even point before this push confirmed it, with no turn of its
                    # own there (28 May 2014 45m RTH: 2 at 2128.50, 2127.75 closed under it at 15:15): the even is there
                    first = tent.pos + int(np.nonzero(s * close[tent.pos:c.pos + 1] > v(last_odd))[0][0])
                    seg = close[tent.pos + 1:first]
                    if seg.size and bool(((seg <= tent.price) if up else (seg > tent.price)).any()):
                        ext = (low if up else high)[tent.pos + 1:first]
                        j = tent.pos + 1 + int(np.argmin(ext) if up else np.argmax(ext))
                        deeper = _Pt(j, tent.kind, float(ext[j - tent.pos - 1]))
                        if v(deeper) < v(tent) and not breaks(deeper):
                            tent = deeper
                if best_odd is None or v(c) >= v(best_odd):
                    best_odd = c
                promote_best_odd()
            elif best_odd is None or v(c) > v(best_odd):
                best_odd = c
            break
        cur, rewind = (rewind, None) if rewind is not None else (cur + 1, None)
        if cur == len(cands) and phase == "even" and tent is not None and high is not None \
                and closed_through_held(tent, len(close) - 1) and not odd_confirmed_by(len(close) - 1):
            flip(tent)                       # no turn after it yet: the chart's last candles closed through
            cur, rewind = (rewind, None) if rewind is not None else (cur, None)
        # The chart's last move, after its last turn, closes through the held level with no turn back yet: its
        # extreme is walked as the next candidate, so the swing ends there as it will once the turn comes
        # (asked for by calc_swing_count only when the chart still showed the old swing, see _closed_through_at_end).
        if walk_tail and cur == len(cands) and not tail_walked and high is not None and low is not None and cands:
            ref = tent if (phase == "odd" and tent is not None and tent.kind == odd_kind) else last_odd
            k = cands[-1].pos
            if ref is not None and k > ref.pos and k + 1 < len(close) and not odd_confirmed_by(len(close) - 1):
                seg = close[k + 1:]
                tail = low[k + 1:] if up else high[k + 1:]
                j = k + 1 + int(np.argmin(tail) if up else np.argmax(tail))
                if bool(((seg <= last_even.price) if up else (seg > last_even.price)).any()):
                    tail_walked = True
                    cands = cands + [_Pt(j, "L" if up else "H", float(low[j] if up else high[j]))]

    # The chart's end: a close through the held level after the swing's top ends the swing even with no turn
    # confirmed yet -- the move beyond is the next swing's forming 1 (14-15 Feb 2022 4h RTH: two green candles
    # closed 25 and 45 pts above 0 and the chart still showed the swing falling; 31-date check 2026-12-13).
    # Only when no turn came after the top: a later turn is walked by the loop itself.
    if high is not None and low is not None and out:
        ref = tent if (phase == "odd" and tent is not None and tent.kind == odd_kind) else last_odd
        top_pos = ref.pos if ref is not None else last_even.pos
        if not any(q.pos > top_pos for q in cands) and top_pos + 1 < len(close):
            seg = close[top_pos:]
            if bool(((seg <= last_even.price) if up else (seg > last_even.price)).any()):
                ext = low if up else high
                tail = ext[top_pos + 1:]
                j = top_pos + 1 + int(np.argmin(tail) if up else np.argmax(tail))
                beyond = _Pt(j, "L" if up else "H", float(ext[j]))
                if (beyond.price < last_even.price) if up else (beyond.price > last_even.price):
                    # the forming odd point first stands as the swing's next number, as when a pullback comes in
                    if phase == "odd" and tent is not None and tent.kind == odd_kind:
                        valid = last_odd is None or (v(tent) > v(last_odd) and (
                            closes_beyond(last_even.pos - 1, beyond.pos, v(last_odd)) or closed_beyond_later(tent, beyond)))
                        if valid and stands(tent, beyond):
                            n += 1
                            emit(tent, _label(scale, up, n), seq)
                            last_odd, tent, phase = tent, None, "even"
                    flip(beyond)

    # The chart's last candles: a close already past the last odd point makes the next odd point,
    # forming at the furthest close since the even point (moved onto the real high / low after),
    # even before a turn back gives it a candidate (random check 2026-12-12, 7 Jun 2010 30m RTH:
    # closed below 1 at 15:00, but the chart stopped at 2).
    if phase == "even" and tent is not None and last_odd is not None and tent.pos + 1 < len(close):
        tail = s * close[tent.pos + 1:]
        j = tent.pos + 1 + int(np.argmax(tail))
        if s * close[j] > v(last_odd) and (best_odd is None or s * close[j] > v(best_odd)):
            best_odd = _Pt(j, odd_kind, float(close[j]))
    if phase == "even" and odd_confirmed_by(len(close) - 1):
        promote_best_odd()
        # ... and a close after that new odd point, back through the even point it holds, ends the swing too
        # (6 Jun 2017 20m RTH: 3 at 2743.50, then 2735.50 closed at 2 -- the chart still showed the swing rising).
        if high is not None and low is not None and tent is not None and tent.pos + 1 < len(close):
            back = close[tent.pos + 1:]
            tail = (low if up else high)[tent.pos + 1:]
            j = tent.pos + 1 + int(np.argmin(tail) if up else np.argmax(tail))
            if bool(((back <= last_even.price) if up else (back > last_even.price)).any()):
                flip(_Pt(j, "L" if up else "H", float((low if up else high)[j])))
    if tent is not None:
        emit(tent, _label(scale, up, n + 1), seq)
    out.sort(key=lambda d: d["pos"])
    return out


def _trigger_turns(open_: np.ndarray, high: np.ndarray, low: np.ndarray, close: np.ndarray,
                   deviation: float) -> list[_Pt]:
    """
    Turning points by sir's candle-close trigger (2026-11-13), the same for highs
    and lows in either direction:

      HIGH  a red candle closes below the close of the last green candle; the
            point is the highest wick of the move, through that red candle.
      LOW   a green candle closes above the close of the last red candle; the
            point is the lowest wick of the move, through that green candle.

    Green = close above open, red = close below open; a doji is neither.
    Highs and lows alternate. A new high before any low has confirmed means the
    move had not turned: the higher one stands (lows the same). A turn smaller
    than `deviation` (0.10% for 10 Leg, 0.05% for 3 Leg) is not counted.
    """
    pts: list[_Pt] = []
    last_green = last_red = None

    def turn_from_last(p2: _Pt) -> bool:
        """p2 is a real turn from the last point: on the other side of it (a low below the high, a high above
        the low) and at least the size away (14 Feb 2022 4h RTH: a low moved past a wide candle sat 16 pts
        ABOVE the high it turned from; 31-date check 2026-12-13)."""
        side = (p2.price < pts[-1].price) if p2.kind == "L" else (p2.price > pts[-1].price)
        return side and abs(p2.price - pts[-1].price) >= deviation * pts[-1].price

    def add(kind: str, k: int) -> None:
        # The ABSOLUTE extreme of the move, from just after the last point through
        # the trigger -- covers the green/red pair sir names, and a lower low one
        # candle earlier is not missed (real /ES 5m 2026-11-10: 10:50 at 7503.75
        # vs the pair's 7505.50, the very spot sir flagged on 2026-11-12).
        if not pts:
            start = 0
        elif pts[-1].kind != kind:
            start = pts[-1].pos + 1
        else:                                        # the same move went further
            start = pts[-2].pos + 1 if len(pts) > 1 else 0
        if start > k:
            return
        seg = high[start:k + 1] if kind == "H" else low[start:k + 1]
        j = start + int(np.argmax(seg) if kind == "H" else np.argmin(seg))
        p = _Pt(j, kind, float(seg[j - start]))
        # Price went past the last point before turning into this one, and no close confirmed it (the day's last candle,
        # then a gap up: 16 May 2023 15m, low 4397.25 at 15:45 under the 4408.75 point): the last point is that extreme.
        if pts and pts[-1].kind != kind and j - pts[-1].pos > 1:
            q0 = pts[-1].pos + 1
            back = low[q0:j] if kind == "H" else high[q0:j]
            m0 = q0 + int(np.argmin(back) if kind == "H" else np.argmax(back))
            if (back[m0 - q0] < pts[-1].price) if kind == "H" else (back[m0 - q0] > pts[-1].price):
                pts[-1] = _Pt(m0, pts[-1].kind, float(back[m0 - q0]))
        # A wide candle: the last point's OWN candle went on beyond this one (a
        # red candle, its high and then its low) and closed there. One candle holds one point, so the
        # true extreme takes that candle and the last point moves to the best
        # candle before it in its move -- the wide candle's wick past it never
        # closed there. With no candle before it, the last point was no turn.
        # Real /ES 1D 2025-06-13 (6045 down to 5927.50) and 1W 2025-07-28.
        if pts and pts[-1].kind != kind:
            q = pts[-1].pos
            after = (close[q] > open_[q]) if kind == "H" else (close[q] < open_[q])   # came after the point
            # ... and CLOSED beyond it: a wick alone does not count (real /ES 1h
            # 2026-11-11 09:00 wicked to 7593.25 but closed 7608.25, above the low).
            if after and ((close[q] > p.price) if kind == "H" else (close[q] < p.price)):
                # never back onto the stretch's first candle: within a leg that is the 10 Leg point's
                # own candle (24 Feb 2022 1m: the 13:20 low moved onto 5's candle and was lost, 2026-12-13)
                lo_ = pts[-2].pos + 1 if len(pts) > 1 else 1
                p = _Pt(q, kind, float(high[q] if kind == "H" else low[q]))
                if q > lo_:
                    other = low[lo_:q] if kind == "H" else high[lo_:q]
                    m = lo_ + int(np.argmin(other) if kind == "H" else np.argmax(other))
                    moved = _Pt(m, pts[-1].kind, float(other[m - lo_]))
                    # Moving back would leave the last point's real extreme for a worse price: it keeps
                    # its candle and this one takes the best candle after it (9 Mar 2022 1m: the 00:35
                    # low 4535.25 went back to 00:33's 4536.75 and its bounce vanished, 2026-12-13).
                    worse = (moved.price > pts[-1].price) if pts[-1].kind == "L" else (moved.price < pts[-1].price)
                    if worse and k > q:
                        seg2 = high[q + 1:k + 1] if kind == "H" else low[q + 1:k + 1]
                        j2 = q + 1 + int(np.argmax(seg2) if kind == "H" else np.argmin(seg2))
                        p2 = _Pt(j2, kind, float(seg2[j2 - q - 1]))
                        if turn_from_last(p2):
                            pts.append(p2)
                            return
                    if abs(p.price - moved.price) < deviation * moved.price:
                        # too small once moved back -- the other way first: the last point keeps its
                        # candle and this one takes the best candle after it (10 Mar 2022 3m: 04:15 low
                        # 4617.00, 04:18 high 4619.75 was deleted, 2026-12-13)
                        beyond = len(pts) > 1 and ((p.price > pts[-2].price) if kind == "H" else (p.price < pts[-2].price))
                        if k > q and not beyond:
                            seg2 = high[q + 1:k + 1] if kind == "H" else low[q + 1:k + 1]
                            j2 = q + 1 + int(np.argmax(seg2) if kind == "H" else np.argmin(seg2))
                            p2 = _Pt(j2, kind, float(seg2[j2 - q - 1]))
                            if turn_from_last(p2):
                                pts.append(p2)
                                return
                        pts.pop()                    # too small a turn once moved: no turn
                        add(kind, k)
                        return
                    pts[-1] = moved
                    pts.append(p)
                else:
                    # No candle before it in its move: the last point keeps its candle and this one
                    # takes the best candle after it, when that is still a turn (6 Jan 2022 20m: a
                    # 7.5 pt pullback at 22:20 vanished with the high its own candle made, 2026-12-13).
                    beyond = len(pts) > 1 and ((p.price > pts[-2].price) if kind == "H" else (p.price < pts[-2].price))
                    if k > q and not beyond:   # past the point before, the move went on: it extends
                        seg2 = high[q + 1:k + 1] if kind == "H" else low[q + 1:k + 1]
                        j2 = q + 1 + int(np.argmax(seg2) if kind == "H" else np.argmin(seg2))
                        p2 = _Pt(j2, kind, float(seg2[j2 - q - 1]))
                        if turn_from_last(p2):
                            pts.append(p2)
                            return
                        wrong_side = (p2.price >= pts[-1].price) if kind == "L" else (p2.price <= pts[-1].price)
                        if not wrong_side:
                            # too small for now: the point stays and a later trigger places the turn
                            # (14 Feb 2022 3m: 12:12's high was dropped at 12:15, the dip went on to 12:18)
                            return
                        # on the wrong side of the last point: that point was no turn (no candle before it)
                    pts.pop()
                    add(kind, k)
                return
        if not pts:
            pts.append(p)
        elif pts[-1].kind == kind:                   # the same move went further
            if (p.price > pts[-1].price) if kind == "H" else (p.price < pts[-1].price):
                # A full move back lies between the two, ended by a gap and not by a close (red candles to
                # the day's end: 16 May 2023 5m RTH, 4413.50 -> 4397.25 -> 4419.00): that extreme is a turn of its own.
                q0 = pts[-1].pos + 1
                back = low[q0:p.pos] if kind == "H" else high[q0:p.pos]
                if len(back):
                    m0 = q0 + int(np.argmin(back) if kind == "H" else np.argmax(back))
                    mid = _Pt(m0, "L" if kind == "H" else "H", float(back[m0 - q0]))
                    # The gap itself stands in for the confirming candle: an open at least the size away from the close
                    # before it. Without one, a dip of red candles only is no turn (14 Feb 2022 5m 14:15, 4713.75).
                    sg = 1 if kind == "H" else -1
                    gap = any((open_[g] - close[g - 1]) * sg >= deviation * close[g - 1] for g in range(m0 + 1, p.pos + 1))
                    if deviation > 0 and gap and turn_from_last(mid) and abs(p.price - mid.price) >= deviation * mid.price:
                        pts.extend([mid, p])
                        return
                pts[-1] = p
        elif abs(p.price - pts[-1].price) >= deviation * pts[-1].price:
            pts.append(p)

    for k in range(len(close)):
        if close[k] < open_[k]:
            if last_green is not None and close[k] < close[last_green]:
                add("H", k)
            last_red = k
        elif close[k] > open_[k]:
            if last_red is not None and close[k] > close[last_red]:
                add("L", k)
            last_green = k
    return pts


def _candidates(open_: pd.Series, high: pd.Series, low: pd.Series, close: pd.Series,
                deviation: float) -> list[_Pt]:
    pts = _trigger_turns(open_.to_numpy(float), high.to_numpy(float), low.to_numpy(float),
                         close.to_numpy(float), deviation)
    if not pts:
        return []
    # The email starts every count at Point 0, "the absolute swing low where the
    # upward move begins": the lowest low up to the first turn replaces a first
    # low, or comes before a first high.
    f = pts[0]
    j = int(np.argmin(low.to_numpy()[: f.pos + 1]))
    start = _Pt(j, "L", float(low.iloc[j]))
    if f.kind == "L":
        if start.price < f.price:
            pts[0] = start
        # A chart that opens falling: the highest high before that first low is the 0 of a
        # falling swing, when the fall is a 10 Leg move -- the mirror of the start low below
        # (16 May 2023 1m: 4430 -> 4410 over nine hours had no point at all, 2026-12-13).
        # from the candles BEFORE the low's own: an outside candle's high came after its low (12 Oct 2022
        # 1h: 20:00 low 3937.75 then high 3957.75 hid the fall from 18:00 3949.50, 2026-12-13)
        k = int(np.argmax(high.to_numpy()[: pts[0].pos])) if pts[0].pos else 0
        if k < pts[0].pos and float(high.iloc[k]) - pts[0].price >= deviation * float(high.iloc[k]):
            pts.insert(0, _Pt(k, "H", float(high.iloc[k])))
    elif j < f.pos and f.price - start.price >= deviation * start.price:
        # ... only when that first rise is a 10 Leg move; a smaller one is no leg, and the count
        # starts at the first high (full check 2026-12-13, 29 Jan 2008 5m: 0 -> 1 was 1.25 pts).
        pts.insert(0, start)
    return pts


def _frame(points: list[dict], index: pd.Index, swing_of, big: list[tuple], hlc: tuple,
           coarser: list[tuple] = ()) -> pd.DataFrame:
    """big: the 10 Leg points as (candle, H/L, price); hlc: the high, low and close arrays."""
    if not points:
        return pd.DataFrame(columns=["price", "type", "swing", "sub", "label", "structure"])
    df = pd.DataFrame(
        {"price": [p["price"] for p in points], "type": [p["kind"] for p in points],
         "swing": [swing_of(p) for p in points], "label": [p["label"] for p in points]},
        index=index[[p["pos"] for p in points]],
    )
    df["sub"] = df.groupby("swing").cumcount()
    df["structure"] = market_structure([_at(p) for p in points], big, *hlc, coarser)
    return df[["price", "type", "swing", "sub", "label", "structure"]]



def _confirmer(open_: pd.Series, close: pd.Series):
    """confirmed(kind, at, until): does a candle from `at` through `until` confirm that turn by sir's trigger (a low: a
    green candle closing over the last red close; a high: a red one under the last green close)?"""
    o, c, pos = open_.to_numpy(float), close.to_numpy(float), {t: i for i, t in enumerate(close.index)}

    def confirmed(kind: str, at, until) -> bool:
        want = 1 if kind == "L" else -1                       # the confirming candle's colour
        i = pos[at]
        last = next((c[k] for k in range(i - 1, -1, -1) if (c[k] - o[k]) * want < 0), None)
        for k in range(i, pos[until] + 1):
            body = (c[k] - o[k]) * want
            if body > 0 and last is not None and (c[k] - last) * want > 0:
                return True
            if body < 0:
                last = c[k]
        return False
    return confirmed


def _fit_turns(majors: pd.DataFrame, minors: pd.DataFrame, high: pd.Series, low: pd.Series,
               deviation: float = 0.0, confirmed=None) -> list:
    """_fit_moved, unless moving a turn on costs other turns: then that turn and its partner are dropped
    instead (17 Dec 2013 10m: a 1.25 pt wiggle beside point 2 pushed the next dip and its bounce,
    1988.50 / 1990.00, off the chart; 15-year check 2026-12-16)."""
    pts, moved = _fit_moved(majors, minors, high, low, deviation, confirmed)
    if moved:
        kept, _ = _fit_moved(majors, minors, high, low, deviation, confirmed, move=False)
        if len(kept) > len(pts):
            return kept
    return pts


def _fit_moved(majors: pd.DataFrame, minors: pd.DataFrame, high: pd.Series, low: pd.Series,
               deviation: float = 0.0, confirmed=None, move: bool = True) -> tuple[list, bool]:
    """Majors and minors alternating, each minor on the real extreme between its neighbours. A turn on
    a candle its neighbour holds moves to the best candle beside it; with none it goes (2026-12-13)."""
    pts = _alternate_with_majors(majors, minors, keep_shared=True)
    at = lambda bt, kind: (bt, kind, float(high.loc[bt] if kind == "H" else low.loc[bt]), False)
    best = lambda span, kind: high.loc[span].idxmax() if kind == "H" else low.loc[span].idxmin()
    gone, shifted = set(), []
    for i in range(1, len(pts)):
        t, kind, _, major = pts[i]
        if major or pts[i - 1][0] != t:
            continue
        nxt = pts[i + 1][0] if i + 1 < len(pts) else None
        span = high.index[(high.index > t) & ((high.index < nxt) if nxt is not None else True)]
        if len(span):            # the best candle beside it, even a shade less extreme than the shared one
            pts[i] = at(best(span, kind), kind)
            continue
        # No room before the next turn, on the very next candle: this turn takes that candle and the
        # next one moves on past it -- dropped, the dip and its bounce both vanished (6 Jan 2022 1m
        # 11:16-11:18, a 5 pt bounce with no point at any level; 31-date check 2026-12-13).
        # ... and on, one by one, while each next candle is taken too (5 Jan 2022 35m: three turns in a row).
        moved = list(pts)
        j, ok = i, False
        while move and j + 1 < len(moved) and not moved[j + 1][3]:
            moved[j] = at(moved[j + 1][0], moved[j][1])
            nn = moved[j + 2][0] if j + 2 < len(moved) else None
            span2 = high.index[(high.index > moved[j][0]) & ((high.index < nn) if nn is not None else True)]
            if len(span2):
                moved[j + 1] = at(best(span2, moved[j + 1][1]), moved[j + 1][1])
                shifted.append((i, pts[i][2], pts[i + 1][2]))
                ok = True
                break
            j += 1
        if ok:
            pts[:] = moved
            continue
        gone.add(i)
    if gone:
        kept = [p for j, p in enumerate(pts) if j not in gone and not p[3]]
        rest = pd.DataFrame({"type": [p[1] for p in kept], "price": [p[2] for p in kept]}, index=[p[0] for p in kept])
        pts = _snap_to_extremes(_alternate_with_majors(majors, rest), high, low)
    else:
        pts = _snap_to_extremes(pts, high, low)
        # A turn moved on from its point's candle must be a turn there too: a close confirms it before the next point
        # (3 Jun 2024 5m: 12:50 / 12:55, two red candles inside the fall to 7). Else it goes with its partner.
        # One that stays about where it was is the same turn drawn a candle later (11 Feb 2022 1m, an 8 pt bounce).
        for i, turn, partner in reversed(shifted):
            if confirmed is None or i + 1 >= len(pts) or pts[i][3] or pts[i + 1][3]:
                continue
            past = (turn - pts[i][2]) if pts[i][1] == "L" else (pts[i][2] - turn)
            if past >= abs(partner - turn) and not confirmed(pts[i][1], pts[i][0], pts[i + 1][0]):
                del pts[i:i + 2]
                pts = _snap_to_extremes(pts, high, low)
    # A move under the level's size after the moves above is no turn: the small point and its partner
    # go, keeping the extremes (10 Mar 2022 2m: ii 2.25 pts over i, 3 Leg size 2.31, 2026-12-13).
    while deviation > 0:
        k = next((i for i in range(1, len(pts)) if not pts[i][3] and not pts[i - 1][3]
                  and abs(pts[i][2] - pts[i - 1][2]) < deviation * pts[i - 1][2]), None)
        if k is None:
            k = next((i for i in range(1, len(pts)) if not pts[i][3]
                      and abs(pts[i][2] - pts[i - 1][2]) < deviation * pts[i - 1][2]), None)
            if k is None:
                break
            nb = k + 1 if k + 1 < len(pts) and not pts[k + 1][3] else None
            if nb is None:
                if k == len(pts) - 1:
                    # the chart's newest point, a move under the size from the point before it: no turn
                    # (6 Jan 2022 2m: 3 Leg "i" 1.50 pts under 10 Leg 4, size 2.52; 2026-12-13)
                    del pts[k]
                    continue
                break
            del pts[k:nb + 1]
        else:
            del pts[k - 1:k + 1]
        pts = _snap_to_extremes(pts, high, low)
    return pts, bool(shifted)


def _one_line_bounces(seq: list[tuple]) -> list[tuple]:
    """Sir (phone, 2026-12-13): a bounce of five or more waves one way -- every low at or above the low before,
    every high at or above the high before (the mirror for a fall) -- is ONE 3 Leg line, from its starting low
    to its last high; the waves inside stay as 1 Leg. Points are (time, kind, price, is_major); a major point
    inside a bounce is never dropped (the bounce is then left as it is)."""
    out = list(seq)
    i = 0
    while i < len(out) - 5:
        up = out[i][1] == "L"
        ge = (lambda x, y: x >= y) if up else (lambda x, y: x <= y)
        last_same, last_other, end = out[i][2], None, None
        for k in range(i + 1, len(out)):
            price, same = out[k][2], out[k][1] == out[i][1]
            if same:
                if not ge(price, last_same):
                    break
                last_same = price
            else:
                if last_other is not None and not ge(price, last_other):
                    break
                last_other, end = price, k
        if end is not None and end - i >= 5 and not any(out[k][3] for k in range(i + 1, end)):
            out = out[:i + 1] + out[end:]
        i += 1
    return out


def _fit_inside(found: list[dict], a: dict, b: dict | None, high: pd.Series, low: pd.Series, parent: int,
                deviation: float = 0.0, confirmed=None) -> list[dict]:
    """
    The small points of one big move, fitted between its two big points and
    numbered i, ii, iii in order.

    Counted on their own, the small points ignored the big points around them:
    the chart drew "3" and "i" side by side as two highs, and some small points
    sat beside the real turn (real /ES 2026-11-12: 49 back-to-back same-side
    points over 4 days of 1m). So, as for the old 3 Leg (zigzag.py), the line
    must go high, low, high through big and small points together, each small
    point on the real extreme candle between its neighbours. Big points never
    move. Numbering then runs i, ii, iii through the move, as in sir's figure.
    """
    if not found:
        return []
    idx = high.index
    ends = [a] + ([b] if b is not None else [])
    majors = pd.DataFrame({"type": [e["kind"] for e in ends], "price": [e["price"] for e in ends]},
                          index=idx[[e["pos"] for e in ends]])
    minors = pd.DataFrame({"type": [p["kind"] for p in found], "price": [p["price"] for p in found]},
                          index=idx[[p["pos"] for p in found]])
    pts = _fit_turns(majors, minors, high, low, deviation, confirmed)
    # The snap above works between two neighbours, so the last point of the still-open final
    # leg was never moved (11 Apr 2025 45m: 3 Leg i at 5386.75 when 13:30 made 5372.00).
    # Back only, onto the extreme since the point before it -- as the 10 Leg points.
    if b is None:
        pts = _last_onto_extreme(pts, high, low)
    # Every 3 Leg swing inside the leg is numbered, i, ii, iii ... with no gaps (sir, 2026-12-12,
    # 7 Apr 2025 1m: a filter that dropped 3 Leg turns against the leg's direction left them as
    # 1 Leg letters and gaps in the count -- removed).
    merged = _one_line_bounces(pts)
    if len(merged) != len(pts):
        # a dropped point's candle can hold a deeper wick for its neighbour: back onto the real extremes
        ends_at = [p[0] for p in merged]
        merged = _snap_to_extremes(merged, high, low)
        if b is None:   # the newest point has no next one to snap against (4 Sep 2024 45m: 5516.75, real low 5515.00)
            merged = _last_onto_extreme(merged, high, low)
        # In the still-open last leg, a line whose end went back to an earlier candle ends there: the waves after it are turns of their own
        # (4 Aug 2015 45m: i back at 13:45 2339.25, and the 8.5 pt bounce after it had no number; 2026-12-16).
        out: list[tuple] = []
        for k, (q, was) in enumerate(zip(merged, ends_at) if b is None else []):
            out.append(q)
            stop = merged[k + 1][0] if k + 1 < len(merged) else None
            rest = [x for x in pts if q[0] < x[0] <= was and not x[3] and (stop is None or x[0] < stop)]
            rest = rest[1:] if rest and rest[0][1] == q[1] else rest
            if confirmed is not None:
                # each of them closed back by the chart's end (2 Sep 2019 20m: 3181.50 and 3186.75 on the last two candles)
                rest = rest[:next((j for j, x in enumerate(rest) if not confirmed(x[1], x[0], idx[-1])), len(rest))]
            rest = rest[:len(rest) // 2 * 2]
            out += rest
            if rest:
                # From here every wave is judged again as it was, not the lines already joined: two falls with a higher
                # bounce between them read as one (3 Jul 2008 10m: 1373.75, then 1374.00; 15-year check 2026-12-21).
                out += [x for x in pts if x[0] > was and not x[3]]
                break
        if len(out) > len(merged):
            merged = _snap_to_extremes(_one_line_bounces(out), high, low)      # the waves put back may be one line too
            merged = _last_onto_extreme(merged, high, low)
    pts = merged
    kept = [p for p in pts if not p[3]]
    return [{"pos": int(idx.get_loc(t)), "kind": k, "price": float(pr), "label": roman(n), "seq": parent}
            for n, (t, k, pr, _) in enumerate(kept, start=1)]


def _last_onto_extreme(pts: list[tuple], high: pd.Series, low: pd.Series) -> list[tuple]:
    """The still-open last point (time, kind, price, is_major) moved back onto the highest high /
    lowest low since the point before it: the trigger confirms a turn a candle or two late, and
    with no next point the snap between neighbours never moves the last one."""
    if len(pts) < 2 or pts[-1][3]:
        return pts
    t, kind, price, _ = pts[-1]
    span = high.index[(high.index > pts[-2][0]) & (high.index <= t)]
    if len(span):
        bt = high.loc[span].idxmax() if kind == "H" else low.loc[span].idxmin()
        bp = float(high.loc[bt] if kind == "H" else low.loc[bt])
        if (bp > price) if kind == "H" else (bp < price):
            pts = pts[:-1] + [(bt, kind, bp, False)]
    return pts


def _onto_real_extremes(big: list[dict], h: np.ndarray, lo: np.ndarray, c: np.ndarray) -> list[dict]:
    """
    Each 10 Leg point put on the real extreme of its own leg (swing report for sir, 2026-12-07:
    132 of 5,608 points over 31 dates sat a candle or two off; 7 Apr 2025 1h 136.50 points).

    BACK: sir's trigger confirms a turn a candle or two after it happens, so the point could
    sit on the later, shallower confirming candle; it moves back to the highest high (lowest
    low) since the previous point.
    FORWARD too, on a wick or a close: the point is the lowest low / highest high of its own
    leg (sir on Zoom, 2026-12-12, 11 Apr 2025 1m: 3 at 5372.00 while 13:21 wicked to 5368.00 --
    the lower low was drawn as a 3 Leg "ii" below the 10 Leg 3). Only the swing's END needs a
    close beyond the held level; where a point sits is its leg's real extreme.
    The neighbouring points' own candles are left out: an outside candle can be one point's
    low and carry a higher high from before that low.
    """
    n = len(h)
    # Repeated until nothing moves: a point moving widens its neighbours' legs (24 Feb 2022 3m:
    # the low after high 13 moved on, which brought a close above 13 into 13's leg).
    for _ in range(5):
        moved = False
        for k, p in enumerate(big):
            hi = p["kind"] == "H"
            ext = h if hi else lo
            start = big[k - 1]["pos"] + 1 if k else 0
            stop = big[k + 1]["pos"] if k + 1 < len(big) else n
            # Forward only while price stays inside the leg: past a candle beyond the PREVIOUS point
            # the move has left it (6 Jan 2022 1h: 1 at 23:00 moved past the 09:00 wick over its 0 to a
            # 10:00 wick and dragged the points before it along -- the night became two points; sir's
            # 11 Apr 2025 1m move 13:19 -> 13:21 stays under its 2, 2026-12-13).
            if k:
                prev = big[k - 1]["price"]
                out = np.nonzero((lo[p["pos"] + 1:stop] < prev) if hi else (h[p["pos"] + 1:stop] > prev))[0]
                if out.size:   # that candle itself still counts: its high (low) came before its close
                    stop = p["pos"] + 2 + int(out[0])
            # ... nor past a candle beyond the NEXT point: that candle is the next point's leg (14 Feb 2022 3m RTH:
            # 9 jumped over the 15:45 low that was lower than 10 -- 31-date check 2026-12-13)
            if k + 1 < len(big):
                nxt_p = big[k + 1]["price"]
                deeper = np.nonzero((lo[p["pos"] + 1:stop] < nxt_p) if hi else (h[p["pos"] + 1:stop] > nxt_p))[0]
                if deeper.size:
                    stop = min(stop, p["pos"] + 1 + int(deeper[0]))
            if stop - start < 1:
                continue
            seg = ext[start:stop]
            j = int(np.argmax(seg)) if hi else int(np.argmin(seg))
            at, best = start + j, float(seg[j])
            if not ((best > p["price"]) if hi else (best < p["price"])):
                continue
            p["pos"], p["price"], moved = at, best, True
        if not moved:
            break
    return big


def _last_odd_closed_beyond(big: list[dict], h: np.ndarray, lo: np.ndarray, c: np.ndarray) -> list[dict]:
    """Each finished swing's LAST odd point, judged against the odd point before it AS DRAWN (after the points were
    moved onto their real extremes): it must take it out AND a candle must close beyond it -- from the even point
    between them until price goes past this one. One that never closed beyond is no new number of its swing: it is
    where the next swing starts, its "0" (25 Mar 2025 15m: 5 at 14:45 wicked 1 pt under the drawn 3 at 14:00 and
    never closed under it; it read "5", judged against the 13:15 low that 3 was moved from; 31-date check)."""
    big = [dict(q) for q in big]
    for k, p in enumerate(big[:-1]):
        nxt = big[k + 1]
        if nxt["seq"] == p["seq"] or not p["label"].isdigit():
            continue
        n = int(p["label"])
        if n < 3 or n % 2 == 0:
            continue
        swing = [q for q in big[:k] if q["seq"] == p["seq"]]
        before = next((q for q in reversed(swing) if q["label"] == str(n - 2)), None)
        even = next((q for q in reversed(swing) if q["label"] == str(n - 1)), None)
        if before is None or even is None:
            continue
        up = p["kind"] == "H"
        past = np.nonzero((h[p["pos"] + 1:] > p["price"]) if up else (lo[p["pos"] + 1:] < p["price"]))[0]
        end = p["pos"] + int(past[0]) if past.size else len(c) - 1
        seg = c[even["pos"]:end + 1]
        if not bool(((seg > before["price"]) if up else (seg < before["price"])).any()):
            p["label"], p["seq"] = "0", nxt["seq"]
    return big


def _drop_unprotected_pair(big: list[dict], c: np.ndarray) -> list[dict]:
    """The last odd and even points of a swing that ended at a "0" further on: when a candle closed through that even
    point before any closed beyond the odd one, the even was never protected, and the "0" is the odd point's real
    high / low (the rule of 25 Mar 2025 5m; 11 Mar 2014 1h: 1 at 2088.25, 2 at 2091.50, 0 at 2087.00)."""
    big = [dict(q) for q in big]
    k = 2
    while k < len(big):
        odd, even, zero = big[k - 2:k + 1]
        if (zero["label"] == "0" and even["label"].isdigit() and int(even["label"]) >= 2 and int(even["label"]) % 2 == 0
                and odd["seq"] == even["seq"] == zero["seq"] - 1):
            s = 1.0 if zero["kind"] == "H" else -1.0
            beyond = np.nonzero(s * c[even["pos"]:] > s * odd["price"])[0]
            through = np.nonzero((c[zero["pos"]:] <= even["price"]) if s > 0 else (c[zero["pos"]:] > even["price"]))[0]
            if s * zero["price"] > s * odd["price"] and through.size and (
                    not beyond.size or even["pos"] + int(beyond[0]) > zero["pos"] + int(through[0])):
                big[k - 2:k + 1] = [{**zero, "label": odd["label"], "seq": odd["seq"]}]
                k = max(2, k - 2)
                continue
        k += 1
    return big


def _drop_small_pair(big: list[dict], deviation: float) -> list[dict]:
    """Two neighbouring points less than a 10 Leg move apart, once both sit on their real highs / lows, with price
    going on past the first of them: no turn, the two go and the swings are judged again without them
    (5 Jul 2010 30m: 1 and 2 were 1.00 pt apart; 28 Dec 2011 25m: 1.25)."""
    big = list(big)
    k = 0
    while k + 2 < len(big):
        a, b, d = big[k:k + 3]
        if abs(b["price"] - a["price"]) < deviation * a["price"] - 1e-9 and (
                (d["price"] > a["price"]) if a["kind"] == "H" else (d["price"] < a["price"])):
            del big[k:k + 2]
            continue
        k += 1
    return big


def _restart_past_held(big: list[dict], c: np.ndarray) -> list[dict]:
    """The newest point, moved onto the leg's real extreme after the count, can land past the
    level its swing must hold (the last even point, or the swing's 0). A close beyond that level
    after the swing's last odd point ends the swing by the count's own rule, so the newest point
    starts the next swing as its 1 (audit 2026-12-11, real /ES 1h 8 Mar 2019: "6" at 3039.50
    with 4 at 3033.25 closed above at 15:00)."""
    if len(big) < 3 or not big[-1]["label"].isdigit():
        return big
    p = big[-1]
    n = int(p["label"])
    if n == 0 or n % 2:                                   # only an even point can break its own swing
        return big
    swing = [q for q in big[:-1] if q["seq"] == p["seq"]]
    held = next((q for q in reversed(swing) if q["label"].isdigit() and int(q["label"]) == n - 2), None)
    if held is None and n == 2:                           # 2 holds the swing's 0: the point before its 1
        first = next((k for k, q in enumerate(big) if q["seq"] == p["seq"] and q["label"] == "1"), None)
        held = big[first - 1] if first else None
    last_odd = next((q for q in reversed(swing) if q["label"] == str(n - 1)), None)
    if held is None or last_odd is None:
        return big
    seg = c[last_odd["pos"] + 1:p["pos"] + 1]
    up = p["kind"] == "L"                                 # an even low belongs to a rising swing
    if seg.size and ((seg <= held["price"]).any() if up else (seg > held["price"]).any()):
        p["seq"], p["label"] = p["seq"] + 1, "1"
    return big


#: The 1-minute chart's 10 Leg size is this times the setting (0.10% -> 0.15%, ~6 -> ~9 ES points).
ONE_MINUTE_10_LEG_FACTOR = 1.5


def _is_one_minute(index: pd.Index) -> bool:
    """Bars one minute apart: the smallest gap. The typical one is two minutes or more on a day with hardly any
    trading (19 Dec 2025), and the 1-minute chart then counted with the other timeframes' 10 Leg size."""
    if not isinstance(index, pd.DatetimeIndex) or len(index) < 3:
        return False
    return bool(pd.Series(index).diff().min() == pd.Timedelta(minutes=1))


def _small_points(big: list[dict], open_: pd.Series, high: pd.Series, low: pd.Series,
                  close: pd.Series, dev_3: float) -> list[dict]:
    """The 3 Leg points inside every 10 Leg move, numbered i, ii, iii per move."""
    small: list[dict] = []
    confirmed = _confirmer(open_, close)
    ends = big + [None]
    legs = list(zip(big, ends[1:]))
    # The chart's opening stretch, before its first 10 Leg point, is a leg too: its 3 Leg turns are
    # counted from the first candle (14 Feb 2022 2h: 4776 -> 4758 -> 4780.75 before the first point
    # was left untagged, 2026-12-13). The first candle is only the leg's start, never drawn.
    if big and big[0]["pos"] >= 2:
        first = big[0]
        sl = slice(0, first["pos"] + 1)
        opening = _trigger_turns(open_.iloc[sl].to_numpy(float), high.iloc[sl].to_numpy(float),
                                 low.iloc[sl].to_numpy(float), close.iloc[sl].to_numpy(float), dev_3)
        opening = [q for q in opening if 0 < q.pos < first["pos"]]
        if opening:   # the leg starts on the other side of its first turn
            kind = "H" if opening[0].kind == "L" else "L"
            legs.insert(0, ({"pos": 0, "kind": kind, "price": float(high.iloc[0] if kind == "H" else low.iloc[0]),
                             "seq": first["seq"]}, first))
    for a, b in legs:
        lo = a["pos"]
        hi = b["pos"] if b is not None else len(high) - 1
        if hi - lo < 2:
            continue
        sl = slice(lo, hi + 1)
        # Every 3 Leg turn sir's trigger confirms inside the big move. They used
        # to go through the big count's structure rules too, which inside one
        # short leg threw real turns away: whole stretches -- the start of Swing
        # A among them -- had no 3 Leg point (2026-11-13, "3 Leg starts at B 4").
        turns = _trigger_turns(open_.iloc[sl].to_numpy(float), high.iloc[sl].to_numpy(float),
                               low.iloc[sl].to_numpy(float), close.iloc[sl].to_numpy(float), dev_3)
        # A turn on the leg's own end candle of the other kind is kept: _fit_turns moves it beside
        # (6 Jan 2022 30m: 4's candle also made the next high; dropped, a 10 pt drop vanished).
        found = [{"pos": t.pos + lo, "kind": t.kind, "price": t.price} for t in turns
                 if 0 < t.pos < hi - lo or (t.pos == 0 and t.kind != a["kind"])
                 # the open last leg has no end point: a turn its last candle's close confirms is drawn
                 # (6 Jan 2022 1h RTH: 15:00 closed under 14:00's close, the 5062.25 high was skipped)
                 or (b is None and t.pos == hi - lo > 0)]
        parent = b["seq"] if b is not None else a["seq"]
        small += _fit_inside(found, a, b, high, low, parent, dev_3, confirmed)
    return small


def _big_points(cands: list[_Pt], h: np.ndarray, lo_: np.ndarray, c: np.ndarray, walk_tail: bool = False) -> list[dict]:
    """The 10 Leg count, judged again until its points stand on their real highs / lows."""
    big = _onto_real_extremes(count_swings(cands, c, "big", high=h, low=lo_, walk_tail=walk_tail), h, lo_, c)
    # The rules are judged again at the points' real highs / lows: a point moved onto its leg's
    # extreme can land past the level its swing holds (real /ES 4h 7 Jun 2024: 2 moved to 5450.50
    # over its 0 at 5438.25, with a close above it; 25m 6 Jan 2022: 6 moved under 4).
    for _ in range(5):
        # odd points 3, 5, 7 ... whose structure the next odd (n + 2, same swing) confirmed: not a swing's 1, which the
        # re-count from the top may rightly move (6 Jan 2022 30m keeps 5 at 09:30)
        # ... and only while that next odd still takes it out AND a candle closes beyond it as it is now drawn
        # (25 Mar 2025 15m, 2 days: 5 only wicked under the moved 3 -- 3 is not kept, the count goes on as before)
        by_num = {(p["seq"], p["label"]): p for p in big}
        stood = set()
        for p in big:
            if not (p["label"].isdigit() and int(p["label"]) >= 3 and int(p["label"]) % 2 == 1):
                continue
            q = by_num.get((p["seq"], str(int(p["label"]) + 2)))
            if q is None:
                continue
            hi_ = p["kind"] == "H"
            past = np.nonzero((h[q["pos"] + 1:] > q["price"]) if hi_ else (lo_[q["pos"] + 1:] < q["price"]))[0]
            end = q["pos"] + int(past[0]) if past.size else len(c) - 1
            cl = c[p["pos"] + 1:end + 1]
            if ((q["price"] > p["price"]) if hi_ else (q["price"] < p["price"])) and \
                    bool(((cl > p["price"]) if hi_ else (cl < p["price"])).any()):
                stood.add(p["pos"])
        again = _onto_real_extremes(
            count_swings([_Pt(p["pos"], p["kind"], p["price"]) for p in big], c, "big", high=h, low=lo_, stood=stood, walk_tail=walk_tail), h, lo_, c)
        if [(p["pos"], p["label"], p["seq"]) for p in again] == [(p["pos"], p["label"], p["seq"]) for p in big]:
            break
        big = again
    split = _closed_through_before_next_odd(big, cands, h, lo_, c)
    if split is not None:
        big = _onto_real_extremes(count_swings(split, c, "big", high=h, low=lo_, walk_tail=walk_tail), h, lo_, c)
    return _last_odd_closed_beyond(_restart_past_held(big, c), h, lo_, c)


def _closed_through_before_next_odd(big: list[dict], cands: list[_Pt], h: np.ndarray, lo: np.ndarray,
                                    c: np.ndarray) -> list[_Pt] | None:
    """The points to count again when, as drawn, a candle closed through an even point before the swing's next odd
    point: the push before that close is the swing's last odd point and the turn after it starts the next swing
    (27 Apr 2022 35m: 2 at 4533.75, 4588.50 closed 4532.00, 3 drawn only at 4597.50). Both must be turns by sir's
    trigger; None when there is nothing to count again."""
    turns = {(q.pos, q.kind) for q in cands}
    for k in range(1, len(big) - 1):
        before, even, odd = big[k - 1:k + 2]
        if not (even["label"].isdigit() and int(even["label"]) >= 2 and int(even["label"]) % 2 == 0
                and before["seq"] == even["seq"] == odd["seq"] and odd["label"].isdigit()):
            continue
        a, b = even["pos"] + 1, odd["pos"]
        up = odd["kind"] == "H"
        through = np.nonzero((c[a:b] <= even["price"]) if up else (c[a:b] > even["price"]))[0]
        if not through.size:
            continue
        end = a + int(through[0])
        seg = h[a:end + 1] if up else lo[a:end + 1]
        top = a + int(np.argmax(seg) if up else np.argmin(seg))
        beyond = (c[a:end + 1] > before["price"]) if up else (c[a:end + 1] < before["price"])
        rest = lo[top + 1:b] if up else h[top + 1:b]
        if not rest.size or not beyond.any():
            continue
        turn = top + 1 + int(np.argmin(rest) if up else np.argmax(rest))
        back = "L" if up else "H"
        if (top, odd["kind"]) in turns and (turn, back) in turns:
            pts = [_Pt(q["pos"], q["kind"], q["price"]) for q in big]
            return pts[:k + 1] + [_Pt(top, odd["kind"], float(h[top] if up else lo[top])),
                                  _Pt(turn, back, float(lo[turn] if up else h[turn]))] + pts[k + 1:]
    return None


def _held_of(big: list[dict], odd: dict) -> dict | None:
    """The point whose level the swing holds at its odd point `odd`: the even point before it, or the swing's 0
    (a later swing's 0 is the point before its 1)."""
    k = next(i for i, q in enumerate(big) if q is odd)
    return big[k - 1] if k else None


def _settle_last_even(big: list[dict], h: np.ndarray, lo_: np.ndarray, c: np.ndarray) -> list[dict]:
    """The chart's last even point, when price pushed past the odd point before it by a wick only and then closed
    back through the even point: it was never protected (25 Mar 2025 5m, the same rule inside a chart). The push is
    the odd point's real high / low, and the pullback after it is the even point -- or, closed through the level
    the swing holds, the next swing's 1 (6-7 Nov 2012 4h: 2 at 1594.50, 1615.25 over 1 without a close, then
    1567.50 through 0, and the chart stopped at 2 with the swing still rising)."""
    if len(big) < 3 or not big[-1]["label"].isdigit():
        return big
    even, odd = big[-1], big[-2]
    if int(even["label"]) < 2 or int(even["label"]) % 2 or odd["seq"] != even["seq"]:
        return big
    up = odd["kind"] == "H"
    s = 1.0 if up else -1.0
    ext, back = (h if up else lo_), (lo_ if up else h)
    through = np.nonzero(s * c[even["pos"] + 1:] < s * even["price"])[0]
    if not through.size:
        return big
    m = even["pos"] + 1 + int(through[0])
    if bool((s * c[even["pos"]:m + 1] > s * odd["price"]).any()):
        return big
    seg = s * ext[even["pos"] + 1:m + 1]
    top = even["pos"] + 1 + int(np.argmax(seg))
    if not s * ext[top] > s * odd["price"] or top + 1 >= len(c):
        return big
    end = top + 1 + int(np.argmin(s * back[top + 1:]))
    held = _held_of(big, odd)
    level = held["price"] if held is not None else None
    after = c[top + 1:]
    ended = level is not None and bool(((after <= level) if up else (after > level)).any())
    return big[:-2] + [{**odd, "pos": top, "price": float(ext[top])},
                       {**even, "pos": end, "price": float(back[end]),
                        **({"label": "1", "seq": even["seq"] + 1} if ended else {})}]


def _closed_through_at_end(big: list[dict], c: np.ndarray) -> bool:
    """Did a candle after the newest swing's last odd point close through the level the swing holds, with the
    chart still showing that swing?"""
    odd = next((q for q in reversed(big) if q["seq"] == big[-1]["seq"] and q["label"].isdigit()
                and int(q["label"]) % 2), None) if big else None
    held = _held_of(big, odd) if odd is not None else None
    if odd is None or held is None:
        return False
    seg = c[odd["pos"] + 1:]
    return bool(((seg <= held["price"]) if odd["kind"] == "H" else (seg > held["price"])).any())


def calc_swing_count(
    high: pd.Series, low: pd.Series, close: pd.Series,
    dev_10: float = 0.0010, dev_3: float | None = 0.0005, open_: pd.Series | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """
    Big (10 Leg) and small (3 Leg) counts as two frames with columns
    [price, type, swing, sub, label], the shape the chart already reads.
    `swing` is the run number of the big count: one run per direction.
    dev_3=None leaves the small count out, for a caller that reads only the big one.
    """
    # shortcut: without an open, the previous close stands in for it (candle colour
    # = up/down from the last close); every real chart passes the open.
    if open_ is None:
        open_ = close.shift(1).fillna(close)
    if _is_one_minute(high.index):
        # Sir, 19 Dec 2024: on 1-minute candles every 10-12 pt pullback became a 10 Leg point
        # and cut one move into five; 3m/5m already showed it as one leg. 1m alone gets 1.5x.
        dev_10 *= ONE_MINUTE_10_LEG_FACTOR
    c = close.to_numpy(dtype=float)
    h, lo_ = high.to_numpy(dtype=float), low.to_numpy(dtype=float)
    cands = _candidates(open_, high, low, close, dev_10)
    big = _big_points(cands, h, lo_, c)
    big = _settle_last_even(big, h, lo_, c)
    if _closed_through_at_end(big, c):
        big = _big_points(cands, h, lo_, c, walk_tail=True)
    big = _drop_unprotected_pair(big, c)
    kept = _drop_small_pair(big, dev_10)
    if len(kept) < len(big):      # the swing is judged again without them: it may have ended only through that even point
        big = _big_points([_Pt(p["pos"], p["kind"], p["price"]) for p in kept], h, lo_, c)
    small = [] if dev_3 is None else _small_points(big, open_, high, low, close, dev_3)
    marks = [_at(p) for p in big]
    zz10 = _frame(big, high.index, lambda p: p["seq"], marks, (h, lo_, c))
    small.sort(key=lambda d: d["pos"])
    zz3 = _frame(small, high.index, lambda p: p["seq"], marks, (h, lo_, c))
    return zz10, zz3


def _at(p: dict) -> tuple[int, str, float]:
    return p["pos"], p["kind"], p["price"]


def market_structure(points: list[tuple], big: list[tuple], high, low, close, coarser: list[tuple] = ()) -> list[str]:
    """HH / LH for each high and HL / LL for each low, as (candle, H/L, price). Sir, 2026-12-30: read against the
    last BIG (10 Leg) point of the same kind, not the small one before it, and by the close: only a wick past it and
    a close back is no break, unless a close takes it before the last point against it breaks and before the next of
    its kind (24 Mar 2022 1m 9:52). Before the first big one, against the last point of its own; the very first is H / L.
    A small point also breaks at the change of character: after a big LL, the high that fall began from (after a big HH,
    the low that rise began from), once taken by the close. Sir, 2026-12-30, 29 Sep 2021 1m 9:50.
    coarser: the points of the levels between this one and the big one, which can be that high or low too."""
    out: list[str] = []
    own: dict[str, float] = {}
    refs: dict[str, float] = {}
    turn: dict[str, float] = {}      # the change of character level, moved on by each point that takes it
    small = points != big
    big_tags = market_structure(big, big, high, low, close) if small else []
    line = sorted({*points, *big, *coarser}) if small else []
    n = 0
    for x, (i, k, p) in enumerate(points):
        while n < len(big) and big[n][0] < i:
            at, kind, price = big[n]
            refs[kind] = price
            if small:
                turn.clear()
                other = "H" if kind == "L" else "L"
                if big_tags[n] == ("LL" if kind == "L" else "HH"):
                    began = next((q[2] for q in reversed(line) if q[0] < at and q[1] == other), None)
                    if began is not None:
                        turn[other] = began
            n += 1
        prev, own[k] = refs.get(k, own.get(k)), p
        if prev is None:
            out.append(k)
            continue
        s, edge = (1, high) if k == "H" else (-1, low)
        past = s * (p - prev) > 0 and (_closed_past(i, s, p, prev, edge, close)
                                       or _taken_later(points, x, s, prev, low if k == "H" else high, close))
        same = p == prev
        if k in turn and s * (p - turn[k]) > 0 and _closed_past(i, s, p, turn[k], edge, close):
            past, same, turn[k] = True, False, p
        out.append(("EH" if same else "HH" if past else "LH") if k == "H" else ("EL" if same else "LL" if past else "HL"))
    return out


def _taken_later(points: list[tuple], x: int, s: int, level: float, other, close) -> bool:
    """Point x went past `level` by a wick only: does a candle after it close past the level, before the last point
    of the other kind breaks and before the next point of its own kind? other: the lows for a high, the highs for a low."""
    i, k, _ = points[x]
    end = next((q[0] for q in points[x + 1:] if q[1] == k), len(close))
    against = next((q[2] for q in reversed(points[:x]) if q[1] != k), None)
    for j in range(i + 1, end):
        if against is not None and s * (other[j] - against) < 0:
            return False
        if s * (close[j] - level) > 0:
            return True
    return False


def _closed_past(i: int, s: int, price: float, level: float, edge, close) -> bool:
    """Did any candle of the push past `level` that made this point close past it? The push: the candles in a row
    around it that reach past the level and not past the point."""
    def of_push(j: int) -> bool:
        return 0 <= j < len(close) and s * (edge[j] - level) > 0 and s * (price - edge[j]) >= 0
    for step in (-1, 1):
        j = i
        while of_push(j):
            if s * (close[j] - level) > 0:
                return True
            j += step
    return False


def calc_fine_swings(open_: pd.Series, high: pd.Series, low: pd.Series, close: pd.Series,
                     zz10: pd.DataFrame, zz3: pd.DataFrame, deviation: float = 0.0) -> pd.DataFrame:
    """
    The finest level, "1 Leg": every turn sir's candle-close trigger confirms
    inside each stretch between neighbouring 10 Leg / 3 Leg points -- of any size
    by default, or at least `deviation` (the side panel's 1-Leg Deviation). Labelled a, b, c ... restarting in every stretch (2026-11-13: "small
    swings in between ... ABCD, alphabetical"). Same columns as zz10 / zz3.
    """
    idx = high.index
    pos = {t: i for i, t in enumerate(idx)}
    anchors = sorted([(pos[t], r["type"], float(r["price"]), int(r["swing"]))
                      for zz in (zz10, zz3) for t, r in zz.iterrows()])
    rows: list[dict] = []
    confirmed = _confirmer(open_, close)
    # the chart's opening stretch, before its first point, is a stretch too: its waves would otherwise
    # show at no level at all once a bounce there is one 3 Leg line (31-date check, 2026-12-13)
    if anchors and anchors[0][0] >= 2:
        head = _trigger_turns(open_.iloc[:anchors[0][0] + 1].to_numpy(float), high.iloc[:anchors[0][0] + 1].to_numpy(float),
                              low.iloc[:anchors[0][0] + 1].to_numpy(float), close.iloc[:anchors[0][0] + 1].to_numpy(float), deviation)
        head = [q for q in head if 0 < q.pos < anchors[0][0]]
        if head:
            k0 = "H" if head[0].kind == "L" else "L"
            anchors = [(0, k0, float(high.iloc[0] if k0 == "H" else low.iloc[0]), anchors[0][3], True)] + [x + (False,) for x in anchors]
        else:
            anchors = [x + (False,) for x in anchors]
    else:
        anchors = [x + (False,) for x in anchors]
    for (a, ka, pa, sw, _start), b in zip(anchors, anchors[1:] + [None]):
        hi_ = b[0] if b is not None else len(idx) - 1
        if hi_ - a < 2:
            continue
        sl = slice(a, hi_ + 1)
        turns = _trigger_turns(open_.iloc[sl].to_numpy(float), high.iloc[sl].to_numpy(float),
                               low.iloc[sl].to_numpy(float), close.iloc[sl].to_numpy(float), deviation)
        found = [p for p in turns if 0 < p.pos < hi_ - a or (p.pos == 0 and p.kind != ka)
                 or (b is None and p.pos == hi_ - a > 0)]     # the last candle of the open last stretch
        if not found:
            continue
        ends = [(a, ka, pa)] + ([(b[0], b[1], b[2])] if b is not None else [])
        majors = pd.DataFrame({"type": [e[1] for e in ends], "price": [e[2] for e in ends]},
                              index=idx[[e[0] for e in ends]])
        minors = pd.DataFrame({"type": [p.kind for p in found], "price": [p.price for p in found]},
                              index=idx[[p.pos + a for p in found]])
        snapped = _fit_turns(majors, minors, high, low, deviation, confirmed)
        if b is None:      # the chart's newest 1 Leg point, as the 3 Leg (audit 2026-12-11, 14 May 2025 15m)
            snapped = _last_onto_extreme(snapped, high, low)
        kept = [p for p in snapped if not p[3]]
        parent = b[3] if b is not None else sw
        rows += [{"pos": pos[t], "kind": k, "price": float(pr), "label": fine_letter(n), "seq": parent}
                 for n, (t, k, pr, _) in enumerate(kept, start=1)]
    rows.sort(key=lambda d: d["pos"])
    marks = [(pos[t], r["type"], float(r["price"])) for t, r in zz10.iterrows()]
    return _frame(rows, idx, lambda p: p["seq"], marks, (high.to_numpy(float), low.to_numpy(float), close.to_numpy(float)),
                  [(pos[t], r["type"], float(r["price"])) for t, r in zz3.iterrows()])


def current_swing_stretch(zz10: pd.DataFrame, last_time) -> dict | None:
    """
    The newest swing's 10 Leg stretch, for the Market Grid's swing columns.

    The SAME stretch the chart's swing box measures (`tenLeg` in
    web/src/components/charts/CandlestickChart.tsx) -- change one, change the
    other: first point to last point; a swing with one point so far runs from
    the last point of the swing before it, or to `last_time` when it is the
    very first.
    """
    if zz10.empty:
        return None
    run = int(zz10["swing"].max())
    grp, prev = zz10[zz10["swing"] == run], zz10[zz10["swing"] < run]
    first, last = grp["label"].iloc[0], grp["label"].iloc[-1]
    if len(grp) > 1 or prev.empty:
        start, end, label = grp.index[0], (grp.index[-1] if len(grp) > 1 else last_time), f"{first} to {last}"
    else:
        start, end, label = prev.index[-1], grp.index[0], f"start to {last}"
    body = grp[grp["label"] != "0"]
    # In an up swing the odd points are highs; with only its origin, a low start means up.
    up = body["type"].iloc[0] == "H" if len(body) else grp["type"].iloc[0] == "L"
    return {"swing": run, "name": swing_name(run), "up": bool(up), "label": label,
            "from": pd.Timestamp(start).isoformat(), "to": pd.Timestamp(end).isoformat()}
