"""
indicators.py
=============

RSI, StochRSI, MFI, VWAP bands, Bollinger Bands and the volume profile,
shared by the API (which feeds the live chart)
and the exported HTML report, so the two cannot compute different values.
RSI was extracted verbatim from ui/components/charts.py. StochRSI replaced the
price Stochastic on 2026-09-15.
"""

from __future__ import annotations

from datetime import time

import numpy as np
import pandas as pd


def calc_rsi(close: pd.Series, period: int) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0)
    loss = (-delta).clip(lower=0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, 1e-10)
    return 100.0 - (100.0 / (1.0 + rs))


def _wilder(series: pd.Series, period: int) -> pd.Series:
    """Wilder's smoothing: the same recursion calc_rsi uses for its averages."""
    return series.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()


def calc_atr(high: pd.Series, low: pd.Series, close: pd.Series, length: int = 14) -> pd.Series:
    """Average True Range, Wilder's, seeded with the first `length` candles' mean -- atr() in
    web/src/lib/emaCluster.ts, which the EMA Cluster and Composite read."""
    prev = close.shift()
    tr = pd.concat([high - low, (high - prev).abs(), (low - prev).abs()], axis=1).max(axis=1).astype("float64")
    if len(tr) < length:
        return pd.Series(np.nan, index=tr.index)
    seeded = tr.copy()
    seeded.iloc[:length - 1] = np.nan
    seeded.iloc[length - 1] = tr.iloc[:length].mean()
    return seeded.ewm(alpha=1.0 / length, adjust=False).mean()


def calc_stochrsi(close: pd.Series, rsi_length: int = 14, stoch_length: int = 14,
                  k_period: int = 1, d_period: int = 3):
    """
    Stochastic RSI: the stochastic formula applied to RSI values, not to price.

        RSI    = calc_rsi(close, rsi_length)                            Wilder's
        raw    = 100 * (RSI - min RSI) / (max RSI - min RSI)   over stoch_length
        FullK  = simple average of raw over k_period   (1: raw itself)
        FullD  = simple average of FullK over d_period

    thinkorswim's StochRSI(14, 80, 20, WILDERS, CLOSE, 14, 3, 1, SIMPLE), as on
    sir's chart (2026-11-10): K period 14, D period 3, slowing 1, simple
    averages. tests/test_tos_oscillator_parity.py holds it to his values to four
    decimals. The 2026-09-15 version smoothed K and D with Wilder's, which ran
    up to 36 points from his FullD.

    A window where RSI did not move has no range, so raw is NaN there rather than
    an invented midpoint -- the rule the price Stochastic this replaced used too.
    """
    rsi = calc_rsi(close, rsi_length)
    lowest = rsi.rolling(stoch_length).min()
    highest = rsi.rolling(stoch_length).max()
    # While price stands still (limit down, 16 Mar 2020) RSI moves only by rounding, ~1e-14: no range.
    rng = highest - lowest
    rng = rng.where(rng > 1e-9)
    raw = 100.0 * (rsi - lowest) / rng
    k = raw.rolling(k_period).mean()
    d = k.rolling(d_period).mean()
    return k, d


def calc_volume_avg(volume: pd.Series, length: int = 20, context: pd.Series | None = None) -> pd.Series:
    """Simple average of volume over `length` bars -- web/src/lib/volumeAverage.ts.

    `context` is BacktestResults.volume_context: bars the chart does not draw
    but the average still runs through.
    """
    full = volume if context is None or context.empty else pd.concat([context, volume]).sort_index()
    return full.rolling(length, min_periods=length).mean().reindex(volume.index)


def calc_volume_split(high: pd.Series, low: pd.Series, close: pd.Series,
                      volume: pd.Series) -> tuple[pd.Series, pd.Series, pd.Series]:
    """(buyer %, buyers, sellers) by sir's formula, from each bar's own volume."""
    # float64: the CSV loads float32, which rounded a tie (x.5 contracts) the wrong way (2026-12-13)
    high, low, close, volume = (s.astype("float64") for s in (high, low, close, volume))
    rng = high - low
    pct = ((close - low) / rng.where(rng > 0)).fillna(0.5).clip(0, 1)
    # floor(x + .5), Math.round's rule. Python's round() sends ties to even.
    buyers = np.floor(volume * pct + 0.5)
    return pct, buyers, volume - buyers


