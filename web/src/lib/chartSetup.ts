/**
 * Chart setup: how many days of history each timeframe loads.
 *
 * THE TABLE BELOW IS THE ONLY SOURCE OF TRUTH. It was specified for this
 * project on 2026-09-01 and replaces whatever per-timeframe day count the
 * pages applied before.
 *
 *     1m → 2 days     20m → 5 days      2h → 180 days
 *     5m → 2 days     30m → 10 days     4h → 180 days
 *     10m → 3 days    45m → 15 days     1d → Max (20 years)
 *     15m → 4 days     1h → 25 days     1w → Max (20 years)
 *
 * 1m and 5m share 2 days deliberately. That is not a transcription slip, and
 * the surrounding numbers are not a curve with a gap in it: they are separate
 * judgements. Nothing here smooths, fits or extrapolates between them, and
 * nothing should.
 *
 * WHERE THE NUMBERS COME FROM
 * ---------------------------
 * The first eight were specified on 2026-09-01 and owe nothing to any
 * third-party charting platform; a screenshot of one was shown then as an
 * example of the idea, not as data.
 *
 * 2h and 4h were added on 2026-09-15 at 180 days each, and those two values
 * ARE the reference platform's own defaults, read from its interval list in a
 * screenshot shared that day. They were proposed with that source stated and
 * adopted by explicit approval. 180 days also sits inside what Schwab serves
 * for the 30-minute bars both are built from (see INTRADAY_LOOKBACK_DAYS in
 * src/data/schwab_provider.py).
 *
 * 1d and 1w were added on 2026-09-16 as "Max", the reference platform's own
 * entry for them, also by approval. Max is MAX_HISTORY_DAYS (twenty years): a
 * concrete range the date fields can show. Neither is offered by Market Grid,
 * which replays from 1-minute bars -- see INTRADAY_TIMEFRAMES.
 *
 * WHAT IT DOES
 * ------------
 * Selecting a timeframe loads that many days -- automatically, every time, not
 * as a setting applied once. The start date moves and the end date stays, so
 * the window is the last N days rather than N days ending wherever it happened
 * to end. Afterwards the dates and the day stepper still work: this sets the
 * range, it does not lock it.
 *
 * TIMEFRAMES THIS TABLE DOES NOT COVER
 * ------------------------------------
 * The app offers sixteen; the table covers twelve. 3m, 25m, 35m and 1mo
 * (monthly, added 2026-11-12 when the 1M button was found sending a code the
 * API rejected) have no entry, and deliberately get none: `daysFor` returns null and the caller
 * leaves the range exactly as the user had it -- unless it is longer than that
 * timeframe can be served (see startDateForTimeframe). 25m and 35m carry
 * proposals in UNSPECIFIED below, NOT applied. 3m carries none: a value for
 * it was inferred once and explicitly rejected, so it gets no proposal either.
 */
import { MAX_HISTORY_DAYS, MAX_RANGE_DAYS, daysInRange, startDateForDays } from "./dayRange"

/** Exactly as specified. Twelve entries; do not add a thirteenth by inference. */
const SPECIFIED: Record<string, number> = {
  "1m": 2,
  // NO 3m. It replaced 2m in the selector on 2026-10-11 and was briefly given
  // 2 days by inference from 1m and 5m on either side; on 2026-10-12 that was
  // explicitly overruled -- 3m has no specified range and stays blank, like
  // 25m and 35m. Do not reinstate it by the same bracketing argument.
  "5m": 2,
  "10m": 3,
  "15m": 4,
  "20m": 5,
  // 30m and 45m RAISED 2026-10-11, from 10 and 15. Specified directly, not
  // derived: the run of 2/2/2/3/4/5 beneath them would not predict 15 and 20.
  "30m": 15,
  "45m": 20,
  "1h": 25,
  "2h": 180,
  "4h": 180,
  "1d": MAX_HISTORY_DAYS,
  "1w": MAX_HISTORY_DAYS,
}

