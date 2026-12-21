"""
SchwabDataProvider — historical OHLCV bars from Charles Schwab market data API.

Credentials in config/credentials.yaml (gitignored):
  schwab:
    app_key: "YOUR_32_CHAR_APP_KEY"
    app_secret: "YOUR_16_CHAR_SECRET"
    callback_url: "https://127.0.0.1"
    tokens_file: "config/schwab_tokens.json"

Authentication flow (first time or every 7 days):
  1. provider.get_auth_url()         → open in browser
  2. Approve → browser redirects to callback URL with ?code=...
  3. provider.complete_auth(url)     → exchanges code for tokens

After initial auth the access token (30 min) is auto-refreshed by a daemon
thread inside the schwabdev Client. The refresh token lives 7 days — the
Streamlit sidebar widget warns 24 h before expiry.
"""

from __future__ import annotations

import base64
import datetime
from urllib.parse import urlparse, parse_qs, unquote
import json
from datetime import timezone
from pathlib import Path
from typing import Iterator, Optional, Tuple

import numpy as np
import pandas as pd
import requests
from loguru import logger

from .base_provider import DataProvider, Bar
from .resample import TF_MINUTES as _TF_MINUTES, bar_anchor, resample_ohlcv
from ..config import resolve_config_dir


_FUTURES_ROOTS = {
    "ES", "NQ", "MES", "MNQ", "RTY", "YM",
    "CL", "NG", "MCL", "RB", "HO",
    "GC", "SI", "MGC", "HG",
    "ZN", "ZB", "ZF", "ZT",
}

# How far back Schwab actually serves intraday bars.
#
# Measured 2026-08-11 by walking single-day probes backwards and bisecting the
# boundary, rather than taken from documentation:
#
#     /ES  5m   oldest data ~204 days back (2026-01-19), nothing by 205
#     /ES  1h   oldest data ~259 days back (2025-11-25), nothing by 261
#     AAPL 5m   oldest data ~208 days back (2026-01-15), nothing by 210
#
# Minute-based frequencies are the tighter constraint and the common case, so
# 180 is used: comfortably inside the measured ~204 so the boundary itself
# never gets advertised as available, and a round "about six months" to state
# to a user. Daily bars go back much further and are not covered by this.
#
# This is a moving window relative to today, not a fixed date -- which is why
# a request that worked last month can start failing without anything changing
# locally.
INTRADAY_LOOKBACK_DAYS = 180

# Maps timeframe string → (Schwab frequencyType, frequency)
_TF_MAP: dict[str, tuple[str, int]] = {
    "1m":  ("minute", 1),
    "5m":  ("minute", 5),
    "10m": ("minute", 10),
    "15m": ("minute", 15),
    "30m": ("minute", 30),
    "1h":  ("minute", 30),   # resampled client-side, like the intervals below
}

#: Minutes per timeframe label the app can ask for. Schwab serves only the
#: frequencies in _TF_MAP, so anything else is fetched at the largest frequency
#: that DIVIDES it and aggregated here. Resampling from a non-divisor would put
#: the wrong amount of market time in a bar -- a 45m bar built from 30m data
#: would hold 30 or 60 minutes -- so the divisor requirement is not optional.
# _TF_MINUTES is imported from resample rather than redeclared. It used to be a
# third copy of the same table, so adding a timeframe to the aggregator left this
# provider rejecting it -- which is how "2m" reached the selector while
# build_timeframe still raised "Unsupported timeframe '2m'".
_NATIVE_MINUTES = {"1m": 1, "5m": 5, "10m": 10, "15m": 15, "30m": 30}

#: Daily and weekly bars, which Schwab serves natively. Unlike minute bars they
#: go back years, so they are fetched in one request, not 30-day chunks.
_DAY_PLANS: dict[str, tuple[str, int]] = {"1d": ("daily", 1), "1w": ("weekly", 1), "1mo": ("monthly", 1)}


def _fetch_plan(timeframe: str):
    """(frequencyType, frequency, resample_alias_or_None) for a timeframe."""
    if timeframe in _DAY_PLANS:
        return (*_DAY_PLANS[timeframe], None)
    if timeframe in _TF_MAP and timeframe != "1h":
        return (*_TF_MAP[timeframe], None)
    if timeframe not in _TF_MINUTES:
        raise ValueError(
            f"Unsupported timeframe {timeframe!r}. Supported: {sorted(_TF_MINUTES)}"
        )
    want = _TF_MINUTES[timeframe]
    base = max((k for k, m in _NATIVE_MINUTES.items() if want % m == 0),
               key=lambda k: _NATIVE_MINUTES[k])
    return (*_TF_MAP[base], f"{want}min")

