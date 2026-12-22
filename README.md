# CryptoPulse · Market charts and strategy backtesting

**[Open CryptoPulse ↗](https://cryptopulse.34-175-61-238.sslip.io/terminal)** · [Mobile view](docs/screenshots/phone.jpg) · [Architecture](#architecture) · [Run locally](#quickstart-docker-compose) · [Deployment](docs/release.md)

[![CI on main](https://github.com/CristianEstebanGomez/cryptopulse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CristianEstebanGomez/cryptopulse/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-245650)](LICENSE)

Explore live crypto markets, replay candles and test a trading strategy against historical data with Angular, Spring Boot and Python.

[![BTC candlesticks, market depth and recent trades](docs/screenshots/overview.jpg)](https://cryptopulse.34-175-61-238.sslip.io/terminal)

## How would a moving-average strategy have performed on the last 300 recorded candles?

[Run a backtest](https://cryptopulse.34-175-61-238.sslip.io/backtest) with the default settings. Compare the equity curve with the starting capital. Switch to **Market Terminal** to inspect live prices, mark a level and step through a replay.

**Data boundary.** Check the source label for each pair. The terminal can switch from exchange prices to recorded candles. Backtests simulate trades and never send orders. Saving a run requires reviewer access.

The public walkthrough needs no account. [Reviewer sign-in](https://cryptopulse.34-175-61-238.sslip.io/_preview/login) unlocks restricted features. External AI responses depend on provider availability and quota.

**Explain this chart** asks the Copilot about the last 20 displayed candles, including their time range and OHLC.

Live quotes come from public exchange APIs. Historical candles come from recorded market data. The historical trade tape is estimated from candles, and historical cross-exchange quotes are reference values only. Unverified derivatives figures are excluded from the terminal and Copilot.

## How it works

**Angular** displays candles, order depth and executed trades. **Spring Boot** exposes REST, GraphQL and a WebSocket feed. **FastAPI** collects exchange data with **CCXT**, runs backtests and detects anomalies. **PostgreSQL/TimescaleDB** stores application data and **Redis** supports caching and rate limits.

[Run locally](#quickstart-docker-compose) · [Production deployment](docs/release.md)

---

## Architecture

```mermaid
flowchart TD
    UI["Angular · Market terminal"] -->|REST and GraphQL| API["Spring Boot"]
    API -->|WebSocket updates| UI
    API --> DB[("PostgreSQL · TimescaleDB")]
    API -->|HTTP| PY["FastAPI"]
    PY --> M["Market data service"]
    M -->|Cached quotes| R[("Redis · 30 s TTL")]
    M -->|Missing pairs| C["CCXT · Kraken then Binance"]
    M -->|No live quote| H[("Recorded snapshots")]
    PY --> B["FractionalBacktest"]
    B --> P[("Historical candles")]
    PY -->|Chart context| AI["AI provider"]
```

**Why a price can repeat.** The [WebSocket broadcaster](backend-java/src/main/java/io/cryptopulse/ws/MarketWebSocketHandler.java) waits three seconds between runs. The [market service](engine-python/app/services/market_data.py) can reuse quotes for 30 seconds. A new message may therefore contain the same price. The [backtest engine](engine-python/app/services/backtest_service.py) uses recorded candles independently of that feed.

See [Architecture & ADRs](docs/architecture.md), [Functional Spec](docs/SPEC.md), [Security & Reliability Policy](SECURITY.md), and [Open Source Licenses](docs/LICENSES.md).

---

## Key Capabilities

- **Real-Time Market Terminal**: TradingView Lightweight Charts v5 multi-pane candlestick & volume chart, SMA/EMA/Bollinger overlays, and RSI/MACD sub-chart.
- **Order Book Walls, Exchange Switcher & Executed Tape**: Live Kraken/Binance Order Book selector with automatic `>= 2.2x` liquidity wall detection, recent executed trades tape (`buy_volume_pct`), and cross-exchange arbitrage comparison with Parquet replay fallback.
- **Multi-Market Decision Scanner**: Real-time cross-pair confluence matrix (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `BTC/EUR`) combining trend regime, RSI(14), MACD, book imbalance, arb spread, and anomaly risk into clickable setup rankings.
- **Real-Time Crypto News & Sentiment**: Public RSS aggregation across CoinDesk, Cointelegraph, and Decrypt with asset/sentiment tagging (`BULLISH`/`BEARISH`/`NEUTRAL`), Redis `180s` caching, offline snapshot replay, and AI Copilot `get_crypto_news` integration.
- **Derivatives Telemetry**: Funding rate and open interest panels with transparent live/replay source badges.
- **Strategy Backtesting Lab & Sweep**: Vectorized backtesting via `backtesting.py` + `ta` (`sma_cross`, `rsi_mean_reversion`, `bollinger_breakout`) with 8-config deterministic parameter sweeps, Sharpe, Sortino, Max Drawdown, Win Rate, equity curve, and trade log.
- **AI Quant Copilot (`OpenRouter :free` + BYOK)**: Grounded tool-calling analyst over Python market snapshots, RSS news, multi-market scanner, anomalies, order book depth, and backtest sweeps (`openrouter/free` with `:free`-only safety guard, Redis caching/quotas, optional in-memory BYOK key, and zero-key deterministic quant fallback).
- **Portfolio, Alert Watchdog & Webhooks**: JWT authentication (real Spring Security validation on REST & GraphQL mutations), ownership checks, unrealized P&L tracking, scheduled `ABOVE`/`BELOW` watchdog evaluation, and SSRF-guarded Discord/Slack/generic webhook delivery history.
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

### Deploy with Caddy HTTPS

Use [`docker-compose.prod.yml`](docker-compose.prod.yml) to lock internal ports, enable multi-arch `postgres:16-alpine`, and terminate automatic HTTPS via [`infra/caddy/Caddyfile`](infra/caddy/Caddyfile):

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

See the step-by-step guide in [Alternative hosting guide](docs/deploy-free.md).

Endpoints once running:
- **Frontend Terminal:** `http://localhost:4200`
- **Spring Boot Swagger UI:** `http://localhost:8080/swagger-ui.html`
- **GraphiQL Explorer:** `http://localhost:8080/graphiql`
- **FastAPI Docs:** `http://localhost:8001/docs`

---

## Feature gallery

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
