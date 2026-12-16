"""
Event-driven backtesting engine for futures.

Flow per bar:
  1. Feed bar to strategy -> optional Signal
  2. Convert Signal -> Order -> PaperBroker
  3. PaperBroker.process_bar() -> fills pending orders against this bar
  4. Reconcile fills into round-trip Trade objects
  5. Track equity curve
"""

from datetime import datetime, time as time_type, timedelta
from typing import Optional
import pandas as pd
from loguru import logger

from ..data.base_provider import Bar, DataProvider
from ..broker.paper_broker import PaperBroker
from ..broker.base_broker import Order, OrderSide, OrderType
from ..strategies.base_strategy import BaseStrategy, Signal, SignalType
from .results import BacktestResults, Trade
from .metrics import compute_metrics

#: web/src/lib/volumeAverage.ts's MAX_LENGTH.
VOLUME_AVG_MAX_LENGTH = 500


class BacktestEngine:
    def __init__(
        self,
        data_provider: DataProvider,
        strategy: BaseStrategy,
        symbol: str,
        timeframe: str = "5m",
        initial_capital: float = 100_000.0,
        commission_per_contract: float = 2.50,
        slippage_ticks: int = 1,
        tick_size: float = 0.25,
        tick_value: float = 12.50,
        point_value: float = 50.0,
        contracts_per_trade: int = 1,
        session_start: Optional[time_type] = None,
        session_end: Optional[time_type] = None,
    ):
        self.data_provider = data_provider
        self.strategy = strategy
        self.symbol = symbol
        self.timeframe = timeframe
        self.initial_capital = initial_capital
        self.point_value = point_value
        self.contracts_per_trade = contracts_per_trade
        self.session_start = session_start
        self.session_end = session_end

        self.commission_per_contract = commission_per_contract
        self.broker = PaperBroker(
            initial_capital=initial_capital,
            commission_per_contract=commission_per_contract,
            slippage_ticks=slippage_ticks,
            tick_size=tick_size,
            tick_value=tick_value,
        )

        self._bars: list[Bar] = []
        self._equity: list[tuple[datetime, float]] = []
        self._open_trade: Optional[Trade] = None
        self._completed_trades: list[Trade] = []
        self._seen_fill_ids: set[str] = set()

    # ------------------------------------------------------------------
    def _attach_minute_delta(self, df: pd.DataFrame, start: datetime, end: datetime) -> pd.DataFrame:
        """Candles loaded at their own timeframe (no session hours, or Daily): load the
        1-minute candles too and add their Delta up onto each candle, with the candle's own
        volume-weighted price for VWAP (2026-12-15: a 24-hour chart used (H+L+C)/3 and its VWAP
        sat 1-2 points off the same chart with session hours). Candles the minutes do not reach
        keep the candle's own estimate (api/serializers.py)."""
        from src.analysis.indicators import with_minute_delta
        from src.data.resample import bar_anchor, day_session_anchor, is_daily_or_longer, resample_ohlcv
        if df.empty or "volume" not in df:
            return df
        # shortcut: minutes only for the last 90 days (Schwab keeps about that much 1m
        # history; years of minutes would be slow); older candles keep their own estimate.
        m_start = max(start, end - timedelta(days=90))
        try:
            minutes = with_minute_delta(self.data_provider.load(self.symbol, m_start, end, "1m"))
        except Exception as e:  # minutes are an improvement, never a reason to fail the run
            logger.warning(f"1-minute Delta unavailable, using each candle's own: {e}")
            return df
        if minutes.empty or "delta" not in minutes:
            return df
        anchor = day_session_anchor(self.symbol) if is_daily_or_longer(self.timeframe) else bar_anchor(self.symbol)
        daily = is_daily_or_longer(self.timeframe)
        built = resample_ohlcv(minutes, self.timeframe, anchor, with_vwap_price=not daily)
        # Daily candles are matched by their trading date: Schwab stamps them 01:00, the resample 00:00.
        keys = df.index.normalize() if daily else df.index
        cols = ["delta"] if daily else ["delta", "vwap_price"]
        return df.assign(**{c: built[c].reindex(keys).to_numpy() for c in cols})

    # Public API
    # ------------------------------------------------------------------

    def run(self, start: datetime, end: datetime) -> BacktestResults:
        logger.info(
            f"Backtest: {self.strategy.name} | {self.symbol} | "
            f"{start.date()} -> {end.date()}"
        )
        df, loaded = self.candles(start, end)
        bars = DataProvider.df_to_bars(df, self.symbol, self.timeframe)
        self.strategy.reset()

        for bar in bars:
            self._on_bar(bar, df)

        # Force-close any open position at last bar close
        if self._open_trade and bars:
            last = bars[-1]
            self._force_close(last.close, last.timestamp)

        equity_series = pd.Series(
            {ts: val for ts, val in self._equity},
            name="equity",
        )

        results = BacktestResults(
            symbol=self.symbol,
            strategy_name=self.strategy.name,
            timeframe=self.timeframe,
            start_date=start,
            end_date=end,
            initial_capital=self.initial_capital,
            trades=self._completed_trades,
            equity_curve=equity_series,
            price_data=df,
            volume_context=self._volume_context(loaded, df, start),
        )
        compute_metrics(results)
        logger.info(
            f"Done: {results.total_trades} trades | "
            f"P&L ${results.total_pnl:,.0f} | "
            f"Return {results.total_return_pct:.1f}% | "
            f"Win {results.win_rate:.0f}%"
        )
        return results

    def candles(self, start: datetime, end: datetime) -> tuple[pd.DataFrame, pd.DataFrame]:
        """(the chart's candles, everything loaded for them). Export Data uses this too: its own
        copy cut finished candles by their label and lost the RTH open (2026-12-15)."""
        from src.data.resample import bar_anchor, is_daily_or_longer, resample_ohlcv, with_minute_price
        # With session hours on an intraday timeframe above 1m, cut the MINUTES to the
        # session and then build the candles, as the Market Grid does. Cutting finished
        # candles by their open time threw away the 9:00 1h/2h/4h candle under RTH --
        # and the real 9:30-10:00 trading inside it (2026-11-20).
        minutes_first = (bool(self.session_start or self.session_end) and self.timeframe != "1m"
                         and getattr(self.data_provider, "serves_minutes", True)
                         and not is_daily_or_longer(self.timeframe))
        df = self.data_provider.load(self.symbol, start, end, "1m" if minutes_first else self.timeframe)
        if minutes_first:
            # Delta measured per minute rides through the resample and is added up per candle.
            from src.analysis.indicators import with_minute_delta
            df = with_minute_delta(df)
        minutes = df
        if minutes_first and not df.empty:
            df = resample_ohlcv(df, self.timeframe, bar_anchor(self.symbol), with_vwap_price=True)
        loaded = df

        # Filter to trading session window (applied per day across the full range).
        # An overnight session (session_end < session_start, e.g. 16:00-15:00 for a
        # near-24h futures session like copper) wraps past midnight -- the valid
        # window there is time >= start OR time <= end, not AND, since no single
        # bar's clock time can satisfy both bounds within the same day otherwise.
        # Not for daily or weekly bars. Session hours pick bars by their clock
        # time, which such a bar has no meaningful value for -- Schwab stamps a
        # daily candle at midnight, so a 09:30-16:00 window would drop every
        # one. Each of those bars already is a whole session or more.
        if (self.session_start or self.session_end) and not is_daily_or_longer(self.timeframe):
            # Captured before filtering so a "no bars remain" error can show what
            # the data provider actually returned -- a session-window mismatch
            # (bars exist, just outside the window, e.g. a Sunday-evening Globex
            # reopen against a 09:30-16:00 RTH window) looks identical to "no data
            # at all" once the filter has already dropped everything, unless the
            # pre-filter state is captured here first.
            bars_before = len(df)
            first_ts = df.index.min() if bars_before else None
            last_ts = df.index.max() if bars_before else None

            frame = minutes if minutes_first else df
            bar_times = frame.index.time
            if self.session_start and self.session_end:
                if self.session_start <= self.session_end:
                    # Strict at the end: see the note in api/routers/replay.py
                    # ::_apply_session -- an open exactly on session_end belongs
                    # to a bar that closes after the session does.
                    mask = (bar_times >= self.session_start) & (bar_times < self.session_end)
                else:
                    mask = (bar_times >= self.session_start) | (bar_times < self.session_end)
            elif self.session_start:
                mask = bar_times >= self.session_start
            else:
                mask = bar_times <= self.session_end
            df = frame[mask]
            if minutes_first and not df.empty:
                df = resample_ohlcv(df, self.timeframe, bar_anchor(self.symbol), with_vwap_price=True)
            logger.info(
                f"Session filter {self.session_start} – {self.session_end} EST: "
                f"{len(df)} bars remain"
            )
            if df.empty:
                window = f"{self.session_start}–{self.session_end} EST"
                # Requesting today before the open is the common case, and the
                # generic message reads as a fault when nothing is wrong: the
                # provider returned this morning's pre-market bars and the
                # filter correctly dropped every one, because the session has
                # not started. Say that plainly instead of reporting a filter
                # removing 100% of bars, which sounds like misconfiguration.
                now = datetime.now()
                requested_today = start.date() == now.date() == end.date()
                if (requested_today and self.session_start
                        and now.time() < self.session_start and bars_before > 0):
                    raise ValueError(
                        f"The market hasn't opened yet today — the session starts at "
                        f"{self.session_start.strftime('%H:%M')} EST and it is currently "
                        f"{now.strftime('%H:%M')}.\n"
                        f"{bars_before} pre-market bar(s) were returned "
                        f"({first_ts} → {last_ts}), all before the open.\n"
                        "Data will appear once the session begins. To see pre-market "
                        "activity now, widen the session hours or switch on 24-hour."
                    )
                if bars_before == 0:
                    explanation = (
                        "No bars were returned by the data provider for this date "
                        "range at all -- this happened before the session filter "
                        "was even applied."
                    )
                else:
                    explanation = (
                        f"The data provider returned {bars_before} bar(s) "
                        f"({first_ts} → {last_ts}), but the session filter removed "
                        f"all of them -- none of their timestamps fell inside {window}."
                    )
                raise ValueError(
                    "No bars remain after applying the session filter.\n"
                    f"Date range: {start.date()} → {end.date()}\n"
                    f"Session window applied: {window}\n"
                    f"Bars fetched before filtering: {bars_before}\n"
                    "Bars remaining after filtering: 0\n"
                    f"{explanation}\n"
                    "Try widening the session window, or choose a date/session "
                    "combination that contains data for this symbol."
                )

        if not minutes_first and self.timeframe != "1m" and getattr(self.data_provider, "real_minutes", False):
            df = self._attach_minute_delta(df, start, end)

        if df.empty:
            raise ValueError(
                f"No data returned for {self.symbol} between {start.date()} and {end.date()}."
            )
        if self.timeframe == "1m":
            df = with_minute_price(df)
        return df, loaded

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _volume_context(self, loaded: pd.DataFrame, kept: pd.DataFrame, start: datetime) -> pd.Series:
        """Volumes VolumeAvg needs that the chart does not draw.

        thinkorswim's average runs over every bar on its chart. Here the first
        bars of a run would have no average, and a 09:30 bar would average
        yesterday's 15:50 instead of this morning's 09:20, so the study is
        handed the bars before the run and the bars the session filter removed.
        """
        if "volume" not in loaded or len(loaded) < 2:
            return pd.Series(dtype=float)
        outside = loaded.loc[~loaded.index.isin(kept.index), "volume"]
        step = pd.Series(loaded.index).diff().median()
        # Three times the longest length: nights and weekends hold no bars.
        lookback = max(timedelta(days=5), step * VOLUME_AVG_MAX_LENGTH * 3)
        try:
            earlier = self.data_provider.load(self.symbol, start - lookback, start - timedelta(minutes=1), self.timeframe)
            # A candle running across the run's first midnight is cut in two by the two loads
            # (23:00-01:00 on 2h): its halves are added back together below (2026-12-15).
            earlier = earlier.loc[(earlier.index <= loaded.index.min()) & ~earlier.index.isin(kept.index),
                                  "volume"].tail(VOLUME_AVG_MAX_LENGTH)
        except Exception as exc:
            # History before the run is a nicety; the run itself has succeeded.
            logger.debug(f"No volume history before {start}: {exc}")
            earlier = pd.Series(dtype=float)
        parts = [s for s in (earlier, outside) if not s.empty]
        return pd.concat(parts).groupby(level=0).sum() if parts else pd.Series(dtype=float)

    def _on_bar(self, bar: Bar, full_df: pd.DataFrame):
        self._bars.append(bar)

        # Fill any orders placed on the previous bar
        self.broker.process_bar(
            bar.symbol, bar.open, bar.high, bar.low, bar.close, bar.timestamp
        )
        self._reconcile_fills()

        # Portfolio value = cash + unrealised P&L
        pos = self.broker.get_position(self.symbol)
        unrealised = self._unrealised_pnl(pos, bar.close)
        self._equity.append((bar.timestamp, self.broker.get_cash() + unrealised))

        # Ask strategy for a signal
        bars_so_far = full_df.loc[: bar.timestamp]
        signal = self.strategy.on_bar(bars_so_far, bar, pos)
        if signal:
            self._handle_signal(signal, pos)

    def _handle_signal(self, signal: Signal, current_pos: int):
        def market_order(side: OrderSide, qty: int) -> Order:
            return Order(
                symbol=self.symbol,
                side=side,
                quantity=qty,
                order_type=OrderType.MARKET,
                strategy_tag=signal.strategy_name,
            )

        if signal.signal_type == SignalType.BUY and current_pos <= 0:
            if current_pos < 0:
                self.broker.submit_order(market_order(OrderSide.BUY, abs(current_pos)))
            self.broker.submit_order(market_order(OrderSide.BUY, self.contracts_per_trade))

        elif signal.signal_type == SignalType.SELL and current_pos >= 0:
            if current_pos > 0:
                self.broker.submit_order(market_order(OrderSide.SELL, current_pos))
            self.broker.submit_order(market_order(OrderSide.SELL, self.contracts_per_trade))

        elif signal.signal_type == SignalType.CLOSE and current_pos != 0:
            side = OrderSide.SELL if current_pos > 0 else OrderSide.BUY
            self.broker.submit_order(market_order(side, abs(current_pos)))

    def _reconcile_fills(self):
        for fill in self.broker.get_fills():
            if fill.order_id in self._seen_fill_ids:
                continue
            self._seen_fill_ids.add(fill.order_id)

            if fill.side == OrderSide.BUY:
                if self._open_trade and self._open_trade.direction == "SHORT":
                    self._close_trade(fill.fill_price, fill.filled_at, fill.commission, fill.order_id)
                else:
                    self._open_trade = Trade(
                        symbol=fill.symbol,
                        direction="LONG",
                        quantity=fill.quantity,
                        entry_time=fill.filled_at,
                        entry_price=fill.fill_price,
                        exit_time=None,
                        exit_price=None,
                        pnl=0.0,
                        commission=fill.commission,
                        strategy=fill.strategy_tag,
                        entry_order_id=fill.order_id,
                    )

            elif fill.side == OrderSide.SELL:
                if self._open_trade and self._open_trade.direction == "LONG":
                    self._close_trade(fill.fill_price, fill.filled_at, fill.commission, fill.order_id)
                else:
                    self._open_trade = Trade(
                        symbol=fill.symbol,
                        direction="SHORT",
                        quantity=fill.quantity,
                        entry_time=fill.filled_at,
                        entry_price=fill.fill_price,
                        exit_time=None,
                        exit_price=None,
                        pnl=0.0,
                        commission=fill.commission,
                        strategy=fill.strategy_tag,
                        entry_order_id=fill.order_id,
                    )

    def _close_trade(self, price: float, timestamp: datetime, commission: float, order_id: str):
        t = self._open_trade
        t.exit_time = timestamp
        t.exit_price = price
        t.exit_order_id = order_id
        t.commission += commission
        if t.direction == "LONG":
            gross = (price - t.entry_price) * t.quantity * self.point_value
        else:
            gross = (t.entry_price - price) * t.quantity * self.point_value
        t.pnl = gross - t.commission
        self._completed_trades.append(t)
        self._open_trade = None

    def _force_close(self, price: float, timestamp: datetime):
        if self._open_trade is None:
            return
        # Closing costs its commission here too: the run's last trade was charged only for its entry
        # (2026-12-16), and the equity curve ends on the same figure.
        fee = self.commission_per_contract * self._open_trade.quantity
        self._close_trade(price, timestamp, commission=fee, order_id="forced_close")
        if self._equity:
            self._equity[-1] = (self._equity[-1][0], self._equity[-1][1] - fee)

    def _unrealised_pnl(self, position: int, current_price: float) -> float:
        if position == 0 or self._open_trade is None:
            return 0.0
        ep = self._open_trade.entry_price
        qty = abs(position)
        if position > 0:
            return (current_price - ep) * qty * self.point_value
        return (ep - current_price) * qty * self.point_value