def calc_volume_delta(high: pd.Series, low: pd.Series, close: pd.Series,
                      volume: pd.Series) -> tuple[pd.Series, pd.Series]:
    """(delta, delta %) per bar, sir's Volume Delta (email 2026-11-26).

    His formula is Ask Vol - Bid Vol. Schwab sells minute bars, not trades, so the
    ask/bid split is sir's own buyers/sellers split (calc_volume_split): an estimate
    from where the bar closed in its range. Delta % = delta / volume x 100.
    """
    _, buyers, sellers = calc_volume_split(high, low, close, volume)
    delta = buyers - sellers
    return delta, (delta / volume.where(volume > 0) * 100).fillna(0.0)


def with_minute_delta(minutes: pd.DataFrame) -> pd.DataFrame:
    """1-minute bars with a `delta` column, which resample_ohlcv adds up into every
    larger candle (sir, 2026-12-01: the order flow is built on the lower timeframe and
    matches on 5m, 1h and Daily). Unchanged when there is no volume."""
    if minutes.empty or "volume" not in minutes:
        return minutes
    delta, _ = calc_volume_delta(minutes["high"], minutes["low"], minutes["close"],
                                 minutes["volume"].fillna(0))
    return minutes.assign(delta=delta)


def last_minutes(index: pd.DatetimeIndex) -> pd.DatetimeIndex:
    """Each candle's last minute. A candle is labelled by its clock slot, so the one holding a
    session's open can be labelled BEFORE it: 1h RTH opens on "09:00" (09:30-10:00 trades), 25m
    Globex on "17:40". Its last minute is always inside the session it belongs to (2026-12-15:
    by its label it was counted in the day before, so RTH VWAP began at 10:00)."""
    gaps = pd.Series(index).diff().dropna()
    gaps = gaps[gaps > pd.Timedelta(0)]
    if gaps.empty:
        return index
    # Low quartile: nights, weekends and a two-candle day must not pass for the candle's length.
    return index + gaps.quantile(0.25, interpolation="lower") - pd.Timedelta(minutes=1)


def calc_cvd(delta: pd.Series, whole_day: bool = True) -> pd.Series:
    """Cumulative Volume Delta: the running total of delta, restarting each of sir's
    three sessions (Eastern): 6 PM - midnight, midnight - 8 AM, 8 AM to the next 6 PM
    (4-5 PM still trades and stays in the day session). `whole_day`: a 24-hour chart, which
    starts at midnight; a Globex chart whose data starts late (25 Aug 2014, 10 PM) does not."""
    idx = delta.index
    h = idx.hour
    evening = (h >= 18) | ((h >= 8) & (last_minutes(idx).hour >= 18))   # labelled 17:xx, holding the 6 PM open
    start_hour = np.where(evening, 18, np.where(h < 8, 0, 8))
    session = pd.Series(idx.normalize() + pd.to_timedelta(start_hour, unit="h"), index=idx)
    if whole_day and len(idx) and last_minutes(idx)[0].normalize() > idx[0].normalize():
        session.iloc[0] = last_minutes(idx)[0].normalize()   # a 24-hour chart's first candle: labelled 23:40, trades from midnight
    return delta.groupby(session).cumsum()


