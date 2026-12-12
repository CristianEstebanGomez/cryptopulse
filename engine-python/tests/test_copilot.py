from __future__ import annotations

import json
import uuid

import httpx
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.models import CopilotAnalyzeRequest
from app.services.copilot_service import CopilotService
from app.services.market_data import MarketDataService
from app.services.news_service import NewsService

client = TestClient(app)


def test_agent_status_and_strategy_sweep_endpoints() -> None:
    status_resp = client.get("/engine/agent/status", headers={"X-Client-Id": "test-visitor"})
    assert status_resp.status_code == 200
    status_body = status_resp.json()
    assert status_body["default_model"] == "openrouter/free"
    assert status_body["free_only_guard_enabled"] is True
    assert "openrouter/free" in status_body["free_model_presets"]

    sweep_resp = client.post(
        "/engine/backtest/sweep",
        json={
            "pair": "BTC/USDT",
            "timeframe": "1h",
            "mode": "replay",
            "initial_cash": 10000.0,
            "commission_bps": 10.0,
            "strategy_filter": "all",
        },
    )
    assert sweep_resp.status_code == 200
    sweep = sweep_resp.json()
    assert sweep["data_source"] == "replay"
    assert sweep["evaluated_configs"] == 8
    assert len(sweep["candidates"]) == 8
    assert sweep["candidates"][0]["final_equity"] > 0


def test_copilot_deterministic_synthesis_and_cache_without_api_key() -> None:
    nonce = uuid.uuid4().hex[:8]
    payload = {
        "pair": "BTC/USDT",
        "timeframe": "1h",
        "mode": "replay",
        "question": f"Analyze market momentum and anomalies for unit test cache check {nonce}.",
        "include_sweep": True,
    }
    first = client.post("/engine/agent/analyze", json=payload, headers={"X-Client-Id": f"unit-cache-{nonce}"})
    assert first.status_code == 200
    first_body = first.json()
    assert first_body["provider_mode"] == "deterministic-quant"
    assert first_body["cached"] is False
    assert first_body["recommended_backtest"] is not None
    assert len(first_body["key_signals"]) >= 2
    assert len(first_body["sweep_leaderboard"]) > 0

    second = client.post("/engine/agent/analyze", json=payload, headers={"X-Client-Id": f"unit-cache-{nonce}"})
    assert second.status_code == 200
    assert second.json()["cached"] is True


