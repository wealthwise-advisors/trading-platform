"""Backtest result store, keyed by backtest_id.

An in-memory cache in front of the SQLite database in `db/`. Results are
written there on save and read back on a miss, so a restart no longer throws
away every result the user has run.

WHY THERE IS STILL A CACHE
--------------------------
Loading a result means one row, its trades, and reading two Parquet files back
into pandas. A single dashboard page view hits six endpoints against the same
backtest_id, so without the cache that work happens six times for one screen.
The database is the record; the dict is what keeps a page load cheap.

WHAT LIVES WHERE
----------------
Scalars and trades are rows in SQLite -- they are the parts you can ask
questions about, and `db.backtests.summaries()` exists for exactly that. The
equity curve and the OHLCV frame stay as Parquet beside the database; the note
at the top of db/schema.sql explains why they are not shredded into rows.

FAILING SOFT, ON PURPOSE
------------------------
Persistence must never break a backtest. Every database call here is wrapped:
an unwritable directory, a locked file, a missing parquet engine -- all of it
logs and carries on as the in-memory cache. A failed write costs history; a
raised exception would cost the run that just finished.

THE CACHE IS KEYED BY OWNER TOO
-------------------------------
`_store` used to be keyed by backtest_id alone. Adding user_id to the database
would not have been enough on its own: a cache hit returns before any query
runs, so a second user asking for a cached id would have been handed the first
user's result without SQLite ever being consulted. The scoped key is what makes
that unreachable rather than merely unlikely -- there is no code path that can
read another owner's entry, because the entry is not filed under a key that
another owner can construct.

The failing-soft rule above is deliberately NOT extended to ownership. A
database error means history is lost and the run still returns; an ownership
mismatch means someone is asking for what is not theirs, and that returns
nothing at all.
"""

import logging
import uuid
from dataclasses import dataclass, field
from datetime import time as time_type

from db import backtests as repo
from src.backtesting.results import BacktestResults

log = logging.getLogger(__name__)


@dataclass
class StoredBacktest:
    results: BacktestResults
    data_source: str
    session_start: time_type
    session_end: time_type
    #: What made the run, so a live run's strategy can keep going on new bars
    #: (upgrade plan, Feature 2). None for runs loaded back from the database.
    strategy_id: str | None = None
    params: dict | None = None
    contracts: int = 1
    live_runner: object | None = None
    #: The run's 1-minute bars, loaded the first time a finer timeframe is asked for (2026-12-03).
    minutes: object | None = None
    #: The candles before the run, per timeframe (src/data/warmup.py).
    warm: dict = field(default_factory=dict)
    #: Swing counts behind the CVD clusters (src/analysis/cvd_cluster.py).
    cluster_cache: dict = field(default_factory=dict)


#: Keyed by (user_id, backtest_id). See the note in the module docstring.
_store: dict[tuple[int, str], StoredBacktest] = {}
#: Results kept in memory. Every interval click is a fresh run, so the cache grew
#: until the server ran out of memory; the database still holds every run.
MAX_CACHED = 50


def _remember(key: tuple[int, str], stored: StoredBacktest) -> None:
    _store.pop(key, None)                 # re-insert so it counts as newest
    _store[key] = stored
    while len(_store) > MAX_CACHED:       # dicts keep insertion order: drop the oldest
        _store.pop(next(iter(_store)))


def save(results: BacktestResults, data_source: str, session_start: time_type,
        session_end: time_type, user_id: int) -> str:
    backtest_id = f"AT-{uuid.uuid4().hex[:10]}"
    _remember((user_id, backtest_id), StoredBacktest(results, data_source,
                                                     session_start, session_end))
    try:
        repo.insert(backtest_id, results, data_source, session_start, session_end,
                    user_id=user_id)
    except Exception:
        # The run succeeded and is in memory; only its history is lost.
        log.exception("could not persist backtest %s -- serving from memory only",
                      backtest_id)
    return backtest_id


def get(backtest_id: str, user_id: int) -> StoredBacktest | None:
    """This user's result, or None. None also means "not yours"."""
    stored = _store.get((user_id, backtest_id))
    if stored is not None:
        return stored
    try:
        found = repo.fetch(backtest_id, user_id=user_id)
    except Exception:
        log.exception("could not load backtest %s from the database", backtest_id)
        return None
    if found is None:
        return None
    stored = StoredBacktest(*found)
    _remember((user_id, backtest_id), stored)   # warm the cache for the next endpoint
    return stored


def list_ids(user_id: int) -> list[str]:
    """This user's backtest ids, newest first. Ids only in memory are included."""
    try:
        ids = repo.list_ids(user_id=user_id)
    except Exception:
        log.exception("could not list backtests")
        ids = []
    for owner, bid in _store:
        if owner == user_id and bid not in ids:
            ids.append(bid)
    return ids


def summaries(user_id: int, **kw) -> list[dict]:
    """Query across this user's runs -- symbol, min_sharpe, since, limit."""
    try:
        return repo.summaries(user_id=user_id, **kw)
    except Exception:
        log.exception("could not query backtest summaries")
        return []


def delete(backtest_id: str, user_id: int) -> bool:
    """Drop this user's result from the cache and the database.

    True if anything was there. Another user's backtest is left untouched and
    reported as absent.
    """
    had = _store.pop((user_id, backtest_id), None) is not None
    try:
        had = repo.delete(backtest_id, user_id=user_id) or had
    except Exception:
        log.exception("could not delete backtest %s", backtest_id)
    return had
