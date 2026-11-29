from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app
from app.models import BacktestRequest
from app.services.anomaly_service import detect_market_anomalies
from app.services.backtest_service import run_strategy_backtest
from app.services.market_data import MarketDataService

client = TestClient(app)


def test_health_and_metrics() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "UP"

    metrics_resp = client.get("/metrics")
    assert metrics_resp.status_code == 200
    assert "http_requests_total" in metrics_resp.text


def test_replay_candles_all_pairs_and_technical_indicators() -> None:
    for pair in ("BTC/USDT", "ETH/USDT", "SOL/USDT", "BTC/EUR"):
        resp = client.get(
            "/engine/candles",
            params={"pair": pair, "timeframe": "1h", "limit": 120, "mode": "replay"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["data_source"] == "replay"
        assert len(body["candles"]) == 120
        last = body["candles"][-1]
        assert last["close"] > 0
        assert last["sma20"] is not None
        assert last["rsi14"] is not None
        assert last["bb_upper"] is not None


def test_all_three_backtest_strategies_on_real_captured_data() -> None:
    service = MarketDataService(get_settings())
    df, source, _ = service.get_candles_df("BTC/USDT", "1h", limit=300, mode="replay")
    assert source == "replay"

    for strategy in ("sma_cross", "rsi_mean_reversion", "bollinger_breakout"):
        req = BacktestRequest(
            pair="BTC/USDT",
            timeframe="1h",
            strategy=strategy,
            initial_cash=10000.0,
            mode="replay",
        )
        res = run_strategy_backtest(df, req, data_source=source)
        assert res.candle_count >= 200
        assert len(res.equity_curve) == res.candle_count
        assert res.final_equity > 0


def test_anomaly_detection_and_api_endpoints_in_replay_mode() -> None:
    service = MarketDataService(get_settings())
    df, source, _ = service.get_candles_df("BTC/USDT", "1h", limit=250, mode="replay")
    anomalies = detect_market_anomalies(df, pair="BTC/USDT", timeframe="1h", data_source=source)
    assert len(anomalies.anomalies) > 0

    markets = client.get("/engine/markets", params={"mode": "replay"})
    assert markets.status_code == 200
    assert len(markets.json()) == 4

    orderbook = client.get("/engine/orderbook", params={"pair": "BTC/USDT", "mode": "replay"})
    assert orderbook.status_code == 200
    assert len(orderbook.json()["bids"]) > 0

    compare = client.get("/engine/compare", params={"pair": "BTC/USDT", "mode": "replay"})
    assert compare.status_code == 200
    assert len(compare.json()["quotes"]) >= 2

    deriv = client.get("/engine/derivatives", params={"pair": "BTC/USDT", "mode": "replay"})
    assert deriv.status_code == 200
    assert deriv.json()["data_source"] == "replay"

    sessions = client.get("/engine/replay/sessions")
    assert sessions.status_code == 200
    assert any(s["session_id"] == "BTC_USDT_1h" for s in sessions.json())

    step = client.get("/engine/replay/step", params={"session_id": "BTC_USDT_1h", "index": 80})
    assert step.status_code == 200
    assert step.json()["index"] == 80


def test_validation_and_error_responses() -> None:
    bad_tf = client.get("/engine/candles", params={"pair": "BTC/USDT", "timeframe": "2w", "mode": "replay"})
    assert bad_tf.status_code == 422

    missing_session = client.get("/engine/replay/step", params={"session_id": "DOES_NOT_EXIST", "index": 0})
    assert missing_session.status_code == 404

    bad_windows = client.post(
        "/engine/backtest",
        json={
            "pair": "BTC/USDT",
            "timeframe": "1h",
            "strategy": "sma_cross",
            "initial_cash": 10000,
            "commission_bps": 10,
            "fast_window": 40,
            "slow_window": 20,
            "mode": "replay",
        },
    )
    assert bad_windows.status_code == 400


def test_websocket_replay_ticks_stream() -> None:
    with client.websocket_connect("/ws/ticks/BTC_USDT?mode=replay") as ws:
        tick = ws.receive_json()
        assert tick["pair"] == "BTC/USDT"
        assert tick["price"] > 0
        assert tick["data_source"] == "replay"
