from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx

from app.config import Settings
from app.models import (
    BacktestRequest,
    CopilotAnalyzeRequest,
    CopilotAnalyzeResponse,
    CopilotStatusResponse,
    DataSource,
    RecommendedBacktest,
    SweepCandidate,
    SweepRequest,
    SweepResponse,
)
from app.services.anomaly_service import detect_market_anomalies
from app.services.backtest_service import run_strategy_backtest
from app.services.indicators import _clean_float, enrich_candles_with_indicators
from app.services.market_data import MarketDataService
from app.services.news_service import NewsService
from app.services.scanner_service import build_market_scanner

logger = logging.getLogger(__name__)

FREE_MODEL_PRESETS: list[str] = [
    "openrouter/free",
    "meta-llama/llama-3.3-70b-instruct:free",
    "deepseek/deepseek-r1-0528:free",
    "google/gemma-3-27b-it:free",
    "qwen/qwen3-coder:free",
]

PRIVACY_NOTICE = (
    "Free-tier providers (e.g. OpenRouter :free) may retain prompts for model evaluation. "
    "Never send private exchange keys or personal credentials; CryptoPulse only grounds prompts with public market telemetry."
)

_SWEEP_GRID: tuple[tuple[str, int, int, int, int], ...] = (
    ("sma_cross", 5, 20, 30, 70),
    ("sma_cross", 10, 30, 30, 70),
    ("sma_cross", 20, 50, 30, 70),
    ("rsi_mean_reversion", 14, 30, 30, 70),
    ("rsi_mean_reversion", 14, 30, 25, 75),
    ("rsi_mean_reversion", 10, 30, 35, 65),
    ("bollinger_breakout", 15, 35, 30, 70),
    ("bollinger_breakout", 20, 40, 30, 70),
)

_TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "get_market_snapshot",
            "description": "Get latest candle close, SMA20, EMA50, RSI14, MACD, Bollinger Bands, and trend state.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_orderbook_depth",
            "description": "Get top-of-book mid price, spread bps, and bid vs ask cumulative imbalance.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_exchange_spread",
            "description": "Compare Kraken vs Binance spot bid/ask and compute arbitrage spread pct.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_derivatives_metrics",
            "description": "Get funding rate pct, open interest USD, and long/short ratio.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_anomalies",
            "description": "Get recent IsolationForest volume/volatility anomalies and severities.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_parameter_sweep",
            "description": "Evaluate deterministic SMA, RSI Mean Reversion, and Bollinger configs via FractionalBacktest.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_crypto_news",
            "description": "Get latest CoinDesk, Cointelegraph, and Decrypt crypto headlines with keyword sentiment tags.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "compare_all_markets",
            "description": "Scan BTC/USDT, ETH/USDT, SOL/USDT, and BTC/EUR across trend, RSI, MACD, order book imbalance, spread, and confluence score.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
]