def calc_mfi(high: pd.Series, low: pd.Series, close: pd.Series,
             volume: pd.Series | None, length: int = 9) -> pd.Series:
    """
    Money Flow Index as thinkorswim computes it: MoneyFlowIndex(20, 80, 9, 1) on
    sir's chart -- oversold 20, overbought 80, length 9, no extra averaging.

        typical price  tp   = (high + low + close) / 3
        money flow     flow = tp * volume
        positive flow       = flow on bars where tp rose from the previous bar
        MFI                 = 100 * sum(positive) / sum(flow)
                              over the last `length` bars

    The denominator is ALL money flow, bars whose typical price did not change
    included -- not the textbook positive + negative. That and the length are
    what reproduce his values to four decimals (tests/test_tos_oscillator_parity
    .py); the 2026-09-15 version, length 20 and directional flow only, was up to
    17 points off. The first bar has no previous typical price and is left out.

    Volume is handled exactly as calc_vwap_bands handles it: no volume column
    returns all-NaN, and a window whose volume is zero is NaN. MFI is undefined
    without volume; treating each bar as volume 1 would draw a plausible line
    that is not MFI. Callers draw nothing for NaN.
    """
    empty = pd.Series(np.nan, index=close.index)
    if volume is None:
        return empty
    vol = pd.to_numeric(volume, errors="coerce").astype("float64").fillna(0.0)
    tp = (high.astype("float64") + low.astype("float64") + close.astype("float64")) / 3.0
    flow = tp * vol
    change = tp.diff()
    positive = flow.where(change > 0, 0.0).where(change.notna())
    pos_sum = positive.rolling(length).sum()
    total = flow.where(change.notna()).rolling(length).sum().replace(0, np.nan)
    return 100.0 * pos_sum / total


def calc_vwap_bands(
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    volume: pd.Series | None,
    num_dev: float = 2.0,
    session_start: time | None = None,
    price: pd.Series | None = None,
):
    """Session VWAP with volume-weighted standard-deviation bands.

    The standard broker-platform formulation (num dev up +2, num dev dn -2,
    timeframe DAY):

        typical price  tp = (high + low + close) / 3
        vwap              = Σ(tp · vol) / Σ(vol)
        variance          = Σ(vol · (tp − vwap)²) / Σ(vol)
        bands             = vwap ± num_dev · √variance

    Both sums are CUMULATIVE WITHIN A TRADING SESSION and reset at each new
    session -- that reset is what makes it VWAP rather than a rolling
    average, and it is why the line jumps at a session boundary instead of
    carrying yesterday's mean forward. At the first bar of a session the
    variance is still zero, so vwap == upper == lower there by construction;
    the bands fan out as volume accumulates. That convergence is expected.

    `session_start` is the session's opening wall-clock time and decides WHERE
    that reset lands. Pass it whenever the session can cross midnight: an
    18:00-17:00 Globex session is one continuous session, but anchoring on the
    calendar date splits it at 00:00 and collapses the bands mid-session.
    None (or 00:00) keeps the plain calendar-date behaviour, which is correct
    for a 24-hour chart and for any session contained within one date.

    The variance is volume-weighted around the running VWAP, not a plain
    rolling std of price, so the bands widen with genuinely heavy two-sided
    trade rather than with volatility alone.

    Returns (vwap, upper, lower). All three are all-NaN when `volume` is
    absent or sums to zero for a session -- VWAP is undefined without volume,
    and inventing it (e.g. treating every bar as volume 1, which silently
    degrades to a mean of typical price) would produce a plausible-looking
    line that is not VWAP. Callers should treat NaN as "not available" and
    simply not draw it.
    """
    empty = pd.Series(np.nan, index=close.index)
    if volume is None:
        return empty, empty.copy(), empty.copy()

    vol = pd.to_numeric(volume, errors="coerce").astype("float64").fillna(0.0)

    # WHICH PRICE EACH BAR CONTRIBUTES
    #
    # (H+L+C)/3 is the textbook typical price and the default here. It is NOT
    # what a broker platform's VWAP study uses: thinkorswim accumulates each
    # bar's OWN volume-weighted price -- its vwap() fundamental, computed from
    # the ticks inside that bar -- which is a different number whenever trade
    # is not evenly spread across the bar's range.
    #
    # The gap is small per bar and compounds over a session. Measured on /ES
    # 30m, 2026-08-13, bar opening 13:00 CT, Globex anchor, against a screen
    # showing VWAP 7809.89 / sigma 14.98:
    #
    #     (H+L+C)/3            7810.2336  sigma 14.9233   0 of 5 whole numbers
    #     bar's own VWAP       7809.9279  sigma 15.0147   5 of 5, -1 sigma exact
    #
    # `price` carries that per-bar figure when the caller has finer data to
    # build it from -- see resample_ohlcv(with_vwap_price=True), which computes
    # it from the source bars each output bar was aggregated from. Left None it
    # falls back to (H+L+C)/3, which is also exactly what the finer calculation
    # collapses to when the source and the target are the same resolution.
    if price is not None:
        tp = pd.to_numeric(price, errors="coerce").astype("float64")
        fallback = (high.astype("float64") + low.astype("float64")
                    + close.astype("float64")) / 3.0
        tp = tp.where(tp.notna(), fallback)
    else:
        tp = (high.astype("float64") + low.astype("float64")
              + close.astype("float64")) / 3.0

    # Group by SESSION so each session accumulates on its own. A DatetimeIndex
    # is required for that; without one there are no sessions to reset on, so
    # fall back to a single continuous accumulation.
    #
    # Anchoring on the calendar date is only correct when the session does not
    # cross midnight. For an overnight/Globex session (18:00-17:00) the reset
    # landed at 00:00 -- six hours INTO the session -- so the bands collapsed
    # to zero width in the middle of a continuous session and rebuilt from
    # scratch. Measured on ES 2026-08-10..11: band width 24.555 at 23:55, then
    # 0.000 at 00:00. Shifting the index back by session_start puts the
    # session's own open at midnight of the shifted clock, so normalize()
    # groups the whole session together.
    #
    # For a session that does not wrap (09:30-16:00) this is identical to the
    # calendar date, because every bar already falls on one date.
    if isinstance(close.index, pd.DatetimeIndex):
        anchor, when = pd.Timedelta(0), close.index
        if session_start is not None:
            when = last_minutes(when)
            anchor = pd.Timedelta(
                hours=session_start.hour,
                minutes=session_start.minute,
                seconds=session_start.second,
            )
        elif len(when):   # 24 hours: only the first candle can be labelled before the midnight it starts at
            when = when[:0].append(last_minutes(when)[:1]).append(when[1:])
        day = (when - anchor).normalize()
    else:
        day = pd.Index([0] * len(close))

    cum_vol = vol.groupby(day).cumsum()
    cum_pv = (tp * vol).groupby(day).cumsum()

    safe_vol = cum_vol.where(cum_vol > 0)
    vwap = cum_pv / safe_vol

    # Σ(vol·(tp − vwap)²) expanded to Σ(vol·tp²)/Σvol − vwap², which needs one
    # cumulative pass instead of a second one per bar against a moving mean.
    cum_pv2 = (tp.pow(2) * vol).groupby(day).cumsum()
    variance = (cum_pv2 / safe_vol) - vwap.pow(2)
    std = np.sqrt(variance.clip(lower=0.0))   # clip: float error can dip below 0

    return vwap, vwap + num_dev * std, vwap - num_dev * std


