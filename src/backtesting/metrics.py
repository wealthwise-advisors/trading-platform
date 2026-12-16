import numpy as np
import pandas as pd
from .results import BacktestResults


def periods_per_year(index: pd.Index) -> float:
    """How many of these candles a trading year holds: 252 for daily, about 69,500 for 5m Globex."""
    if not isinstance(index, pd.DatetimeIndex) or len(index) < 2:
        return 252.0
    gap_days = pd.Series(index).diff().median() / pd.Timedelta(days=1)
    if gap_days >= 2:                                           # weekly, monthly
        return 365.25 / gap_days
    sessions = (index + pd.Timedelta(hours=6)).normalize().nunique()      # 6 PM ET opens the next day's session
    return 252.0 * len(index) / sessions


def compute_metrics(results: BacktestResults) -> BacktestResults:
    """Populate all metric fields on a BacktestResults object in-place."""
    trades = results.trades
    results.total_trades = len(trades)

    if not trades:
        results.final_capital = results.initial_capital          # it read $0 (2026-12-16)
        # No trades is not a profit factor of zero -- zero is the score of a
        # strategy that lost everything it risked. Undefined, same as the
        # all-flat case below, and serialised as null.
        results.profit_factor = float("nan")
        return results

    pnls = [t.pnl for t in trades]
    wins = [p for p in pnls if p > 0]
    losses = [p for p in pnls if p <= 0]

    results.total_pnl = sum(pnls)
    results.final_capital = results.initial_capital + results.total_pnl
    results.total_return_pct = (results.total_pnl / results.initial_capital) * 100
    results.winning_trades = len(wins)
    results.losing_trades = len(losses)
    results.win_rate = (len(wins) / len(trades)) * 100 if trades else 0.0
    results.avg_win = np.mean(wins) if wins else 0.0
    results.avg_loss = np.mean(losses) if losses else 0.0
    # PROFIT FACTOR HAS THREE OUTCOMES, NOT ONE NUMBER.
    #
    # gross win / gross loss is only a ratio when something was lost. The old
    # expression collapsed the other two cases into float("inf"), so a run in
    # which every trade closed exactly flat -- nothing won, nothing lost --
    # reported the same "infinitely profitable" as a run of pure winners.
    #
    # inf  = won something, lost nothing. Genuinely unbounded.
    # nan  = nothing to divide. Undefined, and NOT a good score.
    # Serialisation maps both to JSON null; the trade counts beside it say
    # which of the two it was.
    gross_win = sum(wins)
    gross_loss = abs(sum(losses))
    if gross_loss > 0:
        results.profit_factor = gross_win / gross_loss
    elif gross_win > 0:
        results.profit_factor = float("inf")
    else:
        results.profit_factor = float("nan")

    durations = [t.duration_minutes for t in trades if t.duration_minutes is not None]
    results.avg_trade_duration_min = np.mean(durations) if durations else 0.0

    # Sharpe & Sortino from equity curve returns
    if len(results.equity_curve) > 2:
        eq = results.equity_curve
        returns = eq.pct_change().dropna()
        # One return per candle, so a year is that many candles: a 5m run was scaled by 252 as if
        # each candle were a day, and its Sharpe came out ~16 times too small (2026-12-16).
        year = np.sqrt(periods_per_year(eq.index))

        if returns.std() > 0:
            results.sharpe_ratio = (returns.mean() / returns.std()) * year
        downside = returns[returns < 0]
        if len(downside) > 0 and downside.std() > 0:
            results.sortino_ratio = (returns.mean() / downside.std()) * year

        rolling_max = eq.cummax()
        drawdown = (eq - rolling_max) / rolling_max * 100
        results.max_drawdown_pct = abs(drawdown.min())

    return results