/**
 * PROPOSALS, NOT SETTINGS. Nothing reads these to load data.
 *
 * The three intervals the app offers that the table does not cover. Each value
 * is the specified entry for the nearest interval BELOW it -- not an average
 * across the gap -- so that adopting one would never hand a coarser bar less
 * history than the finer bar beneath it:
 *
 *   25m → 5, as specified for 20m
 *   35m → 10, as specified for 30m
 *
 * 2m is gone entirely as of 2026-10-11 -- 3m replaced it in the selector. 3m
 * has no specified range (see the note in SPECIFIED). 25m was asked for and not given -- the
 * sentence naming its value broke off -- so it stays a proposal. 35m was not
 * raised. The API still ACCEPTS 2m (see TF_MINUTES in src/data/resample.py):
 * a saved snapshot may name it, and the app no longer offering a timeframe is
 * not a reason to start rejecting one.
 *
 * Move an entry into SPECIFIED to adopt it. Until then the UI shows these
 * timeframes as unset and selecting one leaves the date range alone.
 */
export const UNSPECIFIED: Record<string, number> = {
  "25m": 5,
  "35m": 10,
}

/**
 * The quick timeframe buttons -- Backtest's Interval Picker and the chart
 * toolbar read this ONE list, so the two rows cannot drift apart. 3m and 10m
 * added 2026-10-28 on request.
 */
export const QUICK_INTERVALS = ["1m", "3m", "5m", "10m", "15m", "30m", "1h", "4h", "1d", "1w", "1mo"] as const

/**
 * How an interval is NAMED on screen. The values above are the API's own
 * timeframe codes; the buttons used to send their labels instead ("1D", "1W",
 * "1M"), which the API rejects -- 1D, 1W and 1M never redrew the chart, and
 * nothing said why (found 2026-11-12). "1mo", not "1M": 1M would be one minute.
 */
export function intervalName(tf: string): string {
  return ({ "1d": "1D", "1w": "1W", "1mo": "1M" } as Record<string, string>)[tf] ?? tf
}

/** Every timeframe Backtest and Export Data offer, in bar-interval order. */
export const ALL_CHART_TIMEFRAMES = [
  "1m", "3m", "5m", "10m", "15m", "20m", "25m", "30m", "35m", "40m", "45m", "1h", "2h", "4h", "1d", "1w", "1mo",
] as const

/**
 * Minutes per intraday timeframe -- the frontend's copy of TF_MINUTES in
 * src/data/resample.py.
 *
 * MOVED HERE from ReplayPage on 2026-10-12, beside the list it has to cover.
 * When 3m replaced 2m, the list was updated and this table, sitting alone in
 * another file, was not: TF_MINUTES["3m"] was undefined, so Market Grid
 * computed 3 % 1 as NaN, decided 3m could not be built from 1-minute bars and
 * marked it "refetches", and its bar-close times and row order came out wrong
 * too. A test now fails if any offered intraday timeframe is missing here.
 *
 * 2m stays: the engine still accepts it for stored sessions. 40m is offered again (26 Dec 2026, sir's 12-timeframe study).
 */
export const TF_MINUTES: Record<string, number> = {
  "1m": 1, "2m": 2, "3m": 3, "5m": 5, "10m": 10, "15m": 15, "20m": 20, "25m": 25,
  "30m": 30, "35m": 35, "40m": 40, "45m": 45, "1h": 60, "2h": 120, "4h": 240,
}

/** Daily and weekly bars -- whole trading days, not a bin within one. */
export function isDailyOrLonger(timeframe: string): boolean {
  return timeframe === "1d" || timeframe === "1w" || timeframe === "1mo"
}

/**
 * The timeframes Market Grid offers: every one but daily and weekly. It builds
 * every pane from 1-minute bars, which cannot reach back the years a daily bar
 * is for (see _source_timeframe in api/routers/replay.py).
 */
