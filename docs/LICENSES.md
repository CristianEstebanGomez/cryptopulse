# Open Source Licenses & Attribution

CryptoPulse clearly distinguishes between **original engineering work** and **reused open-source components**.

## Original Contributions
- Unified Angular 21 terminal UI (`frontend/`), Signal-based TradingView Lightweight Charts v5 directive, ECharts analytics wrappers, WebSocket ticker consumer, and Portfolio/Backtest UX.
- Java 21 Spring Boot API Gateway (`backend-java/`): REST endpoints, Spring for GraphQL schema + `@BatchMapping` DataLoader resolvers, 1-Click Demo JWT security, Flyway migrations, Resilience4j circuit breaker integration, and WebSocket relay.
- Python 3.12 FastAPI Analytics Engine (`engine-python/`): Exchange adapters (Kraken/Binance Spot + CoinGecko), Parquet offline session recorder/replay, `backtesting.py` strategy adapter, Scikit-learn `IsolationForest` anomaly detector, and `k6`/Playwright verification suites.

## Reused Open-Source Components & Licenses

| Component | Repository / Source | License | Role in CryptoPulse |
|---|---|---|---|
| **Lightweight Charts** | `tradingview/lightweight-charts` | Apache-2.0 | Financial candlestick & volume canvas rendering |
| **Apache ECharts** | `apache/echarts` | Apache-2.0 | Order book depth, equity curves, drawdown & indicator charts |
| **Apollo Angular** | `kamilkisiela/apollo-angular` | MIT | GraphQL client & caching in Angular |
| **CCXT** | `ccxt/ccxt` | MIT | Exchange market metadata & OHLCV REST client (free MIT core only; no CCXT Pro) |
| **Backtesting.py** | `kernc/backtesting.py` | MIT | Vectorized strategy backtesting & trade statistics |
| **ta (Technical Analysis)** | `bukosabino/ta` | MIT | Technical indicators (SMA, EMA, RSI, MACD, Bollinger Bands, ATR) |
| **Scikit-learn** | `scikit-learn/scikit-learn` | BSD-3-Clause | `IsolationForest` market anomaly detection |
| **Spring Boot / Spring GraphQL** | `spring-projects/spring-boot`, `spring-graphql-examples` | Apache-2.0 | Backend REST, GraphQL, Security, Actuator & WebSockets |
| **Resilience4j** | `resilience4j/resilience4j` | Apache-2.0 | Circuit breaker & rate limiting on Python engine calls |
| **Grafana OTel LGTM** | `grafana/docker-otel-lgtm` | Apache-2.0 | Local Prometheus, Loki, Tempo & Grafana stack |
| **TimescaleDB** | `timescale/timescaledb` | Apache-2.0 / TSL (Community) | Time-series PostgreSQL extension *(excluded from DBaaS resale per TSL; standard Postgres fallback supported)* |
| **k6** | `grafana/k6` | AGPL-3.0 (CLI tool) | Executed strictly as an external load-testing CLI binary; not linked into application code |

## Excluded Libraries (Intentional Compliance Decisions)
- `bmoscon/cryptofeed` (**AGPL-3.0 + Section 7b**) excluded to keep backend licensing permissive; replaced with native public WebSocket clients + MIT `ccxt`.
- `freqtrade` (**GPLv3**) and `vectorbt` (**Apache-2.0 + Commons Clause**) excluded in favor of MIT `kernc/backtesting.py`.
