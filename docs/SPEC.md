# CryptoPulse — Functional & Technical Specification

## 1. Functional Scope
- **Real-Time Market Terminal**: Multi-pair OHLCV candlesticks (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `BTC/EUR`), timeframes (`1m`, `5m`, `1h`, `1d`), technical overlays (`SMA`, `EMA`, `Bollinger Bands`), sub-pane Volume, and `RSI`/`MACD` panel.
- **Order Book & Exchange Comparison**: Bid/Ask depth visualization, spread calculation, and side-by-side price comparison across Kraken and Binance Spot (plus transparent Replay fallback when offline/geo-blocked).
- **Derivatives Telemetry**: Funding rate and open interest panel showing live public metrics when reachable or clearly labeled historical replay snapshots.
- **Backtesting Workbench & Parameter Sweep**: Execute reproducible strategies (`sma_cross`, `rsi_mean_reversion`, `bollinger_breakout`) or deterministic multi-config sweeps (`/api/v1/backtests/sweep`) with configurable parameters, initial cash, and fee bps; returns total return %, Sharpe ratio, Sortino ratio, max drawdown %, win rate, equity curve, and trade log.
- **AI Quant Copilot**: Grounded tool-calling analysis (`/api/v1/agent/analyze`) over live/replay indicators, order book depth, cross-exchange spread, `IsolationForest` anomalies, and parameter sweeps. Supports server-managed `OpenRouter :free` routing with strict free-model guard, optional visitor BYOK (`X-OpenRouter-Key`, in-memory only), Redis caching/quotas, and zero-key deterministic fallback.
- **Portfolio, Watchdog Alerts & Webhooks**: Track holdings, unrealized P&L, and `ABOVE`/`BELOW` threshold alerts persisted in PostgreSQL (`V1` + `V2`), evaluated periodically or on demand (`/api/v1/alerts/evaluate-now`) with SSRF-guarded Discord/Slack/Generic JSON webhook dispatch and delivery audit logs.
- **Anomaly Detection**: Scikit-learn `IsolationForest` + rolling Z-score detection over volume and log-returns, surfaced in the terminal feed and overlaid on charts.
- **Session Recording & Replay**: Play back captured real market sessions at configurable speed (`1x`, `2x`, `5x`) over WebSocket.

## 2. API Surface
- **Spring Boot Gateway (`:8080`)**:
  - Swagger UI: `/swagger-ui.html`
  - GraphiQL: `/graphiql`
  - Health & Metrics: `/actuator/health`, `/actuator/prometheus`
  - REST `/api/v1/...`, GraphQL `/graphql`, WebSocket `/ws/market`
  - AI & Watchdog: `/api/v1/agent/status`, `/api/v1/agent/analyze`, `/api/v1/backtests/sweep`, `/api/v1/alerts/webhooks`, `/api/v1/alerts/deliveries`, `/api/v1/alerts/evaluate-now`
- **FastAPI Engine (`:8001`)**:
  - OpenAPI Docs: `/docs`
  - Metrics: `/metrics`
  - Endpoints: `/engine/markets`, `/engine/candles`, `/engine/orderbook`, `/engine/compare`, `/engine/derivatives`, `/engine/backtest`, `/engine/backtest/sweep`, `/engine/anomalies`, `/engine/agent/status`, `/engine/agent/analyze`, `/engine/replay/sessions`, `/engine/replay/step`