def test_copilot_openrouter_tool_calling_byok_and_free_model_guard() -> None:
    turn_counter = {"calls": 0, "seen_models": []}

    def handler(request: httpx.Request) -> httpx.Response:
        turn_counter["calls"] += 1
        body = json.loads(request.content.decode())
        turn_counter["seen_models"].append(body["model"])

        if turn_counter["calls"] == 1:
            return httpx.Response(
                200,
                json={
                    "model": body["model"],
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "tool_calls": [
                                    {
                                        "id": "call_snap_1",
                                        "type": "function",
                                        "function": {"name": "get_market_snapshot", "arguments": "{}"},
                                    },
                                    {
                                        "id": "call_sweep_2",
                                        "type": "function",
                                        "function": {"name": "run_parameter_sweep", "arguments": "{}"},
                                    },
                                ],
                            }
                        }
                    ],
                },
            )

        return httpx.Response(
            200,
            json={
                "model": "meta-llama/llama-3.3-70b-instruct:free",
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": json.dumps(
                                {
                                    "headline": "BTC/USDT Replay Regime Verified via Tools",
                                    "bias": "neutral",
                                    "confidence_pct": 74,
                                    "summary": "Indicators and sweep executed cleanly via Python tools.",
                                    "key_signals": ["SMA20/EMA50 checked", "Sweep ranked 8 configs"],
                                    "risks": ["Observe IsolationForest anomalies"],
                                    "recommended_strategy": "rsi_mean_reversion",
                                }
                            ),
                        }
                    }
                ],
            },
        )

    transport = httpx.MockTransport(handler)
    base_settings = get_settings()
    settings = Settings(
        data_dir=base_settings.data_dir,
        openrouter_api_key="server-free-key",
        copilot_allow_paid_server_models=False,
        copilot_demo_daily_limit=1,
    )
    market_svc = MarketDataService(settings)
    svc = CopilotService(settings, market_svc, transport=transport)

    nonce = uuid.uuid4().hex[:8]
    client_key = f"guard-user-{nonce}"

    # Server key must coerce non-:free model request back to openrouter/free
    server_res = svc.analyze(
        CopilotAnalyzeRequest(
            pair="BTC/USDT",
            timeframe="1h",
            mode="replay",
            question=f"Test server key free guard {nonce}",
            model="openai/gpt-4o",
        ),
        client_id=client_key,
    )
    assert server_res.provider_mode == "openrouter-server"
    assert "openrouter/free" in turn_counter["seen_models"]
    assert "get_market_snapshot" in server_res.tools_used
    assert server_res.recommended_backtest is not None
    assert server_res.recommended_backtest.strategy == "rsi_mean_reversion"

    # Second un-cached question from same demo user hits daily limit=1 cleanly without charging upstream
    quota_res = svc.analyze(
        CopilotAnalyzeRequest(
            pair="BTC/USDT",
            timeframe="1h",
            mode="replay",
            question=f"Another question exceeding server daily limit {nonce}",
        ),
        client_id=client_key,
    )
    assert quota_res.provider_mode == "deterministic-quant"
    assert quota_res.fallback_reason is not None
    assert "quota" in quota_res.fallback_reason.lower()

    # BYOK bypasses server daily quota and allows custom model explicitly requested by user
    turn_counter["calls"] = 0
    byok_res = svc.analyze(
        CopilotAnalyzeRequest(
            pair="BTC/USDT",
            timeframe="1h",
            mode="replay",
            question=f"BYOK user custom model request {nonce}",
            model="anthropic/claude-3.5-sonnet",
        ),
        byok_key="sk-or-byok-secret-test",
        client_id=client_key,
    )
    assert byok_res.provider_mode == "openrouter-byok"
    assert "anthropic/claude-3.5-sonnet" in turn_counter["seen_models"]


def test_copilot_resilient_fallback_when_openrouter_rate_limits() -> None:
    def failing_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, json={"error": {"message": "Upstream free pool busy"}})

    nonce = uuid.uuid4().hex[:8]
    base_settings = get_settings()
    settings = Settings(data_dir=base_settings.data_dir, openrouter_api_key="server-free-key")
    svc = CopilotService(settings, MarketDataService(settings), transport=httpx.MockTransport(failing_handler))

    res = svc.analyze(
        CopilotAnalyzeRequest(pair="BTC/USDT", timeframe="1h", mode="replay", question=f"Test 429 fallback {nonce}"),
        client_id=f"rate-limit-{nonce}",
    )
    assert res.provider_mode == "deterministic-quant"
    assert res.fallback_reason is not None
    assert res.recommended_backtest is not None


def test_security_input_validation_rejects_traversal_and_invalid_exchange() -> None:
    traversal = client.get("/engine/replay/step", params={"session_id": "../../etc/passwd", "index": 0})
    assert traversal.status_code == 422

    bad_pair = client.get("/engine/candles", params={"pair": "../secret", "timeframe": "1h", "mode": "replay"})
    assert bad_pair.status_code == 422

    bad_exchange = client.get("/engine/orderbook", params={"pair": "BTC/USDT", "exchange": "evil", "mode": "replay"})
    assert bad_exchange.status_code == 422

    bad_asset = client.get("/engine/news", params={"asset": "../bad", "mode": "replay"})
    assert bad_asset.status_code == 422


