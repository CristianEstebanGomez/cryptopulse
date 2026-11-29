from __future__ import annotations

import asyncio
import threading

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from prometheus_fastapi_instrumentator import Instrumentator

from app.config import get_settings
from app.models import (
    AnomalyResponse,
    BacktestRequest,
    BacktestResponse,
    CandleResponse,
    CopilotAnalyzeRequest,
    CopilotAnalyzeResponse,
    CopilotStatusResponse,
    DerivativesMetric,
    ExchangeComparisonResponse,
    MarketScannerResponse,
    MarketSummary,
    NewsFeedResponse,
    OrderBookResponse,
    RecentTradesResponse,
    ReplaySessionInfo,
    ReplayStepResponse,
    SweepRequest,
    SweepResponse,
)
from app.services.anomaly_service import detect_market_anomalies
from app.services.backtest_service import run_strategy_backtest
from app.services.copilot_service import CopilotService
from app.services.market_data import MarketDataService
from app.services.news_service import NewsService
from app.services.replay_service import get_replay_step, list_replay_sessions
from app.services.scanner_service import build_market_scanner

settings = get_settings()
market_service = MarketDataService(settings)
news_service = NewsService(settings, market_service)
copilot_service = CopilotService(settings, market_service, news_service=news_service)

_PAIR_QUERY_PATTERN = r"^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$"
_EXCHANGE_PATTERN = r"^(kraken|binance)$"
_SESSION_PATTERN = r"^[A-Za-z0-9_]{3,40}$"
_BACKTEST_SEMAPHORE = threading.BoundedSemaphore(6)
_SWEEP_SEMAPHORE = threading.BoundedSemaphore(2)
_MAX_WS_CLIENTS = 50
_active_ws_clients = 0
_ws_lock = asyncio.Lock()

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Market ingestion, technical indicators, backtesting.py workbench, anomaly detection, and replay engine.",
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/engine/agent"):
        response.headers["Cache-Control"] = "no-store"
    return response


Instrumentator().instrument(app).expose(app, endpoint="/metrics", include_in_schema=False)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "UP", "service": "cryptopulse-engine"}