def compute_rangebreaks(index: pd.DatetimeIndex, gap_factor: float = 8.0,
                        max_breaks: int = 400) -> list[dict]:
    """Periods a time axis should skip so bars read as one continuous series.

    Session filtering keeps only in-session bars, but a date axis still
    reserves space for the hours it removed -- an 09:30-16:00 session leaves
    an ~18h void every night and ~60h every weekend, and the chart renders as
    islands of candles separated by blank stretches.

    Breaks are derived from the timestamps themselves rather than from
    hardcoded market hours, so whatever produced the gap -- session filter,
    weekend, holiday, venue maintenance, or a hole in the data -- is skipped
    without anything needing to know which instrument trades when.

    A gap qualifies only if it is well clear of the normal bar spacing.
    gap_factor 8 -- 40 minutes on a 5-minute chart -- was chosen by measuring
    both a dense and a sparse series rather than picked for feel:

        ES  5m, one week   2 breaks at every factor from 1.5 to 20
        BTC 5m, two weeks  144 / 40 / 18 / 11 breaks at 1.5 / 4 / 8 / 20

    Dense in-session data is insensitive to the threshold -- only the
    overnight voids ever qualify. A sparse series is very sensitive, and a low
    factor there starts compressing ordinary holes in the data, which
    misrepresents elapsed time. 8 keeps session and weekend boundaries (those
    run to hundreds of times the median) while leaving a handful of missing
    bars visible as the gap they are.

    Returns Plotly rangebreak dicts: [{"bounds": [start, end]}, ...].
    """
    if len(index) < 3:
        return []
    deltas = np.diff(index.values).astype("timedelta64[ns]").astype("int64")
    deltas = deltas[deltas > 0]
    if deltas.size == 0:
        return []
    step = int(np.median(deltas))
    if step <= 0:
        return []

    out: list[dict] = []
    # Daily bars: a weekend is two missing days against one-day spacing, which
    # no gap factor catches, so an equity or futures daily chart would show an
    # empty Saturday and Sunday every week. Skip weekends by day of week -- but
    # only when no bar falls on one, because crypto trades them.
    day_ns = 86_400 * 10**9
    if 20 * 3600 * 10**9 <= step < 6 * day_ns and not (index.dayofweek >= 5).any():
        out.append({"bounds": ["sat", "mon"]})
    prev = index[0]
    for cur in index[1:]:
        if len(out) >= max_breaks:
            break
        if (cur - prev).value > step * gap_factor:
            # Start one step after the last bar so it keeps its full width,
            # and end exactly on the next one.
            out.append({"bounds": [
                str(prev + pd.Timedelta(step, unit="ns")),
                str(cur),
            ]})
        prev = cur
    return out