export const INTRADAY_TIMEFRAMES: string[] = ALL_CHART_TIMEFRAMES.filter((tf) => !isDailyOrLonger(tf))

/** The longest date range a timeframe can be served over. */
export function maxRangeDaysFor(timeframe: string): number {
  return isDailyOrLonger(timeframe) ? MAX_HISTORY_DAYS : MAX_RANGE_DAYS
}

/** Does this timeframe have a specified day count? */
export function isSpecified(timeframe: string): boolean {
  return timeframe in SPECIFIED
}

/** Is its specified range "Max" -- all the history offered? */
export function isMaxHistory(timeframe: string): boolean {
  return daysFor(timeframe) === MAX_HISTORY_DAYS
}

/**
 * Days of history to load for `timeframe`, or null when the table has no
 * entry for it.
 *
 * Null, never a fallback. A number nobody chose would move someone's dates on
 * our authority rather than theirs, and it would look identical on screen to
 * the eight that were actually specified.
 */
export function daysFor(timeframe: string): number | null {
  return SPECIFIED[timeframe] ?? null
}

/**
 * A timeframe's lookback as a short label -- "15 D", or "Max".
 *
 * Null when the table has no entry, so a caller prints the interval alone
 * rather than a number nobody chose. Moved here from lib/intervalPicker when
 * the interval-picker popup was removed on 2026-10-11; it sits beside
 * `daysFor`, which is the only thing it reads.
 */
export function rangeLabel(timeframe: string): string | null {
  const days = daysFor(timeframe)
  if (days == null) return null
  return isMaxHistory(timeframe) ? "Max" : `${days} D`
}

/**
 * Days for a SET of timeframes -- the Market Grid case, where every pane
 * shares one date range.
 *
 * The largest specified entry among them wins. The coarsest pane needs the
 * most history to show anything, and a range that satisfies it contains every
 * finer pane's. Timeframes with no entry are skipped rather than treated as
 * zero, and a selection containing none of the eight returns null so the range
 * is left alone.
 */
export function daysForSet(timeframes: readonly string[]): number | null {
  const known = timeframes.map(daysFor).filter((d): d is number => d != null)
  return known.length ? Math.max(...known) : null
}

/**
 * The start date that charts `timeframe` over its specified history, counting
 * back from `endISO`, or null when nothing should move.
 *
 * This is the whole behaviour the pages apply on a timeframe change, in one
 * place where it can be tested. It used to be four lines inlined into each of
 * two components -- so the rule that actually reaches the user (which end
 * moves, and when nothing moves at all) was only ever exercised by rendering
 * a form.
 *
 * Null covers both reasons to leave the range alone: a timeframe the table
 * does not cover, and an end date that is mid-edit and unparseable. The caller
 * writes nothing in either case, rather than writing a date derived from a
 * number nobody chose or from a string that is not yet a date.
 */
export function startDateForTimeframe(
  endISO: string, timeframe: string, currentStartISO?: string,
): string | null {
  const days = daysFor(timeframe)
  const max = maxRangeDaysFor(timeframe)
  if (days != null) return startDateForDays(endISO, days, max)
  // No day count: the range stays as it is -- unless it is longer than this
  // timeframe can be served, as after switching from Daily's twenty years to
  // 2m. Then it shortens to the longest this timeframe allows, rather than
  // asking for twenty years of 2-minute bars.
  if (currentStartISO) {
    const span = daysInRange(currentStartISO, endISO)
    if (span != null && span > max) return startDateForDays(endISO, max, max)
  }
  return null
}

/** The same for a SET of timeframes sharing one range -- see daysForSet. */
export function startDateForTimeframes(
  endISO: string, timeframes: readonly string[],
): string | null {
  const days = daysForSet(timeframes)
  return days == null ? null : startDateForDays(endISO, days)
}