def test_news_trades_orderbook_walls_and_scanner_endpoints() -> None:
    rss_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item>
        <title>Bitcoin ETF inflow surge drives institutional accumulation</title>
        <link>https://example.com/btc-etf</link>
        <pubDate>Sun, 29 Nov 2026 18:00:00 GMT</pubDate>
        <description>Bitcoin spot demand hits weekly high.</description>
      </item>
      <item>
        <title>Solana network upgrade boosts validator throughput</title>
        <link>https://example.com/sol-upgrade</link>
        <pubDate>Sun, 29 Nov 2026 17:00:00 GMT</pubDate>
        <description>DeFi volumes rise.</description>
      </item>
    </channel></rss>"""

    def rss_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=rss_xml)

    base_settings = get_settings()
    settings = Settings(data_dir=base_settings.data_dir)
    market_svc = MarketDataService(settings)
    market_svc._redis = None
    news_svc = NewsService(settings, market_svc, transport=httpx.MockTransport(rss_handler))

    live_feed = news_svc.get_news(asset="BTC", limit=5, mode="live")
    assert live_feed.data_source == "live"
    assert live_feed.bullish_count >= 1
    assert any("BTC" in item.assets for item in live_feed.articles)

    replay_news = client.get("/engine/news", params={"asset": "ALL", "limit": 8, "mode": "replay"})
    assert replay_news.status_code == 200
    news_payload = replay_news.json()
    assert news_payload["data_source"] == "replay"
    assert len(news_payload["articles"]) >= 5

    trades_resp = client.get("/engine/trades", params={"pair": "BTC/USDT", "exchange": "kraken", "limit": 15, "mode": "replay"})
    assert trades_resp.status_code == 200
    trades_data = trades_resp.json()
    assert len(trades_data["trades"]) == 15
    assert 0.0 <= trades_data["buy_volume_pct"] <= 100.0

    ob_resp = client.get("/engine/orderbook", params={"pair": "BTC/USDT", "exchange": "binance", "limit": 12, "mode": "replay"})
    assert ob_resp.status_code == 200
    assert any("is_wall" in lvl for lvl in ob_resp.json()["bids"])

    scanner_resp = client.get("/engine/scanner", params={"timeframe": "1h", "mode": "replay"})
    assert scanner_resp.status_code == 200
    scanner = scanner_resp.json()
    assert len(scanner["markets"]) == 4
    assert all(0 <= row["confluence_score"] <= 100 for row in scanner["markets"])


def test_copilot_uses_news_and_scanner_tools_in_deterministic_brief() -> None:
    nonce = uuid.uuid4().hex[:8]
    base_settings = get_settings()
    settings = Settings(data_dir=base_settings.data_dir, openrouter_api_key="")
    market_svc = MarketDataService(settings)
    svc = CopilotService(settings, market_svc)
    res = svc.analyze(
        CopilotAnalyzeRequest(
            pair="ETH/USDT",
            timeframe="1h",
            mode="replay",
            question=f"Compare all markets and check news catalysts {nonce}",
            include_sweep=False,
        ),
        client_id=f"scanner-{nonce}",
    )
    assert "get_crypto_news" in res.tools_used
    assert "compare_all_markets" in res.tools_used
    assert "Multi-market scan" in res.summary

def test_markets_batch_quotes_and_keep_recorded_timestamps(monkeypatch) -> None:
    service = MarketDataService(get_settings())
    service._redis = None
    batched_pairs = []

    def fetch_quotes(pairs):
        batched_pairs.append(pairs)
        return {pair: {"last": 100, "timestamp": 1_790_000_000_000} for pair in pairs}

    monkeypatch.setattr(service._kraken, "fetch_tickers", fetch_quotes)
    live = service.get_markets_summary()
    assert len(batched_pairs) == 1
    assert len(batched_pairs[0]) == len(live) == 4
    assert all(quote.data_source == "live" and quote.exchange == "kraken" for quote in live)

    monkeypatch.setattr(service, "_load_snapshots_json", lambda: {
        "tickers": {
            "kraken:BTC/USDT": {"last": 60_000, "timestamp": None},
            "binance:BTC/USDT": {"last": 59_999, "timestamp": 1_780_000_000_000},
        },
    })
    replay = service.get_markets_summary("replay")
    assert len(batched_pairs) == 1
    assert replay[0].timestamp == 1_780_000_000
    assert replay[0].exchange == "binance-snapshot"
