from __future__ import annotations

import math

import pandas as pd
from backtesting import Strategy
from backtesting.lib import FractionalBacktest, crossover
from ta.momentum import RSIIndicator
from ta.volatility import BollingerBands

from app.models import (
    BacktestRequest,
    BacktestResponse,
    DataSource,
    EquityPoint,
    TradeRecord,
)


def _safe_num(val: object, default: float = 0.0) -> float:
    if val is None:
        return default
    f = float(val)
    if math.isnan(f) or math.isinf(f):
        return default
    return round(f, 4)


def _sma(values: pd.Series, window: int) -> pd.Series:
    return pd.Series(values).rolling(window).mean()


def _rsi(values: pd.Series, window: int = 14) -> pd.Series:
    return RSIIndicator(close=pd.Series(values), window=window).rsi()


def _bb_upper(values: pd.Series, window: int = 20) -> pd.Series:
    return BollingerBands(close=pd.Series(values), window=window, window_dev=2).bollinger_hband()


def _bb_lower(values: pd.Series, window: int = 20) -> pd.Series:
    return BollingerBands(close=pd.Series(values), window=window, window_dev=2).bollinger_lband()


def run_strategy_backtest(
    df: pd.DataFrame,
    req: BacktestRequest,
    data_source: DataSource,
) -> BacktestResponse:
    """Execute a vectorized strategy backtest using backtesting.py FractionalBacktest."""
    if len(df) < 35:
        raise ValueError("Need at least 35 candles to execute strategy backtest")

    bt_df = df.copy()
    bt_df.index = pd.to_datetime(bt_df["time"], unit="s", utc=True)
    bt_df = bt_df.rename(
        columns={
            "open": "Open",
            "high": "High",
            "low": "Low",
            "close": "Close",
            "volume": "Volume",
        }
    )[["Open", "High", "Low", "Close", "Volume"]]

    if req.fast_window >= req.slow_window:
        raise ValueError("fast_window must be strictly smaller than slow_window")

    fast_w = min(req.fast_window, max(2, len(bt_df) // 4))
    slow_w = min(max(req.slow_window, fast_w + 2), max(5, len(bt_df) // 2))
    rsi_low = req.rsi_oversold
    rsi_high = req.rsi_overbought

    if req.strategy == "sma_cross":

        class SmaCrossStrategy(Strategy):
            def init(self) -> None:
                self.fast = self.I(_sma, self.data.Close, fast_w)
                self.slow = self.I(_sma, self.data.Close, slow_w)

            def next(self) -> None:
                if crossover(self.fast, self.slow) and not self.position:
                    self.buy()
                elif crossover(self.slow, self.fast) and self.position:
                    self.position.close()

        strategy_cls = SmaCrossStrategy

    elif req.strategy == "rsi_mean_reversion":

        class RsiMeanReversionStrategy(Strategy):
            def init(self) -> None:
                self.rsi = self.I(_rsi, self.data.Close, 14)

            def next(self) -> None:
                val = self.rsi[-1]
                if math.isnan(val):
                    return
                if val <= rsi_low and not self.position:
                    self.buy()
                elif val >= rsi_high and self.position:
                    self.position.close()

        strategy_cls = RsiMeanReversionStrategy

    else:

        class BollingerBreakoutStrategy(Strategy):
            def init(self) -> None:
                self.upper = self.I(_bb_upper, self.data.Close, max(10, fast_w))
                self.lower = self.I(_bb_lower, self.data.Close, max(10, fast_w))

            def next(self) -> None:
                price = self.data.Close[-1]
                hi = self.upper[-1]
                lo = self.lower[-1]
                if math.isnan(hi) or math.isnan(lo):
                    return
                if price > hi and not self.position:
                    self.buy()
                elif price < lo and self.position:
                    self.position.close()

        strategy_cls = BollingerBreakoutStrategy

    commission = req.commission_bps / 10_000.0
    bt = FractionalBacktest(
        bt_df,
        strategy_cls,
        cash=req.initial_cash,
        commission=commission,
        finalize_trades=True,
        fractional_unit=1 / 100e6,
    )
    stats = bt.run()

    equity_df: pd.DataFrame = stats["_equity_curve"]
    equity_curve = [
        EquityPoint(
            time=int(ts.timestamp()),
            equity=round(float(row["Equity"]), 2),
            drawdown_pct=round(float(row["DrawdownPct"]) * 100.0, 3),
        )
        for ts, row in equity_df.iterrows()
    ]

    trades_df: pd.DataFrame = stats["_trades"]
    trades: list[TradeRecord] = []
    for _, tr in trades_df.iterrows():
        trades.append(
            TradeRecord(
                entry_time=int(pd.Timestamp(tr["EntryTime"]).timestamp()),
                exit_time=int(pd.Timestamp(tr["ExitTime"]).timestamp()),
                size=round(float(tr["Size"]), 6),
                entry_price=round(float(tr["EntryPrice"]), 2),
                exit_price=round(float(tr["ExitPrice"]), 2),
                pnl=round(float(tr["PnL"]), 2),
                return_pct=round(float(tr["ReturnPct"]) * 100.0, 2),
            )
        )

    return BacktestResponse(
        pair=req.pair,
        timeframe=req.timeframe,
        strategy=req.strategy,
        data_source=data_source,
        candle_count=len(bt_df),
        initial_cash=round(req.initial_cash, 2),
        final_equity=_safe_num(stats.get("Equity Final [$]"), req.initial_cash),
        total_return_pct=_safe_num(stats.get("Return [%]"), 0.0),
        buy_hold_return_pct=_safe_num(stats.get("Buy & Hold Return [%]"), 0.0),
        sharpe_ratio=_safe_num(stats.get("Sharpe Ratio"), 0.0),
        sortino_ratio=_safe_num(stats.get("Sortino Ratio"), 0.0),
        max_drawdown_pct=_safe_num(stats.get("Max. Drawdown [%]"), 0.0),
        win_rate_pct=_safe_num(stats.get("Win Rate [%]"), 0.0),
        trade_count=int(stats.get("# Trades", 0)),
        equity_curve=equity_curve,
        trades=trades,
    )