_OHLCV_AGG = {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}


def fold_weekend_daily_bars(df: pd.DataFrame) -> pd.DataFrame:
    """
    Daily bars dated on a weekend belong to the following Monday.

    Schwab's oldest /ES history (Nov 2006 - Apr 2007) has 22 of them -- 21
    Sunday-evening sessions served as bars of their own, and one Saturday. The
    app's rule is that the Sunday-evening session is MONDAY's trading day (see
    _resample_days). Left as they were, any weekend bar also stops the chart
    hiding weekends, so a twenty-year daily chart showed every weekend as a gap.
    """
    if df.empty:
        return df
    dow = df.index.dayofweek
    if not (dow >= 5).any():
        return df
    shift = pd.to_timedelta(np.where(dow == 5, 2, np.where(dow == 6, 1, 0)), unit="D")
    key = df.index + shift
    agg = {k: v for k, v in _OHLCV_AGG.items() if k in df.columns}
    out = df.groupby(key, sort=True).agg(agg)
    out.index = pd.DatetimeIndex(out.index, name=df.index.name)
    return out


def build_timeframe(df: pd.DataFrame, timeframe: str, symbol: str | None = None) -> pd.DataFrame:
    """
    Turn natively-fetched bars into `timeframe` bars.

    A no-op for the frequencies Schwab serves directly (1/5/10/15/30m); the rest
    -- 20m, 25m, 35m, 40m, 45m, 1h -- are aggregated here on the session grid.

    Split out of load() so it is reachable without credentials or a network
    call. It was inline, which meant the only way to exercise it was against the
    live API, which meant in practice it was never exercised at all -- and it sat
    there resampling on a midnight grid through three rounds of "the bars are
    wrong" while the tests all passed against a separate copy of the logic.
    """
    _freq_type, _freq, resample_to = _fetch_plan(timeframe)
    if resample_to is None:
        return df
    return resample_ohlcv(df, timeframe, bar_anchor(symbol))


