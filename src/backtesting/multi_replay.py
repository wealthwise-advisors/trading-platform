"""
Multi-timeframe replay: several ReplayEngine instances advanced off ONE
shared market clock.

WHY A SHARED CLOCK RATHER THAN N INDEPENDENT ENGINES
-----------------------------------------------------
The obvious implementation -- keep N ReplayEngine instances and call step()
on all of them once per tick -- does not produce a synchronised view. step()
advances one BAR, and a bar means a different amount of market time per
timeframe. After 100 ticks a 1m pane has advanced 100 minutes while a 1h pane
has advanced 100 hours; the panes would be showing different days and the
"synced grid" would be meaningless.

So the clock is measured in MARKET TIME, not in bars:

    * the finest selected timeframe is the base; one tick advances market
      time by exactly one base bar
    * every other timeframe steps only when market time reaches the close of
      its next bar

At any instant every pane is therefore showing the same moment in the market,
and coarser panes simply update less often -- which is exactly how a real
multi-timeframe terminal behaves. A 1m/5m/1h grid advances its 5m pane every
5th tick and its 1h pane every 60th.

WHY THE SOURCE RESOLUTION IS NOT SIMPLY THE FINEST SELECTED TIMEFRAME
---------------------------------------------------------------------
Every pane is a resample of one source frame, and resampling is only faithful
when the source resolution DIVIDES the target. The original timeframes formed a
divisibility chain (1 | 5 | 15 | 30 | 60), so the finest selected one divided
all the others and could double as the source. Values like 25m and 35m break
that: resampling a 15m frame to 25m groups 15m bars by which 25m bin their left
edge falls in, so a "25m bar" ends up holding 15 or 30 minutes of trade --
wrong high, wrong low, wrong volume, and silently so.

So `source_timeframe` is passed in separately and every selected timeframe must
be a whole multiple of it (the caller picks the greatest common divisor; see
api/routers/replay.py::_source_timeframe). The CLOCK base is still the finest
selected timeframe, so tick counts and playback speed are unchanged -- only the
frame the panes are built from got finer.

CHANGING THE TIMEFRAME SET MID-SESSION
--------------------------------------
The source frame is loaded once, at the resolution described above, and that
resolution is fixed for the session's lifetime. Two consequences, and they are
not symmetric:

  * a timeframe that is a whole MULTIPLE of the source resolution can be added
    at any moment -- it is a deterministic resample of data already in memory,
    so its whole history up to the current clock is reproducible exactly. It is
    backfilled by stepping a fresh engine under the same emission condition
    tick() uses, so it lands precisely where it would have been had it existed
    from the start, with no look-ahead.

  * anything else cannot be added at all -- neither a finer timeframe (1m out of
    a 5m frame would invent bars that never existed) nor a coarser one the
    source does not divide (25m out of a 15m frame would misalign, per above).
    Those need a refetch, i.e. a new session, and add_timeframes reports them as
    `rejected` rather than fabricating data.

Removing a timeframe is deliberately NOT a server-side operation. Every pane
keeps being stepped and emitted, and the client simply stops rendering the row.
That costs almost nothing -- a tick only carries the panes that actually closed
a bar, and the base pane has to be stepped anyway because it IS the clock -- and
it buys two things worth more than the bandwidth: re-showing a timeframe is
instant and exactly in sync (its state was never allowed to go stale), and no
backend state is created or destroyed mid-tick, so the shared clock cannot be
perturbed by a UI toggle.

Each timeframe gets its OWN strategy instance and its own paper broker.
Strategies are stateful (RSI divergence arms a setup across bars), so sharing
one instance across timeframes would let a 1h bar corrupt the 1m strategy's
pre-condition state. The engines are deliberately independent in every respect
except the clock.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Optional

import pandas as pd

from ..strategies.base_strategy import BaseStrategy
from .replay_engine import FrameState, ReplayEngine

# Bar aggregation lives in ONE module now (src/data/resample.py). It used to be
# duplicated here, in ExternalCSVProvider and inline in SchwabDataProvider.load,
# and the copy that was never session-anchored kept reintroducing shifted bars on
# whichever path happened to reach it. Re-exported because callers and tests
# already import these names from here.
from src.data.resample import (  # noqa: E402,F401
    bar_anchor,
    OHLCV_AGG as _OHLCV_AGG,  # re-exported: tests and callers import it from here
    TF_ALIAS,
    TF_MINUTES,
    resample_ohlcv,
    session_origin,
)

__all__ = ["TF_MINUTES", "TF_ALIAS", "session_origin", "resample_ohlcv",
           "trim_to_closed_bars", "MultiReplaySession", "TimeframePane"]


def trim_to_closed_bars(df: pd.DataFrame, source_timeframe: str,
                        base_timeframe: str, symbol: str, now) -> pd.DataFrame:
    """
    Drop trailing bars that would put an UNFINISHED bar on the tape.

    Two cuts, because there are two ways a bar can be unfinished and only the
    first is obvious.

    A SOURCE bar stamped T is complete once T + one source interval has passed.
    A provider polled at 12:16:30 returns a bar stamped 12:16 holding 30 seconds
    of trade; replaying it shows a bar whose high and low are still moving.

    A BASE bar can be unfinished even when every source bar inside it is closed.
    This is the one that bites. The clock ticks once per base bar, so the base
    pane's bars are all emitted -- including a trailing bin that is only
    partially covered. With 1m source and a 5m base, source trimmed to 12:15
    leaves the 5m bin starting 12:15 holding a single minute, and the clock emits
    it as a closed 5-minute bar. When 12:16 onwards arrive that bin fills out and
    its high, low, close and volume all change, so the next refetch is refused as
    revised history and following the market jams permanently.

    Reported from a real 5m session. It did not show up in testing because a 1m
    base makes source and base the same resolution, which hides the second cut
    entirely -- 67 of the 107 cases in tests/test_follow_live_matrix.py fail
    without it, and every one of those is a base coarser than the source.

    Coarser PANES need no such care: a 1h bin is only emitted once the CLOCK
    passes its close, and the clock cannot outrun the base bar, so a partial 1h
    bin is never sent. The base timeframe is the exact place the rule is needed.

    Binning uses resample_ohlcv with the same bar_anchor the panes use, rather
    than arithmetic on the timestamps. The anchor is 01:00 for futures, not
    midnight and not the session open, so 25m/35m/40m/45m bins land at offsets
    that cannot be derived by dividing the clock time -- and a second
    implementation of the tiling is how panes end up disagreeing about where a
    bar starts.
    """
    if df is None or df.empty or now is None:
        return df

    now = pd.Timestamp(now)
    src_delta = pd.Timedelta(minutes=TF_MINUTES[source_timeframe])
    df = df[df.index + src_delta <= now]
    if df.empty or base_timeframe == source_timeframe:
        return df

    base_delta = pd.Timedelta(minutes=TF_MINUTES[base_timeframe])
    anchor = bar_anchor(symbol)
    # Bounded rather than `while True`: dropping the final bin exposes a bin that
    # ends where the dropped one began, which has necessarily passed, so one pass
    # suffices. The loop is belt-and-braces against an anchor that tiles unevenly.
    for _ in range(4):
        bins = resample_ohlcv(df, base_timeframe, anchor)
        if bins.empty:
            return df
        last = bins.index[-1]
        if last + base_delta <= now:
            return df
        df = df[df.index < last]
        if df.empty:
            return df
    return df


@dataclass
class TimeframePane:
    """One timeframe's engine plus the bookkeeping the clock needs."""
    timeframe: str
    engine: ReplayEngine
    df: pd.DataFrame
    #: index of the next bar this pane will emit
    cursor: int = 0
    #: timestamps of this pane's bars, cached for the clock comparison
    stamps: list = field(default_factory=list)

    @property
    def is_done(self) -> bool:
        return self.cursor >= len(self.stamps)


