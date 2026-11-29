from __future__ import annotations

import math

import pandas as pd
from ta.momentum import RSIIndicator
from ta.trend import MACD, EMAIndicator, SMAIndicator
from ta.volatility import BollingerBands


def _clean_float(val: object) -> float | None:
    """Convert pandas/numpy float safely to JSON-compliant float or None."""
    if val is None:
        return None
    f = float(val)
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, 4)


def enrich_candles_with_indicators(df: pd.DataFrame) -> pd.DataFrame:
    """Compute SMA20, EMA50, RSI14, MACD, and Bollinger Bands over an OHLCV dataframe."""
    enriched = df.copy()
    close = enriched["close"].astype(float)

    enriched["sma20"] = SMAIndicator(close=close, window=min(20, max(2, len(close)))).sma_indicator()
    enriched["ema50"] = EMAIndicator(close=close, window=min(50, max(2, len(close)))).ema_indicator()
    enriched["rsi14"] = RSIIndicator(close=close, window=min(14, max(2, len(close)))).rsi()

    macd_ind = MACD(close=close)
    enriched["macd"] = macd_ind.macd()
    enriched["macd_signal"] = macd_ind.macd_signal()

    bb = BollingerBands(close=close, window=min(20, max(2, len(close))), window_dev=2)
    enriched["bb_upper"] = bb.bollinger_hband()
    enriched["bb_lower"] = bb.bollinger_lband()
    return enriched


def dataframe_to_candle_dicts(df: pd.DataFrame) -> list[dict]:
    """Serialize an enriched OHLCV dataframe into a list of CandlePoint-compatible dicts."""
    enriched = enrich_candles_with_indicators(df)
    records: list[dict] = []
    for row in enriched.itertuples(index=False):
        records.append(
            {
                "time": int(row.time),
                "open": round(float(row.open), 4),
                "high": round(float(row.high), 4),
                "low": round(float(row.low), 4),
                "close": round(float(row.close), 4),
                "volume": round(float(row.volume), 4),
                "sma20": _clean_float(getattr(row, "sma20", None)),
                "ema50": _clean_float(getattr(row, "ema50", None)),
                "rsi14": _clean_float(getattr(row, "rsi14", None)),
                "macd": _clean_float(getattr(row, "macd", None)),
                "macd_signal": _clean_float(getattr(row, "macd_signal", None)),
                "bb_upper": _clean_float(getattr(row, "bb_upper", None)),
                "bb_lower": _clean_float(getattr(row, "bb_lower", None)),
            }
        )
    return records
