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