class SchwabDataProvider(DataProvider):
    """Fetch OHLCV bars from Schwab market data API (price_history endpoint)."""

    #: Real 1-minute candles: the engine adds their Delta up into larger candles.
    real_minutes = True

    _REFRESH_TTL = 7 * 24 * 3600   # seconds
    _ACCESS_TTL  = 1800             # seconds
    _BASE_URL    = "https://api.schwabapi.com"

    def __init__(self, tokens_file: Optional[str] = None, session_start=None):
        #: Session open. Only used to anchor resample bins for the timeframes
        #: Schwab does not serve natively -- see load(). None keeps the
        #: calendar-day default, which is what a 24-hour chart wants.
        self.session_start = session_start
        creds = self._load_credentials()
        self._app_key      = creds["app_key"]
        self._app_secret   = creds["app_secret"]
        self._callback_url = creds.get("callback_url", "https://127.0.0.1")
        _default_tokens = str(resolve_config_dir() / "schwab_tokens.json")
        self._tokens_file = tokens_file or creds.get("tokens_file", _default_tokens)
        self._client = None   # lazily created after initial auth

    # ------------------------------------------------------------------
    # Credentials loading
    # ------------------------------------------------------------------

    @staticmethod
    def _load_credentials() -> dict:
        try:
            import yaml
            cfg_path = resolve_config_dir() / "credentials.yaml"
            with open(cfg_path) as f:
                cfg = yaml.safe_load(f)
            schwab = cfg.get("schwab", {})
            if not schwab.get("app_key") or not schwab.get("app_secret"):
                raise ValueError(
                    "Schwab credentials missing in config/credentials.yaml.\n"
                    "Add a 'schwab:' section with app_key and app_secret.\n"
                    "See config/credentials.yaml.example for the template."
                )
            return schwab
        except FileNotFoundError:
            raise FileNotFoundError(
                "config/credentials.yaml not found.\n"
                "Copy config/credentials.yaml.example to config/credentials.yaml "
                "and fill in your Schwab app credentials."
            )

    # ------------------------------------------------------------------
    # Token file I/O
    # ------------------------------------------------------------------

    def _read_tokens(self) -> Tuple[Optional[datetime.datetime], Optional[datetime.datetime], Optional[dict]]:
        try:
            with open(self._tokens_file) as f:
                d = json.load(f)
            at = datetime.datetime.fromisoformat(d["access_token_issued"])
            rt = datetime.datetime.fromisoformat(d["refresh_token_issued"])
            return at, rt, d["token_dictionary"]
        except Exception:
            return None, None, None

    def _write_tokens(
        self,
        at_issued: datetime.datetime,
        rt_issued: datetime.datetime,
        token_dict: dict,
    ) -> None:
        Path(self._tokens_file).parent.mkdir(parents=True, exist_ok=True)
        # Write beside it, then swap: a restart mid-write used to leave an empty
        # file, and no Schwab data until sir sent a new token. Shared with the
        # schwabdev client so overlapping saves cannot collide.
        from .schwabdev.api import save_json_whole
        save_json_whole(self._tokens_file, {
            "access_token_issued": at_issued.isoformat(),
            "refresh_token_issued": rt_issued.isoformat(),
            "token_dictionary": token_dict,
        })

    # ------------------------------------------------------------------
    # Auth status — exposed to the Streamlit widget
    # ------------------------------------------------------------------

    def is_authenticated(self) -> bool:
        """True if a tokens file exists with a non-expired refresh token."""
        _, rt_issued, td = self._read_tokens()
        if None in (rt_issued, td):
            return False
        age = (datetime.datetime.now(timezone.utc) - rt_issued).total_seconds()
        return age < self._REFRESH_TTL

    def refresh_token_hours_remaining(self) -> float:
        """Hours until the refresh token (7-day window) expires. 0 if expired."""
        _, rt_issued, td = self._read_tokens()
        if None in (rt_issued, td):
            return 0.0
        age = (datetime.datetime.now(timezone.utc) - rt_issued).total_seconds()
        return max(0.0, (self._REFRESH_TTL - age) / 3600)

    def needs_reauth(self) -> bool:
        """True when refresh token expires in < 24 hours."""
        return self.refresh_token_hours_remaining() < 24

    # ------------------------------------------------------------------
    # OAuth helpers (no webbrowser / no input() — UI handles interaction)
    # ------------------------------------------------------------------

    def _auth_header(self) -> str:
        return base64.b64encode(f"{self._app_key}:{self._app_secret}".encode()).decode()

    def _post_oauth_token(self, grant_type: str, code: str) -> requests.Response:
        headers = {
            "Authorization": f"Basic {self._auth_header()}",
            "Content-Type": "application/x-www-form-urlencoded",
        }
        if grant_type == "authorization_code":
            data = {"grant_type": "authorization_code", "code": code, "redirect_uri": self._callback_url}
        else:
            data = {"grant_type": "refresh_token", "refresh_token": code}
        return requests.post(f"{self._BASE_URL}/v1/oauth/token", headers=headers, data=data, timeout=15)

    def get_auth_url(self) -> str:
        """Return the Schwab OAuth2 authorization URL (open in browser)."""
        return (
            f"{self._BASE_URL}/v1/oauth/authorize"
            f"?client_id={self._app_key}&redirect_uri={self._callback_url}"
        )

    def complete_auth(self, redirect_url: str) -> None:
        """
        Exchange the authorization code from the browser redirect URL for tokens.

        Call this after the user pastes the redirect URL from their browser.
        Writes schwab_tokens.json and resets the internal client so the next
        load() call creates a fresh authenticated Client.
        """
        # Parse the query string properly rather than slicing between "code="
        # and a literal "%40".
        #
        # Schwab auth codes end with "@". The address bar shows that
        # percent-encoded, but several browsers COPY the decoded form, and the
        # old slice raised "Could not parse auth code" on exactly that -- the
        # most common way a user pastes this. It also failed when the code had
        # no trailing "@" at all, and could slice backwards if "%40" happened
        # to appear before "code=".
        #
        # unquote() is a no-op on an already-decoded value, so both forms work.
        parsed = urlparse(redirect_url.strip())
        code = unquote(parse_qs(parsed.query).get("code", [""])[0]).strip()
        if not code:
            raise ValueError(
                "Could not find an auth code in that URL.\n"
                "Paste the whole address bar URL from after you approved at "
                "Schwab -- it looks like https://127.0.0.1/?code=...&session=..."
            )
        resp = self._post_oauth_token("authorization_code", code)
        if not resp.ok:
            raise RuntimeError(f"Schwab auth failed ({resp.status_code}): {resp.text}")
        now = datetime.datetime.now(timezone.utc)
        self._write_tokens(now, now, resp.json())
        self._client = None   # force re-creation with new tokens
        logger.info("Schwab tokens written — authentication complete.")

    # ------------------------------------------------------------------
    # Lazy client init (requires valid tokens)
    # ------------------------------------------------------------------

    def _ensure_client(self) -> None:
        if self._client is not None:
            return
        if not self.is_authenticated():
            raise RuntimeError(
                "Schwab tokens are missing or expired.\n"
                "Use the re-authenticate widget in the sidebar."
            )
        from .schwabdev import Client
        self._client = Client(
            self._app_key,
            self._app_secret,
            self._callback_url,
            self._tokens_file,
            update_tokens_auto=True,
            verbose=False,
        )

    # ------------------------------------------------------------------
    # Symbol mapping
    # ------------------------------------------------------------------

    @staticmethod
    def _to_schwab_symbol(symbol: str) -> str:
        if symbol.startswith("/"):
            return symbol
        root = symbol.upper()
        if root in _FUTURES_ROOTS:
            return f"/{root}"
        return symbol

    # ------------------------------------------------------------------
    # Quotes
    # ------------------------------------------------------------------

    def quotes(self, symbols: list[str]) -> list[dict]:
        """Last price and session change per symbol, as Schwab reports them.

        THE KEY IS NOT THE SYMBOL YOU ASKED FOR. Ask for "/ES" and the reply
        is keyed "/ESZ26" -- Schwab resolves a futures root to the active
        contract. Looking the root up directly finds nothing, which is how the
        first version of this returned an empty watchlist against a live,
        authenticated account. Indices keep the symbol they were given
        ("$SPX"), so both are handled: exact key first, then the one whose key
        or reported symbol starts with the root.

        THE FIELD NAMES ARE NOT ONE SHAPE EITHER. Verified against the live
        API: a FUTURE reports its move as `futurePercentChange` and has no
        `netPercentChange` at all, while an INDEX reports `netPercentChange`
        and no `futurePercentChange`. A symbol the account cannot see comes
        back under "errors" with no quote block.

        Anything without a usable price is ABSENT from the result rather than
        reported as zero: 0.00 beside ES reads as a market that has crashed,
        not as a field this code failed to find.
        """
        self._ensure_client()
        wire = [self._to_schwab_symbol(s) for s in symbols]
        resp = self._client.quotes(wire)
        payload = resp.json() if hasattr(resp, "json") else resp

        def pick(block: dict, *names):
            for n in names:
                v = block.get(n)
                if isinstance(v, (int, float)):
                    return float(v)
            return None

        def entry_for(sent: str, asked: str) -> dict:
            if sent in payload:
                return payload[sent]
            if asked in payload:
                return payload[asked]
            for key, val in payload.items():
                if key.startswith(sent) or str(val.get("symbol", "")).startswith(sent):
                    return val
            return {}

        out: list[dict] = []
        for asked, sent in zip(symbols, wire):
            entry = entry_for(sent, asked)
            q = entry.get("quote") or {}
            last = pick(q, "lastPrice", "mark", "closePrice", "lastPriceInDouble")
            if last is None:
                continue
            out.append({
                "symbol": asked,
                "last": last,
                "change": pick(q, "netChange", "netChangeInDouble") or 0.0,
                "change_pct": pick(q, "futurePercentChange", "netPercentChange",
                                   "netPercentChangeInDouble") or 0.0,
                # The contract the root resolved to, so a watchlist row can say
                # WHICH ES it is quoting rather than implying the root trades.
                "contract": entry.get("symbol") or sent,
            })
        return out

    # ------------------------------------------------------------------
    # DataProvider.load()
    # ------------------------------------------------------------------

    def load(
        self,
        symbol: str,
        start: datetime.datetime,
        end: datetime.datetime,
        timeframe: str = "1m",
    ) -> pd.DataFrame:
        self._ensure_client()

        freq_type, freq, resample_to = _fetch_plan(timeframe)
        schwab_sym = self._to_schwab_symbol(symbol)
        logger.info(f"Schwab: {schwab_sym} {timeframe} bars {start.date()} → {end.date()}")

        # Minute bars in 30-day windows (Schwab minute data limit ≈ 47 days).
        # Daily and weekly bars in one request: they span years, and Schwab only
        # accepts those frequencies with a month or year period type.
        intraday = freq_type == "minute"
        window = datetime.timedelta(days=30) if intraday else (end - start) + datetime.timedelta(seconds=1)
        period_type = None if intraday else "year"
        frames: list[pd.DataFrame] = []
        chunk_start = start
        while chunk_start < end:
            chunk_end = min(chunk_start + window, end)
            chunk = self._fetch_chunk(schwab_sym, freq_type, freq, chunk_start, chunk_end,
                                      period_type=period_type)
            if not chunk.empty:
                frames.append(chunk)
            chunk_start = chunk_end + datetime.timedelta(seconds=1)

        if not frames:
            oldest = datetime.datetime.now() - datetime.timedelta(days=INTRADAY_LOOKBACK_DAYS)
            hint = ""
            if intraday and start < oldest:
                hint = (
                    f"\nThat start date is {(datetime.datetime.now() - start).days} days back. "
                    f"Schwab serves roughly the last {INTRADAY_LOOKBACK_DAYS} days of intraday "
                    f"bars, i.e. nothing before about {oldest.date()}. "
                    "For older history use the CSV data source."
                )
            raise ValueError(
                f"No data returned from Schwab for {schwab_sym} "
                f"between {start} and {end}.{hint}"
                + ("" if hint else "\nCheck the symbol, date range, and that your "
                                   "account has data access.")
            )

        df = pd.concat(frames).sort_index()
        df = df[~df.index.duplicated(keep="first")]
        df = df.loc[start:end]

        # Anything Schwab does not serve natively is aggregated on the session
        # grid, the same way every other path in the app does it. This used to
        # be a bare df.resample() here, which anchors bins at MIDNIGHT, so all
        # six built timeframes started their session on the wrong minute
        # (09:30 session: 20m opened 09:40, 45m at 09:45, 1h at 10:00).
        df = build_timeframe(df, timeframe, symbol)
        if timeframe == "1d":
            df = fold_weekend_daily_bars(df)

        logger.info(f"  {len(df)} {timeframe} bars  ({df.index.min()} → {df.index.max()})")
        return df

    def _fetch_chunk(
        self,
        symbol: str,
        freq_type: str,
        freq: int,
        start: datetime.datetime,
        end: datetime.datetime,
        period_type: str | None = None,
    ) -> pd.DataFrame:
        from zoneinfo import ZoneInfo
        _ET = ZoneInfo("America/New_York")
        # start/end are naive ET datetimes; localize as ET so dt.timestamp()
        # in schwabdev produces the correct UTC epoch regardless of machine timezone.
        start_et = start.replace(tzinfo=_ET)
        end_et   = end.replace(tzinfo=_ET)
        # periodType only for daily/weekly: minute requests have always gone
        # without one, and stay exactly as they were.
        extra = {"periodType": period_type} if period_type else {}
        resp = self._client.price_history(
            symbol=symbol,
            frequencyType=freq_type,
            frequency=freq,
            startDate=start_et,
            endDate=end_et,
            needExtendedHoursData=True,
            **extra,
        )
        if not resp.ok:
            logger.warning(f"Schwab API {resp.status_code}: {resp.text[:200]}")
            return pd.DataFrame()

        data = resp.json()
        if data.get("empty", True) or not data.get("candles"):
            return pd.DataFrame()

        rows = []
        for c in data["candles"]:
            ts = (
                datetime.datetime.fromtimestamp(c["datetime"] / 1000, tz=timezone.utc)
                .astimezone(_ET)
                .replace(tzinfo=None)
            )
            rows.append({
                "timestamp": ts,
                "open":   float(c["open"]),
                "high":   float(c["high"]),
                "low":    float(c["low"]),
                "close":  float(c["close"]),
                "volume": float(c.get("volume", 0)),
            })

        return pd.DataFrame(rows).set_index("timestamp")

    # ------------------------------------------------------------------
    # Streaming — not yet implemented
    # ------------------------------------------------------------------

    def stream(self, symbol: str, timeframe: str = "1m") -> Iterator[Bar]:
        raise NotImplementedError("SchwabDataProvider.stream() is not yet implemented.")
