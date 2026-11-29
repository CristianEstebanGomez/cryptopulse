# CryptoPulse — Architecture & Technical Decisions

```mermaid
flowchart LR
    UI["Angular 21 Terminal\n(Signals, RxJS, Lightweight Charts v5, ECharts, Apollo)"]
    GW["Java 21 Spring Boot\n(REST, GraphQL + BatchMapping, Demo JWT, Resilience4j, WS)"]
    PY["Python 3.12 FastAPI Engine\n(CCXT, Public WS, backtesting.py, ta, Scikit-learn, Parquet)"]
    DB[("PostgreSQL / TimescaleDB\n(Portfolio, Alerts, Backtests, OHLCV)")]
    RD[("Redis\n(Ticker Cache, OrderBook, Streams)")]
    OBS["Grafana OTel LGTM / Grafana Cloud\n(Prometheus, Loki, Tempo)"]
    EXT["External Exchanges\n(Binance Spot, Kraken, CoinGecko)\n+ Offline Parquet Replay"]

    UI <-->|"REST / GraphQL / WS"| GW
    GW <-->|"HTTP + Circuit Breaker"| PY
    GW <--> DB
    GW <--> RD
    PY <--> RD
    PY <--> EXT
    GW -.->|"OTLP / Prometheus"| OBS
    PY -.->|"OTLP / Prometheus"| OBS
```

## Key Technical Decisions (ADRs)

### ADR-01: Split Java 21 Gateway + Python Analytics Engine
- **Java 21 / Spring Boot** owns API composition (REST + GraphQL with `@BatchMapping` DataLoader), 1-Click Demo JWT security, Flyway schema migrations, persistent state (portfolios, alerts, backtest audit log), and Resilience4j circuit breakers.
- **Python 3.12 / FastAPI** owns quantitative & market ingestion workloads where the Python ecosystem is native: `ccxt`, `pandas`, `numpy`, `ta`, `backtesting.py`, `scikit-learn` (`IsolationForest`), and Apache Arrow/Parquet replay archives.

### ADR-02: Native Signals Directive over Outdated Wrapper Packages
- `ngx-lightweight-charts` targets Angular 19 and `lightweight-charts` v4, whereas Angular 21 + `lightweight-charts` v5.3.0 introduces multi-pane `addSeries(CandlestickSeries, ...)` APIs. Wrapping `lightweight-charts` directly with an Angular `effect()` + `ResizeObserver` directive eliminates peer-dependency conflicts and unlocks multi-pane volume/indicators.

### ADR-03: Deterministic Offline Replay Mode Alongside Live Market Feeds
- Public derivatives endpoints (e.g., Binance Futures `/fapi/v1/forceOrders` and archives) frequently return `HTTP 451` depending on server IP geolocation, and CoinGecko Free Demo is capped at `100 req/min` and `10,000 calls/month`.
- CryptoPulse captures real market snapshots in Parquet/JSON and falls back seamlessly—tagging every response transparently with `dataSource: "live" | "replay"`—so demos, CI tests, and benchmarks remain 100% reproducible.

### ADR-04: Zero-Friction Public Portfolio Security
- Public visitors enter immediately in **Demo Mode** with pre-seeded watchlists and market feeds; a **1-Click Demo Session** button mints a real HMAC-SHA256 JWT via Spring Security so portfolio mutations and custom alerts are protected by real Spring Security filters without forcing registration.