def calc_volume_profile(
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    volume: pd.Series | None,
    bins: int = 48,
    value_area_pct: float = 0.70,
) -> dict:
    """Volume Profile with POC and the value-area bounds.

    Standard construction:

    * the price range is split into `bins` equal buckets;
    * each bar spreads its volume evenly across the buckets its high-low range
      touches, rather than dumping it all at the close -- a wide bar genuinely
      traded across its whole range, and close-only assignment produces a
      spiky profile that moves with the timeframe;
    * **POC** (point of control) is the bucket holding the most volume;
    * the **value area** grows outward from the POC, repeatedly taking
      whichever neighbour -- above or below -- holds more volume, until
      `value_area_pct` of total volume is enclosed. **VAH** and **VAL** are its
      upper and lower price bounds.

    Returns {"prices", "volumes", "poc", "vah", "val", "bin_size"}; every
    value is None/empty when there is no volume to profile, since a profile
    without volume is not a thing that can be approximated.
    """
    empty: dict = {"prices": [], "volumes": [], "poc": None, "val": None,
             "vah": None, "bin_size": None}
    if volume is None or len(close) == 0:
        return empty

    vol = pd.to_numeric(volume, errors="coerce").astype("float64").fillna(0.0)
    if float(vol.sum()) <= 0:
        return empty

    lo = float(low.min())
    hi = float(high.max())
    if not np.isfinite(lo) or not np.isfinite(hi) or hi <= lo:
        return empty

    edges = np.linspace(lo, hi, bins + 1)
    centers = (edges[:-1] + edges[1:]) / 2.0
    bucket_vol = np.zeros(bins, dtype="float64")

    h = high.astype("float64").to_numpy()
    l = low.astype("float64").to_numpy()
    v = vol.to_numpy()
    for bar_low, bar_high, bar_vol in zip(l, h, v):
        if bar_vol <= 0:
            continue
        # x bins / range, not // width: the rounded width put a price lying on a row's edge
        # into the row below (2026-12-16, POC one row off the chart's).
        first = int(np.clip((bar_low - lo) * bins // (hi - lo), 0, bins - 1))
        last = int(np.clip((bar_high - lo) * bins // (hi - lo), 0, bins - 1))
        touched = last - first + 1
        bucket_vol[first:last + 1] += bar_vol / touched

    total = bucket_vol.sum()
    if total <= 0:
        return empty

    poc_i = int(bucket_vol.argmax())
    # Grow outward from the POC, always taking the richer side.
    target = total * value_area_pct
    covered = bucket_vol[poc_i]
    below, above = poc_i, poc_i
    while covered < target and (below > 0 or above < bins - 1):
        take_below = bucket_vol[below - 1] if below > 0 else -1.0
        take_above = bucket_vol[above + 1] if above < bins - 1 else -1.0
        if take_above >= take_below:
            above += 1
            covered += take_above
        else:
            below -= 1
            covered += take_below

    return {
        "prices": [float(x) for x in centers],
        "volumes": [float(x) for x in bucket_vol],
        "poc": float(centers[poc_i]),
        "val": float(edges[below]),
        "vah": float(edges[above + 1]),
        "bin_size": (hi - lo) / bins,
    }