class MultiReplaySession:
    """
    Drives several timeframes of the same instrument in lockstep.

    Usage:
        session = MultiReplaySession(base_df, ["1m", "5m", "1h"], make_strategy, ...)
        while not session.is_done:
            advanced = session.tick()      # {timeframe: FrameState} for panes that moved
    """

    def __init__(
        self,
        df: pd.DataFrame,
        timeframes: list[str],
        strategy_factory: Callable[[], BaseStrategy],
        symbol: str,
        initial_capital: float = 100_000.0,
        commission_per_contract: float = 2.50,
        slippage_ticks: int = 1,
        tick_size: float = 0.25,
        tick_value: float = 12.50,
        point_value: float = 50.0,
        contracts_per_trade: int = 1,
        session_start=None,
        source_timeframe: Optional[str] = None,
        allow_empty: bool = False,
        zigzag_dev_10: float = 0.0010,
        zigzag_dev_3: float = 0.0005,
    ):
        self.zigzag_devs = (zigzag_dev_10, zigzag_dev_3)
        # allow_empty exists for ONE caller: a session created before its chosen
        # session hours have opened. Someone who sets up at 03:00 for a
        # 09:30-16:00 window has picked a window that is legitimately empty right
        # now, and refusing them means the app only works if they change a
        # setting they deliberately chose. Such a session starts at 0/0, reports
        # done immediately, and fills in through extend() as the open arrives.
        #
        # Defaulted off so an accidental empty frame is still an error
        # everywhere else, which is what this guard was always for.
        if not timeframes:
            raise ValueError("At least one timeframe is required.")
        unknown = [t for t in timeframes if t not in TF_MINUTES]
        if unknown:
            raise ValueError(f"Unsupported timeframe(s): {unknown}")
        if df.empty and not allow_empty:
            raise ValueError("No market data supplied to the replay session.")

        # Defaults to the finest selected timeframe, which is what the caller
        # used to pass implicitly. That is only a valid source when it divides
        # every other selection -- true of 1m/5m/15m/30m/1h, not of 25m or 35m.
        source_timeframe = source_timeframe or min(timeframes, key=lambda t: TF_MINUTES[t])
        if source_timeframe not in TF_MINUTES:
            raise ValueError(f"Unsupported source timeframe {source_timeframe!r}")
        src_min = TF_MINUTES[source_timeframe]
        misaligned = [t for t in timeframes if TF_MINUTES[t] % src_min != 0]
        if misaligned:
            raise ValueError(
                f"{misaligned} cannot be built from {source_timeframe} bars: each "
                f"timeframe must be a whole multiple of the source resolution, or "
                f"the resampled bars would span the wrong amount of market time."
            )
        self.source_timeframe = source_timeframe
        # Kept for the bin origin -- see resample_ohlcv. Every pane must tile
        # from the same session open or the panes disagree about where a bar
        # starts, which is worse than any single pane being wrong.
        self.session_start = session_start

        # Finest first, so the base pane is index 0 and the grid reads
        # fine -> coarse left to right.
        self.timeframes = sorted(set(timeframes), key=lambda t: TF_MINUTES[t])
        self.base_timeframe = self.timeframes[0]
        self.symbol = symbol
        self._source_df = self._with_delta(df)

        # Kept so a pane added later is built exactly like the originals.
        self._strategy_factory = strategy_factory
        self._engine_kwargs = dict(
            initial_capital=initial_capital,
            commission_per_contract=commission_per_contract,
            slippage_ticks=slippage_ticks,
            tick_size=tick_size,
            tick_value=tick_value,
            point_value=point_value,
            contracts_per_trade=contracts_per_trade,
            session_start=session_start,
        )

        self.panes: dict[str, TimeframePane] = {}
        for tf in self.timeframes:
            # The base timeframe uses the supplied frame as-is when the data is
            # already at (or coarser than) that resolution -- resampling 5m data
            # to "5m" is a no-op but resampling it to "1m" would invent bars.
            self.panes[tf] = self._build_pane(tf)

        # Bar durations, cached for the clock comparison in tick().
        self._deltas = {tf: pd.Timedelta(minutes=TF_MINUTES[tf]) for tf in self.timeframes}
        self._base_delta = self._deltas[self.base_timeframe]
        self._clock_index = 0

    # ------------------------------------------------------------------
    # Clock
    # ------------------------------------------------------------------

    @property
    def _base(self) -> TimeframePane:
        return self.panes[self.base_timeframe]

    @property
    def total_ticks(self) -> int:
        """One tick per base-timeframe bar."""
        return len(self._base.stamps)

    @property
    def is_done(self) -> bool:
        return self._clock_index >= self.total_ticks

    @property
    def market_time(self) -> Optional[pd.Timestamp]:
        """The moment the whole grid is currently showing."""
        if self._clock_index == 0 or not self._base.stamps:
            return None
        return self._base.stamps[min(self._clock_index, self.total_ticks) - 1]

    def progress(self) -> tuple[int, int]:
        return self._clock_index, self.total_ticks

    def tick(self) -> dict[str, FrameState]:
        """
        Advance market time by one base bar.

        Returns only the panes that actually produced a new bar, so a 1h pane
        contributes nothing on 59 of every 60 ticks and the client can leave it
        untouched instead of redrawing it.
        """
        if self.is_done:
            raise StopIteration("Replay is complete.")

        now = self._base.stamps[self._clock_index]
        self._clock_index += 1
        # Market time after this base bar has been consumed. Bars are labelled
        # at their OPEN (closed="left", label="left"), so the bar stamped `now`
        # covers [now, now + base).
        clock = now + self._base_delta

        advanced: dict[str, FrameState] = {}
        for tf, pane in self.panes.items():
            # A pane emits its next bar only once that bar has CLOSED.
            #
            # Comparing against the bar's OPEN instead would hand the client a
            # bar whose high/low/close are still in the future -- at 09:30 the
            # 1h bar labelled 09:00 already "knows" the whole hour. That is
            # look-ahead, and it would also feed future prices to the pane's
            # strategy. Emitting on close costs one bar of latency on coarse
            # panes, which is the honest representation.
            while not pane.is_done and pane.stamps[pane.cursor] + self._deltas[tf] <= clock:
                frame = pane.engine.step()
                pane.cursor += 1
                advanced[tf] = frame        # keep only the latest within a tick
            # 25m ends a Globex day on a 10-minute candle (16:50): no later tick would close it.
            while self._ended and not pane.is_done:
                advanced[tf] = pane.engine.step()
                pane.cursor += 1

        return advanced

    #: Set by the API for a range in the past: no more candles will print.
    final = False

    @property
    def _ended(self) -> bool:
        return self.final and self.is_done

    def _build_pane(self, tf: str) -> TimeframePane:
        """A fresh pane for `tf`, resampled from the session's source frame."""
        # with_vwap_price: each output bar also carries its own
        # volume-weighted price, built from the source bars inside it, so
        # the pane's VWAP accumulates what a broker platform accumulates
        # rather than (H+L+C)/3. Collapses to (H+L+C)/3 when the source
        # and the pane are the same resolution.
        # bar_anchor, NOT session_start: bars tile from midnight on the
        # exchange's clock, while VWAP resets at the session open. Using one
        # anchor for both put 25m/35m/40m/45m on a grid no broker platform
        # uses -- see src/data/resample.bar_anchor.
        tf_df = resample_ohlcv(self._source_df, tf, bar_anchor(self.symbol),
                               with_vwap_price=True)
        engine = ReplayEngine(
            strategy=self._strategy_factory(),
            symbol=self.symbol,
            timeframe=tf,
            **self._engine_kwargs,
        )
        engine.load(tf_df)
        return TimeframePane(timeframe=tf, engine=engine, df=tf_df,
                             stamps=list(tf_df.index))

    def _catch_up(self, pane: TimeframePane):
        """
        Step a newly built pane forward to the current market clock, returning
        its final FrameState (None if nothing has closed yet).

        Uses the SAME condition as tick(), so the pane ends up exactly where it
        would have been had it been present from the first tick -- same bars,
        same strategy state, same fills -- and never sees a bar that has not
        closed yet. The clock is reconstructed from `_clock_index - 1` because
        tick() advances that index *before* comparing, so the last tick already
        issued is the one at index - 1.
        """
        if self._clock_index == 0:
            return None
        clock = self._base.stamps[self._clock_index - 1] + self._base_delta
        delta = self._deltas[pane.timeframe]
        last = None
        while not pane.is_done and (pane.stamps[pane.cursor] + delta <= clock or self._ended):
            last = pane.engine.step()
            pane.cursor += 1
        return last

    def _with_delta(self, df: pd.DataFrame) -> pd.DataFrame:
        """A 1-minute source gets its Delta, which every pane's resample adds up (2026-12-01)."""
        if getattr(self, "source_timeframe", None) != "1m":
            return df
        from src.analysis.indicators import with_minute_delta
        return with_minute_delta(df.drop(columns="delta", errors="ignore"))

    @property
    def data_timeframe(self) -> str:
        """
        Resolution the source frame holds. NOT the clock base: the clock still
        ticks once per finest-selected bar, but panes are resampled from this,
        so this is what decides which timeframes can be added mid-session.
        """
        return self.source_timeframe

    def add_timeframes(self, requested: list[str]) -> dict:
        """
        Bring extra timeframes into a running session.

        Add-only, on purpose: removal is the client's business (see the module
        docstring), so this never tears down a pane and can never disturb the
        clock. Timeframes already present are no-ops.

        Returns {"added": [...], "rejected": [...], "backfill": {tf: {...}}}.
        `rejected` lists timeframes that are not whole multiples of the source
        resolution -- they cannot be resampled out of the loaded frame without
        inventing or misaligning bars, so the caller has to start a new session.
        """
        src_min = TF_MINUTES[self.source_timeframe]
        want = [t for t in dict.fromkeys(requested) if t in TF_MINUTES]

        # A whole multiple of the source can be resampled faithfully; anything
        # else -- finer, or coarser but misaligned -- cannot.
        rejected = sorted((t for t in want if TF_MINUTES[t] % src_min != 0),
                          key=lambda t: TF_MINUTES[t])
        addable = sorted((t for t in want
                          if t not in self.panes and TF_MINUTES[t] % src_min == 0),
                         key=lambda t: TF_MINUTES[t])

        added, backfill = [], {}
        for tf in addable:
            pane = self._build_pane(tf)
            # Set before _catch_up -- it reads this pane's bar duration to
            # decide which of its bars have already closed.
            self._deltas[tf] = pd.Timedelta(minutes=TF_MINUTES[tf])
            last = self._catch_up(pane)
            self.panes[tf] = pane
            self.timeframes = sorted(self.panes, key=lambda t: TF_MINUTES[t])
            added.append(tf)
            backfill[tf] = self.backfill_of(tf, frame=last)

        return {"added": added, "rejected": rejected, "backfill": backfill}

    # ------------------------------------------------------------------
    # Growing a session that has caught up to the live edge
    # ------------------------------------------------------------------

    def extend(self, new_df: pd.DataFrame, now=None) -> dict:
        """
        Append newly-printed source bars, so a session that ran out of data can
        carry on instead of ending.

        A session loads a snapshot of history and replays it. Reaching the end of
        that snapshot is not the same as reaching the end of the market -- while
        the replay was running, the market kept printing. Without this, the only
        way to see those bars was to throw the session away and build a new one,
        which restarts the clock and loses the tape.

        WHY REBUILD THE PANES RATHER THAN APPEND TO THEM
        -----------------------------------------------
        Appending is wrong at the seam. Coarse panes are RESAMPLED from the
        source, so the last bin of a snapshot is usually partial: 1m data ending
        09:26 gives a 1h pane a bar labelled 09:00 holding 26 minutes of trade.
        Adding 09:27 onwards has to reopen that bin and recompute its high, low,
        close and volume -- an append cannot, and would leave a permanently
        truncated bar in the middle of the series.

        So the panes are rebuilt from the extended source and replayed forward to
        the current clock, exactly as add_timeframes does for a pane that arrives
        late. The strategies are deterministic, so a replayed engine lands in the
        same state it was already in, and the client's existing frames stay true.

        WHAT PROTECTS THE BARS ALREADY SENT
        ----------------------------------
        Two guards, because both failure modes are silent.

        `now` drops trailing bars that have not finished forming. A provider
        polled at 09:26:30 will happily return a bar stamped 09:26 containing 30
        seconds of trade; emitting it as closed would show a bar whose high and
        low are still moving, and the next poll would change numbers already on
        screen. A bar stamped T is only complete once T + one source interval has
        passed. Pass `now` for live polling; omit it when the caller already
        knows every supplied bar is closed.

        The rebuilt base pane's first `_clock_index` timestamps must match the
        ones already issued. If a provider revises history -- a corrected or
        backfilled bar earlier in the day -- the clock would silently point at a
        different moment than the one the client is displaying. That is refused
        rather than absorbed: the session is left exactly as it was and the
        reason is reported, so the caller can start a fresh session instead of
        trusting a tape whose past changed underneath it.

        Returns {"added", "total_ticks", "bar_counts", "reason"}. `added` counts
        new SOURCE bars; `reason` is None on success and a short explanation when
        nothing was taken.
        """
        if new_df is None or len(new_df) == 0:
            return self._extend_result(0, "the provider returned no bars")

        # keep="last": a provider revising a bar we already hold is taken at its
        # word for the VALUE. Whether that revision is acceptable at all is the
        # prefix guard's decision, below.
        combined = pd.concat([self._source_df, new_df])
        combined = combined[~combined.index.duplicated(keep="last")].sort_index()

        withheld = 0
        if now is not None:
            # Same rule as session creation, and it has to be: trimming only
            # source bars here would leave a partial BASE bin, which the clock
            # emits as a closed bar and the next poll then sees revised. See
            # trim_to_closed_bars.
            before = len(combined)
            combined = trim_to_closed_bars(
                combined, self.source_timeframe, self.base_timeframe,
                self.symbol, now,
            )
            withheld = before - len(combined)

        if combined.empty:
            return self._extend_result(0, "every bar supplied is still forming")

        added = len(combined) - len(self._source_df)
        if added <= 0 and combined.index.equals(self._source_df.index):
            # A poll that finds nothing new is the normal case between bar
            # closes, so that is not worth reporting. A poll that found something
            # and had to hold it back IS worth reporting -- it distinguishes
            # "waiting for this bar to close" from "the feed has gone quiet",
            # which look identical from the outside.
            return self._extend_result(
                0,
                f"the newest bar is still forming ({withheld} withheld)"
                if withheld else None,
            )

        previous_source = self._source_df
        previous_panes = self.panes
        # Compared by VALUE, not just by timestamp. A revision can land inside a
        # bar that has already been replayed without adding or removing a single
        # stamp -- an off-grid trade at 09:40:30 falls into the existing 09:40
        # bin and silently rewrites its high, low, close and volume. A
        # stamp-only check waves that straight through, which is the one thing
        # this guard exists to prevent.
        already_issued = self._base.df.iloc[:self._clock_index]

        self._source_df = self._with_delta(combined)
        try:
            rebuilt = {tf: self._build_pane(tf) for tf in self.panes}
        except Exception:
            self._source_df = previous_source
            raise

        # `self._clock_index` bars have been shown to the user; the rebuild must
        # not disagree about any of them. When NOTHING has been shown -- a
        # session that started empty and is receiving its first bars -- there is
        # no prefix to violate and the comparison is vacuous. It also happened to
        # be false: two empty frames with different dtypes are not `.equals`, so
        # the very first extend on a waiting session was rejected as a revision.
        if self._clock_index and not rebuilt[self.base_timeframe].df.iloc[
            :self._clock_index
        ].equals(already_issued):
            self._source_df = previous_source
            return self._extend_result(
                0,
                "the provider revised bars that have already been replayed, so the "
                "clock no longer means what the tape shows -- start a new session "
                "to pick up the corrected history",
            )

        # Committed. Replaying each fresh pane forward to the current clock puts
        # it where it already was; the clock itself is untouched because the
        # prefix was just proven identical.
        self.panes = rebuilt
        try:
            for pane in self.panes.values():
                self._catch_up(pane)
        except Exception:
            self.panes = previous_panes
            self._source_df = previous_source
            raise

        return self._extend_result(max(added, 0), None)

    def no_extension(self, reason: Optional[str]) -> dict:
        """
        What extend() would return had it declined to try, for a caller that can
        rule the attempt out before fetching anything. Same shape either way, so
        the client has one message format to handle rather than two.
        """
        return self._extend_result(0, reason)

    def _extend_result(self, added: int, reason: Optional[str]) -> dict:
        return {
            "added": int(added),
            "total_ticks": self.total_ticks,
            "bar_counts": self.bar_counts(),
            "reason": reason,
        }

    @property
    def last_source_time(self) -> Optional[pd.Timestamp]:
        """
        Newest source bar held, which is where a refetch should resume from.

        Not the same as `market_time`: this is the edge of the DATA, that is the
        edge of the REPLAY, and the gap between them is the part still waiting to
        be played.
        """
        if self._source_df.empty:
            return None
        return self._source_df.index[-1]

    def backfill_of(self, tf: str, frame=None, max_bars: int | None = None) -> dict:
        """
        The history a just-added pane needs to render as if it had always been
        there: its closed bars, plus the one frame that is its current state.

        Only the bars have to be replayed. FrameState carries position,
        portfolio value and the completed-trade list cumulatively, so the LAST
        frame alone settles every scalar -- which is why this returns a bar list
        and a single frame rather than every frame since the open.

        Each bar carries its OWN vwap and bands, though, because those are not
        cumulative in that sense -- they are a value per bar. Without them a
        timeframe added part-way through could be jumped to but every band
        column on its historical rows would be blank, which is most of the
        reason to jump to it. The engine already precomputed the whole series
        at load, so this is an index, not a recomputation.

        NO CAP by default (2026-10-27). It was the last 500 bars, which left a
        pane added mid-session -- or a whole rebuilt session -- profiling only
        part of its data: VA High and POC came out wrong, and the tape rows sat
        at the wrong bar positions. `max_bars` remains for a caller that wants
        a bound, and `truncated` still reports when one applied.

        `frame` is handed back raw (a FrameState, or None if the pane has not
        closed a bar yet) rather than serialized -- the API layer owns the wire
        format, not this module.
        """
        pane = self.panes[tf]
        closed = pane.df.iloc[:pane.cursor]
        offset = 0
        if max_bars is not None and len(closed) > max_bars:
            offset = len(closed) - max_bars
            closed = closed.iloc[-max_bars:]
        return {
            "bars": [
                {"t": stamp.isoformat(), "o": float(row.open), "h": float(row.high),
                 "l": float(row.low), "c": float(row.close),
                 "v": None if pd.isna(row.volume) else float(row.volume),
                 **pane.engine.vwap_at(offset + i)}
                for i, (stamp, row) in enumerate(closed.iterrows())
            ],
            "bars_closed": int(pane.cursor),
            "truncated": int(pane.cursor) > len(closed),
            "frame": frame,
        }

    def reset(self):
        for pane in self.panes.values():
            pane.engine.reset()
            pane.engine.load(pane.df)
            pane.cursor = 0
        self._clock_index = 0

    # ------------------------------------------------------------------
    # Introspection
    # ------------------------------------------------------------------

    def bar_counts(self) -> dict[str, int]:
        return {tf: len(p.stamps) for tf, p in self.panes.items()}


    def swing_stretches(self) -> dict[str, dict]:
        """Each pane's newest swing (sir's count, the chart's default turn sizes) on
        the bars it has closed so far -- never one the clock has not reached."""
        from src.analysis.swing_count import calc_swing_count, current_swing_stretch

        out: dict[str, dict] = {}
        for tf, pane in self.panes.items():
            closed = pane.df.iloc[:pane.cursor]
            if closed.empty:
                continue
            zz10, _ = calc_swing_count(closed["high"], closed["low"], closed["close"],
                                       dev_10=self.zigzag_devs[0], dev_3=self.zigzag_devs[1], open_=closed["open"])
            stretch = current_swing_stretch(zz10, closed.index[-1])
            if stretch:
                # The newest 10 Leg points, for the grid's CVD Divergence column (sir, 2026-11-26).
                stretch["points"] = [{"t": pd.Timestamp(t).isoformat(), "price": float(r["price"]),
                                      "type": r["type"], "label": r["label"]}
                                     for t, r in zz10.tail(12).iterrows()]
                out[tf] = stretch
        return out


    def volume_context(self, limit: int = 2000) -> dict[str, dict]:
        """The volumes each pane does NOT draw -- bars before the session and
        outside its hours -- so Vol Avg (20) is warm from the first bar, as the
        Backtest chart's volume_context and thinkorswim are (2026-11-20: on a
        09:30 session, 20m and 1h showed no Vol Avg for hours). Finished bars
        only. `volume_source` is the unfiltered frame plus earlier history, set by
        the API; without it there is no context."""
        src = getattr(self, "volume_source", None)
        if src is None or src.empty:
            return {}
        data_end = src.index.max() + pd.Timedelta(minutes=TF_MINUTES[self.data_timeframe])
        from api.routers.replay import _apply_session
        first = self._source_df.index.min() if len(self._source_df) else data_end
        warm = self.__dict__.setdefault("_warm", {})
        if any(tf not in warm for tf in self.panes):
            in_hours = _apply_session(src[src.index < first], self.session_start, getattr(self, "session_end", None))
        src = src[src.index >= first - pd.Timedelta(days=5)]
        out: dict[str, dict] = {}
        for tf, pane in self.panes.items():
            full = resample_ohlcv(src, tf, bar_anchor(self.symbol))
            full = full[full.index + pd.Timedelta(minutes=TF_MINUTES[tf]) <= data_end]
            ctx = full.loc[~full.index.isin(pane.df.index), "volume"].tail(limit)
            out[tf] = {"t": [t.isoformat() for t in ctx.index],
                       "v": [None if pd.isna(v) else float(v) for v in ctx.values]}
            # The same session's candles before the grid: EMA 50 and ATR start on them (2026-12-15).
            if tf not in warm:
                before = resample_ohlcv(in_hours, tf, bar_anchor(self.symbol)) if len(in_hours) else in_hours
                if len(pane.df):
                    before = before[before.index < pane.df.index[0]]
                warm[tf] = [{"h": float(h), "l": float(lo), "c": float(c)}
                            for h, lo, c in before[["high", "low", "close"]].tail(250).to_numpy()]
            out[tf]["warm"] = warm[tf]
        return out