@app.get("/engine/markets", response_model=list[MarketSummary])
def get_markets(mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$")) -> list[MarketSummary]:
    return market_service.get_markets_summary(mode=mode)


@app.get("/engine/candles", response_model=CandleResponse)
def get_candles(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    timeframe: str = Query(default="1h", pattern="^(1m|5m|15m|1h|4h|1d)$"),
    limit: int = Query(default=200, ge=35, le=500),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> CandleResponse:
    return market_service.get_candles(pair=pair, timeframe=timeframe, limit=limit, mode=mode)


@app.get("/engine/orderbook", response_model=OrderBookResponse)
def get_orderbook(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    exchange: str = Query(default="kraken", pattern=_EXCHANGE_PATTERN),
    limit: int = Query(default=15, ge=5, le=50),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> OrderBookResponse:
    return market_service.get_order_book(pair=pair, exchange=exchange, limit=limit, mode=mode)


@app.get("/engine/trades", response_model=RecentTradesResponse)
def get_recent_trades(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    exchange: str = Query(default="kraken", pattern=_EXCHANGE_PATTERN),
    limit: int = Query(default=20, ge=5, le=50),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> RecentTradesResponse:
    return market_service.get_recent_trades(pair=pair, exchange=exchange, limit=limit, mode=mode)


@app.get("/engine/news", response_model=NewsFeedResponse)
def get_crypto_news(
    asset: str = Query(default="ALL", pattern="^[A-Z0-9]{2,10}$"),
    limit: int = Query(default=10, ge=1, le=25),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> NewsFeedResponse:
    return news_service.get_news(asset=asset, limit=limit, mode=mode)


@app.get("/engine/scanner", response_model=MarketScannerResponse)
def get_market_scanner(
    timeframe: str = Query(default="1h", pattern="^(5m|1h)$"),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> MarketScannerResponse:
    return build_market_scanner(market_service, timeframe=timeframe, mode=mode)


@app.get("/engine/compare", response_model=ExchangeComparisonResponse)
def compare_exchanges(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> ExchangeComparisonResponse:
    return market_service.compare_exchanges(pair=pair, mode=mode)


@app.get("/engine/derivatives", response_model=DerivativesMetric)
def get_derivatives(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> DerivativesMetric:
    return market_service.get_derivatives(pair=pair, mode=mode)


@app.post("/engine/backtest", response_model=BacktestResponse)
def run_backtest(req: BacktestRequest) -> BacktestResponse:
    if not _BACKTEST_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="Backtest engine busy; please retry shortly.")
    try:
        df, source, _ = market_service.get_candles_df(
            pair=req.pair,
            timeframe=req.timeframe,
            limit=300,
            mode=req.mode,
        )
        return run_strategy_backtest(df, req, data_source=source)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        _BACKTEST_SEMAPHORE.release()


@app.post("/engine/backtest/sweep", response_model=SweepResponse)
def sweep_backtests(req: SweepRequest) -> SweepResponse:
    if not _SWEEP_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="Parameter sweep queue saturated; please retry shortly.")
    try:
        return copilot_service.run_strategy_sweep(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        _SWEEP_SEMAPHORE.release()


@app.get("/engine/agent/status", response_model=CopilotStatusResponse)
def copilot_status(
    x_client_id: str | None = Header(default=None),
) -> CopilotStatusResponse:
    return copilot_service.get_status(client_id=x_client_id)


@app.post("/engine/agent/analyze", response_model=CopilotAnalyzeResponse)
def copilot_analyze(
    req: CopilotAnalyzeRequest,
    x_openrouter_key: str | None = Header(default=None),
    x_client_id: str | None = Header(default=None),
) -> CopilotAnalyzeResponse:
    return copilot_service.analyze(req=req, byok_key=x_openrouter_key, client_id=x_client_id)


@app.get("/engine/anomalies", response_model=AnomalyResponse)
def get_anomalies(
    pair: str = Query(default="BTC/USDT", pattern=_PAIR_QUERY_PATTERN),
    timeframe: str = Query(default="1h", pattern="^(5m|15m|1h|4h|1d)$"),
    limit: int = Query(default=250, ge=35, le=500),
    mode: str = Query(default="hybrid", pattern="^(live|replay|hybrid)$"),
) -> AnomalyResponse:
    df, source, _ = market_service.get_candles_df(pair=pair, timeframe=timeframe, limit=limit, mode=mode)
    return detect_market_anomalies(df, pair=pair, timeframe=timeframe, data_source=source)


@app.get("/engine/replay/sessions", response_model=list[ReplaySessionInfo])
def replay_sessions() -> list[ReplaySessionInfo]:
    return list_replay_sessions(settings.data_dir)


@app.get("/engine/replay/step", response_model=ReplayStepResponse)
def replay_step(
    session_id: str = Query(default="BTC_USDT_1h", pattern=_SESSION_PATTERN),
    index: int = Query(default=60, ge=0, le=5000),
) -> ReplayStepResponse:
    try:
        return get_replay_step(settings.data_dir, session_id=session_id, index=index)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.websocket("/ws/ticks/{pair_slug}")
async def ws_ticks(websocket: WebSocket, pair_slug: str, mode: str = "replay") -> None:
    """Stream deterministic replay or live market snapshots over WebSocket."""
    global _active_ws_clients
    if not pair_slug.replace("_", "").replace("-", "").isalnum() or len(pair_slug) > 24:
        await websocket.close(code=1008)
        return

    async with _ws_lock:
        if _active_ws_clients >= _MAX_WS_CLIENTS:
            await websocket.close(code=1008)
            return
        _active_ws_clients += 1

    await websocket.accept()
    pair = pair_slug.replace("_", "-").replace("-", "/")
    session_id = f"{pair.replace('/', '_')}_5m"
    idx = 180
    try:
        while True:
            if mode == "replay":
                step = get_replay_step(settings.data_dir, session_id=session_id, index=idx)
                await websocket.send_json(
                    {
                        "pair": pair,
                        "price": step.candle.close,
                        "volume": step.candle.volume,
                        "timestamp": step.candle.time,
                        "index": step.index,
                        "total_bars": step.total_bars,
                        "data_source": "replay",
                    }
                )
                idx = (idx + 1) % step.total_bars
            else:
                summaries = market_service.get_markets_summary(mode=mode)
                match = next((s for s in summaries if s.pair == pair), summaries[0])
                await websocket.send_json(
                    {
                        "pair": match.pair,
                        "price": match.last_price,
                        "volume": match.volume_24h,
                        "timestamp": match.timestamp,
                        "data_source": match.data_source,
                    }
                )
            await asyncio.sleep(2.0)
    except WebSocketDisconnect:
        return
    finally:
        async with _ws_lock:
            _active_ws_clients = max(0, _active_ws_clients - 1)
