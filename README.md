# CryptoPulse — Crypto Market Intelligence & Backtesting Terminal

> Full-stack cryptocurrency market intelligence, cross-exchange spread analytics, strategy backtesting, anomaly detection, and deterministic offline session replay built with **Angular 21**, **Java 21 (Spring Boot + GraphQL)**, **Python 3.12 (FastAPI + Backtesting.py + Scikit-learn)**, **TimescaleDB/PostgreSQL**, and **Redis**.

---

## Architecture

```mermaid
flowchart LR
    UI["Angular 21 Terminal\nSignals · Lightweight Charts v5 · ECharts · Apollo"]
    GW["Spring Boot 3.5 (Java 21)\nREST · GraphQL + BatchMapping · Demo JWT · WS · Resilience4j"]
    PY["FastAPI Engine (Python 3.12)\nCCXT · Kraken/Binance WS · backtesting.py · ta · Scikit-learn"]
    DB[("TimescaleDB / PostgreSQL")]
    RD[("Redis Cache & Streams")]
    LGTM["Grafana OTel LGTM / Grafana Cloud"]

    UI <-->|"REST / GraphQL / WS"| GW
    GW <-->|"HTTP + Circuit Breaker"| PY
    GW <--> DB
    GW <--> RD
    PY <--> RD
    GW -.->|"OTLP / Prometheus"| LGTM
    PY -.->|"OTLP / Prometheus"| LGTM
```

See [Architecture & ADRs](docs/architecture.md), [Functional Spec](docs/SPEC.md), [Security & Reliability Policy](SECURITY.md), and [Open Source Licenses](docs/LICENSES.md).

---

## Key Capabilities

- **Real-Time Market Terminal**: TradingView Lightweight Charts v5 multi-pane candlestick & volume chart, SMA/EMA/Bollinger overlays, and RSI/MACD sub-chart.
- **Order Book & Exchange Comparison**: Live Bid/Ask depth, spread calculation, and Binance Spot vs Kraken price comparison with automatic Parquet replay fallback.
- **Derivatives Telemetry**: Funding rate and open interest panels with transparent live/replay source badges.
- **Strategy Backtesting Lab & Sweep**: Vectorized backtesting via `backtesting.py` + `ta` (`sma_cross`, `rsi_mean_reversion`, `bollinger_breakout`) with 8-config deterministic parameter sweeps, Sharpe, Sortino, Max Drawdown, Win Rate, equity curve, and trade log.
- **AI Quant Copilot (`OpenRouter :free` + BYOK)**: Grounded tool-calling analyst over Python market snapshots, anomalies, order book depth, and backtest sweeps (`openrouter/free` with `:free`-only safety guard, Redis caching/quotas, optional in-memory BYOK key, and zero-key deterministic quant fallback).
- **Portfolio, Alert Watchdog & Webhooks**: 1-Click Demo JWT authentication (real Spring Security validation on REST & GraphQL mutations), ownership checks, unrealized P&L tracking, scheduled `ABOVE`/`BELOW` watchdog evaluation, and SSRF-guarded Discord/Slack/generic webhook delivery history.
- **Abuse & Overload Protection**: Edge Nginx + Redis-backed Spring Boot IP rate limiting (`429 Retry-After`, `15–45/min` on compute/writes, `3000/min` read burst), Python concurrency semaphores on sweeps/backtests, WebSocket session caps, DB retention caps, non-root containers, and strict memory/PID limits.
- **Anomaly Detection**: Scikit-learn `IsolationForest` + rolling Z-score detection for abnormal volume/volatility spikes.
- **Deterministic Offline Replay**: Recorded real market sessions stored in Parquet so all features, tests, and benchmarks run reproducibly even offline or under exchange rate/geo limits.

---

## Quickstart (Docker Compose)

```bash
cp .env.example .env
docker compose up --build -d
```

Optional observability (`Grafana` at `http://localhost:3000`) & native Kafka profiles:

```bash
docker compose --profile obs up -d
docker compose --profile streaming up -d
```

Endpoints once running:
- **Frontend Terminal:** `http://localhost:4200`
- **Spring Boot Swagger UI:** `http://localhost:8080/swagger-ui.html`
- **GraphiQL Explorer:** `http://localhost:8080/graphiql`
- **FastAPI Docs:** `http://localhost:8001/docs`

---

## Verified Screenshots

- Terminal: [`docs/screenshots/terminal.png`](docs/screenshots/terminal.png)
- Backtesting Lab: [`docs/screenshots/backtest.png`](docs/screenshots/backtest.png)
- Portfolio & Alerts: [`docs/screenshots/portfolio.png`](docs/screenshots/portfolio.png)
- Mobile Terminal (390px): [`docs/screenshots/mobile.png`](docs/screenshots/mobile.png)

## Testing & Reproducible Benchmarks

- **Python Unit & API Tests:** `cd engine-python && uv run pytest`
- **Java Integration Tests (Testcontainers):** `cd backend-java && mvn test`
- **E2E Verification (Playwright):** `cd tests/e2e && npx playwright test`
- **Load & Latency Benchmarks (`k6`):** `k6 run tests/k6/rest-vs-graphql.js`

Verified local benchmark reports and reproducible `k6` outputs are stored under [`docs/benchmarks/rest-vs-graphql.md`](docs/benchmarks/rest-vs-graphql.md).

---

## License Attribution

All custom code in this repository is licensed under the MIT License. See [docs/LICENSES.md](docs/LICENSES.md) for the exact breakdown of reused open-source libraries (`lightweight-charts`, `echarts`, `apollo-angular`, `ccxt`, `backtesting.py`, `ta`, `scikit-learn`, `spring-boot`, `timescaledb-oss`) vs original contributions.