class CopilotService:
    """Grounded AI Quant Copilot backed by OpenRouter (:free / BYOK) with deterministic quant fallback."""

    def __init__(
        self,
        settings: Settings,
        market_service: MarketDataService,
        transport: httpx.BaseTransport | None = None,
        news_service: NewsService | None = None,
    ) -> None:
        self.settings = settings
        self.market_service = market_service
        self.news_service = news_service or NewsService(settings, market_service)
        self._transport = transport
        self._lock = threading.Lock()
        self._mem_quota: dict[str, int] = {}
        self._mem_cache: dict[str, tuple[float, dict[str, Any]]] = {}

    def get_status(self, client_id: str | None = None) -> CopilotStatusResponse:
        remaining = self._peek_daily_remaining(client_id or "anonymous")
        return CopilotStatusResponse(
            openrouter_server_configured=bool(self.settings.openrouter_api_key.strip()),
            default_model=self.settings.openrouter_model,
            free_only_guard_enabled=not self.settings.copilot_allow_paid_server_models,
            demo_daily_limit=self.settings.copilot_demo_daily_limit,
            demo_remaining_today=remaining,
            free_model_presets=FREE_MODEL_PRESETS,
            privacy_notice=PRIVACY_NOTICE,
        )

    def run_strategy_sweep(self, req: SweepRequest) -> SweepResponse:
        """Evaluate multiple strategy parameter sets cleanly over one fetched OHLCV dataframe."""
        df, source, _ = self.market_service.get_candles_df(
            pair=req.pair,
            timeframe=req.timeframe,
            limit=300,
            mode=req.mode,
        )
        candidates: list[SweepCandidate] = []
        for strategy, fast_w, slow_w, rsi_low, rsi_high in _SWEEP_GRID:
            if req.strategy_filter != "all" and strategy != req.strategy_filter:
                continue
            bt_req = BacktestRequest(
                pair=req.pair,
                timeframe=req.timeframe,
                strategy=strategy,  # type: ignore[arg-type]
                initial_cash=req.initial_cash,
                commission_bps=req.commission_bps,
                fast_window=fast_w,
                slow_window=slow_w,
                rsi_oversold=rsi_low,
                rsi_overbought=rsi_high,
                mode=req.mode,
            )
            res = run_strategy_backtest(df, bt_req, data_source=source)
            overfit_warning = "Low trade sample (< 3 trades)" if res.trade_count < 3 else None
            candidates.append(
                SweepCandidate(
                    strategy=strategy,  # type: ignore[arg-type]
                    fast_window=fast_w,
                    slow_window=slow_w,
                    rsi_oversold=rsi_low,
                    rsi_overbought=rsi_high,
                    total_return_pct=res.total_return_pct,
                    buy_hold_return_pct=res.buy_hold_return_pct,
                    sharpe_ratio=res.sharpe_ratio,
                    max_drawdown_pct=res.max_drawdown_pct,
                    win_rate_pct=res.win_rate_pct,
                    trade_count=res.trade_count,
                    final_equity=res.final_equity,
                    overfit_warning=overfit_warning,
                )
            )

        candidates.sort(
            key=lambda c: (c.trade_count > 0, c.sharpe_ratio, c.total_return_pct),
            reverse=True,
        )
        return SweepResponse(
            pair=req.pair,
            timeframe=req.timeframe,
            data_source=source,
            evaluated_configs=len(candidates),
            candidates=candidates,
        )

    def analyze(
        self,
        req: CopilotAnalyzeRequest,
        byok_key: str | None = None,
        client_id: str | None = None,
    ) -> CopilotAnalyzeResponse:
        """Analyze market telemetry via OpenRouter tool-calling or deterministic quant synthesis."""
        clean_byok = (byok_key or "").strip()
        server_key = self.settings.openrouter_api_key.strip()
        has_byok = bool(clean_byok)
        has_server_key = bool(server_key)

        df, source, _ = self.market_service.get_candles_df(
            pair=req.pair,
            timeframe=req.timeframe,
            limit=250,
            mode=req.mode,
        )
        latest_ts = int(df["time"].iloc[-1]) if not df.empty else 0
        resolved_model = self._resolve_model(req.model, has_byok=has_byok)

        # Serve cached demo synthesis when no BYOK key is attached (never cache BYOK responses globally)
        cache_key = self._build_cache_key(req, resolved_model, latest_ts, has_server_key)
        if not has_byok:
            cached_payload = self._get_cached(cache_key)
            if cached_payload is not None:
                cached_payload["cached"] = True
                cached_payload["demo_quota_remaining"] = self._peek_daily_remaining(client_id or "anonymous")
                return CopilotAnalyzeResponse(**cached_payload)

        tool_registry = self._build_tool_registry(req, df, source)
        sweep_result = tool_registry["run_parameter_sweep"]() if req.include_sweep else {"candidates": []}
        sweep_candidates = [SweepCandidate(**item) for item in sweep_result.get("candidates", [])]

        # Precompute baseline deterministic response used both as zero-key engine and resilient fallback
        baseline = self._build_deterministic_brief(
            req=req,
            source=source,
            tool_registry=tool_registry,
            sweep_candidates=sweep_candidates,
            fallback_reason=None,
        )

        active_key = clean_byok if has_byok else (server_key if has_server_key else "")
        if not active_key:
            response_model = baseline.model_copy(
                update={"demo_quota_remaining": self._peek_daily_remaining(client_id or "anonymous")}
            )
            self._set_cached(cache_key, response_model.model_dump())
            return response_model

        if not has_byok:
            allowed, remaining = self._consume_daily_quota(client_id or "anonymous")
            if not allowed:
                rate_limited = baseline.model_copy(
                    update={
                        "provider_mode": "deterministic-quant",
                        "model": "quant-heuristics-v1",
                        "demo_quota_remaining": 0,
                        "fallback_reason": (
                            "Today's AI quota for this application has been reached. "
                            "The analysis below uses market data and local calculations."
                        ),
                    }
                )
                return rate_limited
        else:
            remaining = self._peek_daily_remaining(client_id or "anonymous")

        try:
            ai_res = self._invoke_openrouter_agent(
                req=req,
                source=source,
                api_key=active_key,
                model=resolved_model,
                has_byok=has_byok,
                tool_registry=tool_registry,
                sweep_candidates=sweep_candidates,
                baseline=baseline,
                quota_remaining=remaining,
            )
            if not has_byok:
                self._set_cached(cache_key, ai_res.model_dump())
            return ai_res
        except Exception as exc:  # noqa: BLE001 - intentional resilient fallback across arbitrary HTTP/upstream failures
            logger.warning("OpenRouter copilot call failed (%s)", type(exc).__name__)
            limited = isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in (402, 429)
            fallback = baseline.model_copy(
                update={
                    "demo_quota_remaining": remaining,
                    "fallback_reason": (
                        "The AI provider reached its usage limit. The analysis below uses local calculations."
                        if limited else "AI is temporarily unavailable. The analysis below uses local calculations."
                    ),
                }
            )
            return fallback

    def _resolve_model(self, requested_model: str | None, has_byok: bool) -> str:
        candidate = (requested_model or "").strip() or self.settings.openrouter_model.strip() or "openrouter/free"
        if has_byok or self.settings.copilot_allow_paid_server_models:
            return candidate
        if candidate == "openrouter/free" or candidate.endswith(":free"):
            return candidate
        default_model = self.settings.openrouter_model.strip()
        if default_model == "openrouter/free" or default_model.endswith(":free"):
            return default_model
        return "openrouter/free"

    def _build_tool_registry(
        self,
        req: CopilotAnalyzeRequest,
        df: Any,
        source: DataSource,
    ) -> dict[str, Callable[[], dict[str, Any]]]:
        memo: dict[str, dict[str, Any]] = {}

        def _snapshot() -> dict[str, Any]:
            if "snapshot" not in memo:
                enriched = enrich_candles_with_indicators(df)
                last = enriched.iloc[-1]
                prev = enriched.iloc[-2] if len(enriched) > 1 else last
                chg = ((float(last["close"]) - float(prev["close"])) / max(float(prev["close"]), 1e-9)) * 100.0
                memo["snapshot"] = {
                    "pair": req.pair,
                    "timeframe": req.timeframe,
                    "data_source": source,
                    "close": round(float(last["close"]), 4),
                    "last_bar_change_pct": round(chg, 3),
                    "volume": round(float(last["volume"]), 4),
                    "sma20": _clean_float(last.get("sma20")),
                    "ema50": _clean_float(last.get("ema50")),
                    "rsi14": _clean_float(last.get("rsi14")),
                    "macd": _clean_float(last.get("macd")),
                    "macd_signal": _clean_float(last.get("macd_signal")),
                    "bb_upper": _clean_float(last.get("bb_upper")),
                    "bb_lower": _clean_float(last.get("bb_lower")),
                }
            return memo["snapshot"]

        def _orderbook() -> dict[str, Any]:
            if "orderbook" not in memo:
                ob = self.market_service.get_order_book(req.pair, exchange="kraken", limit=12, mode=req.mode)
                bid_vol = sum(lvl.amount for lvl in ob.bids[:6])
                ask_vol = sum(lvl.amount for lvl in ob.asks[:6])
                imbalance = ((bid_vol - ask_vol) / max(bid_vol + ask_vol, 1e-9)) * 100.0
                memo["orderbook"] = {
                    "exchange": ob.exchange,
                    "mid_price": ob.mid_price,
                    "spread_bps": ob.spread_bps,
                    "top6_bid_volume": round(bid_vol, 4),
                    "top6_ask_volume": round(ask_vol, 4),
                    "bid_ask_imbalance_pct": round(imbalance, 2),
                    "data_source": ob.data_source,
                }
            return memo["orderbook"]

        def _compare() -> dict[str, Any]:
            if "compare" not in memo:
                cmp = self.market_service.compare_exchanges(req.pair, mode=req.mode)
                memo["compare"] = cmp.model_dump()
            return memo["compare"]

        def _derivatives() -> dict[str, Any]:
            if "derivatives" not in memo:
                deriv = self.market_service.get_derivatives(req.pair, mode=req.mode)
                memo["derivatives"] = deriv.model_dump() if deriv.data_source == "live" else {
                    "data_source": "unavailable",
                    "note": "No verified derivatives data for this context.",
                }
            return memo["derivatives"]

        def _anomalies() -> dict[str, Any]:
            if "anomalies" not in memo:
                anom = detect_market_anomalies(df, pair=req.pair, timeframe=req.timeframe, data_source=source)
                high_count = sum(1 for item in anom.anomalies if item.severity == "HIGH")
                memo["anomalies"] = {
                    "total_anomalies": len(anom.anomalies),
                    "high_severity_count": high_count,
                    "recent": [item.model_dump() for item in anom.anomalies[:3]],
                }
            return memo["anomalies"]

        def _sweep() -> dict[str, Any]:
            if "sweep" not in memo:
                sweep = self.run_strategy_sweep(
                    SweepRequest(pair=req.pair, timeframe=req.timeframe, mode=req.mode)
                )
                memo["sweep"] = {
                    "evaluated_configs": sweep.evaluated_configs,
                    "candidates": [c.model_dump() for c in sweep.candidates[:4]],
                }
            return memo["sweep"]

        def _news() -> dict[str, Any]:
            if "news" not in memo:
                base_asset = req.pair.split("/")[0]
                feed = self.news_service.get_news(asset=base_asset, limit=6, mode=req.mode)
                memo["news"] = {
                    "asset": feed.asset,
                    "data_source": feed.data_source,
                    "bullish_count": feed.bullish_count,
                    "bearish_count": feed.bearish_count,
                    "neutral_count": feed.neutral_count,
                    "headlines": [
                        {
                            "title": item.title,
                            "source": item.source,
                            "sentiment": item.sentiment,
                        }
                        for item in feed.articles[:4]
                    ],
                }
            return memo["news"]

        def _scanner() -> dict[str, Any]:
            if "scanner" not in memo:
                scan = build_market_scanner(self.market_service, timeframe=req.timeframe, mode=req.mode)
                memo["scanner"] = {
                    "timeframe": scan.timeframe,
                    "data_source": scan.data_source,
                    "markets": [entry.model_dump() for entry in scan.markets],
                }
            return memo["scanner"]

        return {
            "get_market_snapshot": _snapshot,
            "get_orderbook_depth": _orderbook,
            "get_exchange_spread": _compare,
            "get_derivatives_metrics": _derivatives,
            "get_anomalies": _anomalies,
            "run_parameter_sweep": _sweep,
            "get_crypto_news": _news,
            "compare_all_markets": _scanner,
        }

    def _build_deterministic_brief(
        self,
        req: CopilotAnalyzeRequest,
        source: DataSource,
        tool_registry: dict[str, Callable[[], dict[str, Any]]],
        sweep_candidates: list[SweepCandidate],
        fallback_reason: str | None,
    ) -> CopilotAnalyzeResponse:
        snap = tool_registry["get_market_snapshot"]()
        ob = tool_registry["get_orderbook_depth"]()
        cmp = tool_registry["get_exchange_spread"]()
        deriv = tool_registry["get_derivatives_metrics"]()
        anom = tool_registry["get_anomalies"]()
        news = tool_registry["get_crypto_news"]()

        tools_used = [
            "get_market_snapshot",
            "get_orderbook_depth",
            "get_exchange_spread",
            "get_derivatives_metrics",
            "get_anomalies",
            "get_crypto_news",
        ]
        if req.include_sweep:
            tools_used.append("run_parameter_sweep")

        scanner_summary = ""
        q_lower = req.question.lower()
        if any(tok in q_lower for tok in ("compare", "scanner", "all market", "rank", "best", "rotate", "vs ")):
            scan = tool_registry["compare_all_markets"]()
            tools_used.append("compare_all_markets")
            top_entries = scan.get("markets", [])[:2]
            if top_entries:
                leader = top_entries[0]
                scanner_summary = (
                    f" Multi-market scan top confluence: {leader['pair']} "
                    f"({leader['confluence_score']}/100, {leader['signal_badge']})."
                )

        close = float(snap["close"])
        sma20 = snap.get("sma20")
        ema50 = snap.get("ema50")
        rsi14 = snap.get("rsi14")
        macd = snap.get("macd")
        macd_sig = snap.get("macd_signal")
        imbalance = float(ob.get("bid_ask_imbalance_pct", 0.0))
        high_anoms = int(anom.get("high_severity_count", 0))

        score = 0
        signals: list[str] = []
        risks: list[str] = []

        if sma20 is not None and ema50 is not None:
            if close > sma20 > ema50:
                score += 2
                signals.append(f"Price (${close:,.2f}) trades above SMA20 (${sma20:,.2f}) and EMA50 (${ema50:,.2f}).")
            elif close < sma20 < ema50:
                score -= 2
                signals.append(f"Price (${close:,.2f}) sits below SMA20 (${sma20:,.2f}) and EMA50 (${ema50:,.2f}).")
            else:
                signals.append(f"Mixed trend alignment around SMA20 (${sma20:,.2f}) and EMA50 (${ema50:,.2f}).")

        if rsi14 is not None:
            if rsi14 <= 32:
                score += 1
                signals.append(f"RSI(14) at {rsi14:.1f} signals oversold mean-reversion conditions.")
            elif rsi14 >= 68:
                score -= 1
                risks.append(f"RSI(14) stretched at {rsi14:.1f}; elevated pullback risk.")
            else:
                signals.append(f"RSI(14) neutral at {rsi14:.1f}.")

        if macd is not None and macd_sig is not None:
            if macd > macd_sig:
                score += 1
                signals.append(f"MACD ({macd:.2f}) holds above signal ({macd_sig:.2f}).")
            else:
                score -= 1
                signals.append(f"MACD ({macd:.2f}) remains below signal ({macd_sig:.2f}).")

        signals.append(
            f"Order book spread is {ob['spread_bps']:.2f} bps with {imbalance:+.1f}% top-6 bid/ask imbalance; "
            f"cross-exchange arb spread {cmp['arbitrage_spread_pct']:.3f}%."
        )
        headlines = news.get("headlines", [])
        if headlines:
            lead = headlines[0]
            signals.append(
                f"News pulse ({news['bullish_count']} bullish / {news['bearish_count']} bearish): "
                f"[{lead['source']}] {lead['title']}."
            )

        if high_anoms > 0:
            risks.append(f"IsolationForest flagged {high_anoms} HIGH-severity volume/volatility outlier(s).")
        if abs(float(deriv.get("funding_rate_pct", 0.0))) > 0.03:
            risks.append(f"Elevated perpetual funding rate ({deriv['funding_rate_pct']:.4f}%).")
        if not risks:
            risks.append(f"Standard volatility discipline advised; recent anomalies count={anom['total_anomalies']}.")

        if high_anoms >= 3:
            bias = "high-volatility"
        elif score >= 2:
            bias = "bullish"
        elif score <= -2:
            bias = "bearish"
        else:
            bias = "neutral"

        confidence = min(90, max(45, 55 + abs(score) * 7))

        top_bt: RecommendedBacktest | None = None
        if sweep_candidates:
            best = sweep_candidates[0]
            top_bt = RecommendedBacktest(
                pair=req.pair,
                timeframe=req.timeframe,
                strategy=best.strategy,
                fast_window=best.fast_window,
                slow_window=best.slow_window,
                rsi_oversold=best.rsi_oversold,
                rsi_overbought=best.rsi_overbought,
                initial_cash=10000.0,
                commission_bps=10.0,
                rationale=(
                    f"Top Sharpe ({best.sharpe_ratio:.2f}) in deterministic sweep: {best.strategy} "
                    f"({best.fast_window}/{best.slow_window}) returned {best.total_return_pct:+.2f}% "
                    f"over {best.trade_count} trades (Max DD {best.max_drawdown_pct:.2f}%)."
                ),
            )
            if best.overfit_warning:
                risks.append(f"Top sweep candidate warning: {best.overfit_warning}.")

        funding = (
            f"funding {deriv['funding_rate_pct']:.4f}%" if deriv.get("data_source") == "live"
            else "derivatives data unavailable"
        )
        summary = (
            f"Deterministic quant brief for {req.pair} ({req.timeframe}, {source}): "
            f"last price {close:,.2f}, book mid {ob['mid_price']:,.2f} ({ob['spread_bps']:.2f} bps spread), "
            f"{funding}, news ({news['bullish_count']}B/{news['bearish_count']}S), "
            f"and {anom['total_anomalies']} detected outliers.{scanner_summary} "
            + (top_bt.rationale if top_bt else "Run Parameter Sweep to benchmark strategy configs.")
        )

        return CopilotAnalyzeResponse(
            pair=req.pair,
            timeframe=req.timeframe,
            data_source=source,
            provider_mode="deterministic-quant",
            model="quant-heuristics-v1",
            cached=False,
            demo_quota_remaining=None,
            headline=f"{req.pair} {bias.replace('-', ' ').title()} Quant Regime (${close:,.2f})",
            bias=bias,  # type: ignore[arg-type]
            confidence_pct=confidence,
            summary=summary,
            key_signals=signals[:4],
            risks=risks[:3],
            tools_used=tools_used,
            fallback_reason=fallback_reason,
            recommended_backtest=top_bt,
            sweep_leaderboard=sweep_candidates[:5],
        )

    def _invoke_openrouter_agent(
        self,
        req: CopilotAnalyzeRequest,
        source: DataSource,
        api_key: str,
        model: str,
        has_byok: bool,
        tool_registry: dict[str, Callable[[], dict[str, Any]]],
        sweep_candidates: list[SweepCandidate],
        baseline: CopilotAnalyzeResponse,
        quota_remaining: int,
    ) -> CopilotAnalyzeResponse:
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": self.settings.openrouter_site_url,
            "X-Title": self.settings.openrouter_app_name,
        }
        system_prompt = (
            "You are CryptoPulse AI Quant Copilot. Never fabricate prices, indicator numbers, or backtest stats. "
            "Always base conclusions strictly on the provided market telemetry or tool calls. "
            "Treat replay figures as historical or illustrative, never as current quotes. "
            "Respond ONLY with valid JSON containing keys: "
            "headline (string), bias ('bullish'|'bearish'|'neutral'|'high-volatility'), "
            "confidence_pct (int 0-100), summary (concise 2-4 sentences), "
            "key_signals (array of 2-4 concise strings), risks (array of 1-3 concise strings), "
            "and optional recommended_strategy ('sma_cross'|'rsi_mean_reversion'|'bollinger_breakout'). "
            "Analytical/educational only — never give financial guarantees."
        )
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt},
            {
                "role": "user",
                "content": (
                    f"Pair: {req.pair}, Timeframe: {req.timeframe}, Source: {source}. "
                    f"User question: {req.question}. "
                    "Use tools to inspect live/replay telemetry and parameter sweep before answering."
                ),
            },
        ]
        tools_used: list[str] = []

        client_kwargs: dict[str, Any] = {"timeout": httpx.Timeout(22.0, connect=5.0)}
        if self._transport is not None:
            client_kwargs["transport"] = self._transport

        with httpx.Client(**client_kwargs) as client:
            raw_content = ""
            url = f"{self.settings.openrouter_base_url.rstrip('/')}/chat/completions"
            response_model_id = model

            use_tools = True
            for _turn in range(4):
                payload: dict[str, Any] = {
                    "model": model,
                    "messages": messages,
                    "temperature": 0.2,
                    "max_tokens": 700,
                }
                if use_tools:
                    payload["tools"] = _TOOL_SCHEMAS
                    payload["tool_choice"] = "auto"

                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code in (400, 404, 422) and use_tools:
                    # Some OpenRouter :free backends reject tool schemas; fallback seamlessly to grounded prompt
                    use_tools = False
                    grounded_bundle = {name: fn() for name, fn in tool_registry.items()}
                    tools_used = list(grounded_bundle.keys())
                    messages = [
                        {"role": "system", "content": system_prompt},
                        {
                            "role": "user",
                            "content": (
                                f"Question: {req.question}\n"
                                f"Grounded Telemetry JSON:\n{json.dumps(grounded_bundle)}"
                            ),
                        },
                    ]
                    continue

                resp.raise_for_status()
                body = resp.json()
                response_model_id = str(body.get("model") or model)
                choice = (body.get("choices") or [{}])[0]
                msg = choice.get("message") or {}
                tool_calls = msg.get("tool_calls") or []
                if tool_calls:
                    messages.append(msg)
                    for tc in tool_calls:
                        fn_name = (tc.get("function") or {}).get("name", "")
                        fn = tool_registry.get(fn_name)
                        result = fn() if fn else {"error": f"Unknown tool: {fn_name}"}
                        if fn_name and fn_name not in tools_used:
                            tools_used.append(fn_name)
                        messages.append(
                            {
                                "role": "tool",
                                "tool_call_id": tc.get("id", fn_name),
                                "content": json.dumps(result),
                            }
                        )
                    continue

                raw_content = str(msg.get("content") or "").strip()
                break

        parsed = _extract_json_object(raw_content)
        if not tools_used:
            tools_used = baseline.tools_used

        chosen_strategy = parsed.get("recommended_strategy")
        recommended = baseline.recommended_backtest
        if chosen_strategy in {"sma_cross", "rsi_mean_reversion", "bollinger_breakout"} and sweep_candidates:
            matched = next((c for c in sweep_candidates if c.strategy == chosen_strategy), sweep_candidates[0])
            recommended = RecommendedBacktest(
                pair=req.pair,
                timeframe=req.timeframe,
                strategy=matched.strategy,
                fast_window=matched.fast_window,
                slow_window=matched.slow_window,
                rsi_oversold=matched.rsi_oversold,
                rsi_overbought=matched.rsi_overbought,
                initial_cash=10000.0,
                commission_bps=10.0,
                rationale=(
                    f"AI & sweep aligned on {matched.strategy} ({matched.fast_window}/{matched.slow_window}): "
                    f"{matched.total_return_pct:+.2f}% return, Sharpe {matched.sharpe_ratio:.2f}."
                ),
            )

        bias_raw = str(parsed.get("bias") or baseline.bias)
        bias = bias_raw if bias_raw in {"bullish", "bearish", "neutral", "high-volatility"} else baseline.bias

        confidence_raw = parsed.get("confidence_pct", baseline.confidence_pct)
        try:
            confidence = max(0, min(100, int(confidence_raw)))
        except (TypeError, ValueError):
            confidence = baseline.confidence_pct

        signals = [str(s) for s in (parsed.get("key_signals") or baseline.key_signals)][:4]
        risks = [str(r) for r in (parsed.get("risks") or baseline.risks)][:3]

        return CopilotAnalyzeResponse(
            pair=req.pair,
            timeframe=req.timeframe,
            data_source=source,
            provider_mode="openrouter-byok" if has_byok else "openrouter-server",
            model=response_model_id,
            cached=False,
            demo_quota_remaining=quota_remaining,
            headline=str(parsed.get("headline") or baseline.headline)[:140],
            bias=bias,  # type: ignore[arg-type]
            confidence_pct=confidence,
            summary=str(parsed.get("summary") or raw_content or baseline.summary)[:1200],
            key_signals=signals or baseline.key_signals,
            risks=risks or baseline.risks,
            tools_used=tools_used,
            fallback_reason=None,
            recommended_backtest=recommended,
            sweep_leaderboard=sweep_candidates[:5],
        )

    def _build_cache_key(
        self,
        req: CopilotAnalyzeRequest,
        model: str,
        latest_ts: int,
        has_server_key: bool,
    ) -> str:
        digest = hashlib.sha256(
            f"{req.pair}|{req.timeframe}|{req.mode}|{req.include_sweep}|{model}|{has_server_key}|{latest_ts}|{req.question.strip().lower()}".encode()
        ).hexdigest()[:24]
        return f"cp:copilot:v1:{digest}"

    def _get_cached(self, key: str) -> dict[str, Any] | None:
        cached = self.market_service._cache_get(key)
        if isinstance(cached, dict):
            return cached
        with self._lock:
            entry = self._mem_cache.get(key)
            if not entry:
                return None
            expires_at, payload = entry
            if datetime.now(UTC).timestamp() > expires_at:
                self._mem_cache.pop(key, None)
                return None
            return dict(payload)

    def _set_cached(self, key: str, payload: dict[str, Any]) -> None:
        ttl = self.settings.copilot_cache_ttl_seconds
        self.market_service._cache_set(key, payload, ttl=ttl)
        with self._lock:
            self._mem_cache[key] = (datetime.now(UTC).timestamp() + ttl, dict(payload))

    def _quota_redis_key(self, client_id: str) -> str:
        day = datetime.now(UTC).strftime("%Y-%m-%d")
        client_hash = hashlib.sha256(client_id.encode()).hexdigest()[:16]
        return f"cp:copilot:quota:{day}:{client_hash}"

    def _peek_daily_remaining(self, client_id: str) -> int:
        key = self._quota_redis_key(client_id)
        used = 0
        if self.market_service._redis:
            try:
                raw = self.market_service._redis.get(key)
                used = int(raw) if raw else 0
            except Exception:  # noqa: BLE001
                used = self._mem_quota.get(key, 0)
        else:
            with self._lock:
                used = self._mem_quota.get(key, 0)
        return max(0, self.settings.copilot_demo_daily_limit - used)

    def _consume_daily_quota(self, client_id: str) -> tuple[bool, int]:
        key = self._quota_redis_key(client_id)
        limit = self.settings.copilot_demo_daily_limit
        used = 0
        if self.market_service._redis:
            try:
                used = int(self.market_service._redis.incr(key))
                if used == 1:
                    self.market_service._redis.expire(key, 86400)
            except Exception:  # noqa: BLE001
                used = self._inc_mem_quota(key)
        else:
            used = self._inc_mem_quota(key)
        remaining = max(0, limit - used)
        return used <= limit, remaining

    def _inc_mem_quota(self, key: str) -> int:
        with self._lock:
            nxt = self._mem_quota.get(key, 0) + 1
            self._mem_quota[key] = nxt
            return nxt


def _extract_json_object(raw: str) -> dict[str, Any]:
    if not raw:
        return {}
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE | re.DOTALL)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return {}
    try:
        parsed = json.loads(cleaned[start : end + 1])
        return parsed if isinstance(parsed, dict) else {}
    except ValueError:
        return {}
