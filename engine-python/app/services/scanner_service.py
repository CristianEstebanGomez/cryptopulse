from __future__ import annotations

import time
from typing import Literal

from app.models import DataSource, MarketScannerEntry, MarketScannerResponse
from app.services.anomaly_service import detect_market_anomalies
from app.services.indicators import _clean_float, enrich_candles_with_indicators
from app.services.market_data import MarketDataService

_TRACKED_PAIRS: tuple[str, ...] = ("BTC/USDT", "ETH/USDT", "SOL/USDT", "BTC/EUR")

_DISCLAIMER = (
    "Quantitative confluence matrix is derived strictly from price trend, momentum, order book balance, "
    "exchange spread, and statistical anomalies. Informational analytics only — not financial advice."
)


def build_market_scanner(
    market_service: MarketDataService,
    timeframe: str = "1h",
    mode: str = "hybrid",
) -> MarketScannerResponse:
    """Evaluate all tracked pairs in one deterministic cross-market confluence scan."""
    summaries = {s.pair: s for s in market_service.get_markets_summary(mode=mode)}
    entries: list[MarketScannerEntry] = []
    overall_source: DataSource = "replay"

    for pair in _TRACKED_PAIRS:
        df, src, _ = market_service.get_candles_df(pair=pair, timeframe=timeframe, limit=200, mode=mode)
        if src == "live":
            overall_source = "live"

        enriched = enrich_candles_with_indicators(df)
        last = enriched.iloc[-1]
        close = float(last["close"])
        sma20 = _clean_float(last.get("sma20"))
        ema50 = _clean_float(last.get("ema50"))
        rsi14 = _clean_float(last.get("rsi14"))
        macd = _clean_float(last.get("macd"))
        macd_sig = _clean_float(last.get("macd_signal"))
        macd_hist = round(macd - macd_sig, 4) if (macd is not None and macd_sig is not None) else None

        ob = market_service.get_order_book(pair=pair, exchange="kraken", limit=12, mode=mode)
        bid_vol = sum(lvl.amount for lvl in ob.bids[:6])
        ask_vol = sum(lvl.amount for lvl in ob.asks[:6])
        imbalance = round(((bid_vol - ask_vol) / max(bid_vol + ask_vol, 1e-9)) * 100.0, 1)

        cmp = market_service.compare_exchanges(pair=pair, mode=mode)
        anom = detect_market_anomalies(df, pair=pair, timeframe=timeframe, data_source=src)
        high_anoms = sum(1 for item in anom.anomalies if item.severity == "HIGH")

        summary_row = summaries.get(pair)
        last_price = summary_row.last_price if summary_row else round(close, 2)
        chg_24h = summary_row.change_24h_pct if summary_row else 0.0

        trend: Literal["BULLISH", "BEARISH", "CONSOLIDATION"] = "CONSOLIDATION"
        score = 50
        reasons: list[str] = []

        if sma20 is not None and ema50 is not None:
            if close > sma20 > ema50:
                trend = "BULLISH"
                score += 16
                reasons.append("Above SMA20/EMA50")
            elif close < sma20 < ema50:
                trend = "BEARISH"
                score -= 16
                reasons.append("Below SMA20/EMA50")
            else:
                reasons.append("Mixed MA structure")

        if macd_hist is not None:
            if macd_hist > 0:
                score += 10
                reasons.append("Positive MACD")
            else:
                score -= 10
                reasons.append("Negative MACD")

        if rsi14 is not None:
            if rsi14 < 34:
                score += 10
                reasons.append(f"Oversold RSI {rsi14:.1f}")
            elif rsi14 > 70:
                score -= 12
                reasons.append(f"Overbought RSI {rsi14:.1f}")
            elif 45 <= rsi14 <= 64 and trend == "BULLISH":
                score += 8
                reasons.append(f"Healthy momentum RSI {rsi14:.1f}")

        if imbalance >= 15.0:
            score += 8
            reasons.append(f"Bid book depth +{imbalance:.0f}%")
        elif imbalance <= -15.0:
            score -= 8
            reasons.append(f"Ask pressure {imbalance:.0f}%")

        if high_anoms >= 2:
            score -= 8
            reasons.append(f"{high_anoms} HIGH anomalies")

        score = max(5, min(95, score))
        signal = _classify_badge(score, rsi14)

        entries.append(
            MarketScannerEntry(
                pair=pair,
                last_price=round(last_price, 2),
                change_24h_pct=round(chg_24h, 2),
                trend_regime=trend,
                rsi14=rsi14,
                macd_hist=macd_hist,
                book_imbalance_pct=imbalance,
                arb_spread_pct=cmp.arbitrage_spread_pct,
                anomaly_count=len(anom.anomalies),
                high_anomaly_count=high_anoms,
                confluence_score=score,
                signal_badge=signal,
                rationale=" · ".join(reasons[:3]) or "Neutral market telemetry",
                data_source=src,
            )
        )

    entries.sort(key=lambda e: e.confluence_score, reverse=True)
    return MarketScannerResponse(
        timeframe=timeframe,
        generated_at=int(time.time()),
        data_source=overall_source,
        disclaimer=_DISCLAIMER,
        markets=entries,
    )


def _classify_badge(
    score: int,
    rsi14: float | None,
) -> Literal[
    "STRONG_BUY_WATCH",
    "ACCUMULATE_BIAS",
    "NEUTRAL_RANGE",
    "CAUTION_OVERBOUGHT",
    "BEARISH_PRESSURE",
]:
    if rsi14 is not None and rsi14 >= 72:
        return "CAUTION_OVERBOUGHT"
    if score >= 74:
        return "STRONG_BUY_WATCH"
    if score >= 60:
        return "ACCUMULATE_BIAS"
    if score <= 36:
        return "BEARISH_PRESSURE"
    return "NEUTRAL_RANGE"
