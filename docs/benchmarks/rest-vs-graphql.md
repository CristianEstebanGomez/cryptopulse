# CryptoPulse — k6 Benchmark Report (REST vs GraphQL)

Measured locally on **2026-11-29** against the hardened 6-container non-root Docker Compose stack (`timescaledb`, `redis`, `engine-python`, `backend-java`, `frontend`, plus `--profile obs` `grafana/otel-lgtm`) using `k6 v2.4.0` (`BASE_URL=http://127.0.0.1:8080 k6 run --summary-export=docs/benchmarks/k6-summary.json tests/k6/rest-vs-graphql.js`).

## Test Configuration
- **REST scenario (`rest_markets`)**: `10` VUs for `15s` calling `GET /api/v1/markets/candles?pair=BTC/USDT&timeframe=1h&limit=120&mode=replay`.
- **GraphQL scenario (`graphql_terminal`)**: `10` VUs for `15s` calling `POST /graphql` requesting `markets(mode: "replay")`, `candles(..., limit: 120, mode: "replay")`, and `portfolio` (including `@BatchMapping` live market enrichment) in a single composite query.

## Observed Results (`docs/benchmarks/k6-summary.json`)

| Metric | Value |
|---|---|
| **Total HTTP Requests** | `1,623` (`52.09 req/s`) |
| **HTTP Failure Rate** | `0.00%` (`0 / 1,623` failed) |
| **Checks Passed** | `2,128 / 2,128` (`100.00%`) |
| **Combined `http_req_duration` avg / med / p95** | `83.06 ms` / `34.43 ms` / `174.92 ms` (`p(95) < 500 ms` ✓) |
| **REST Candles (`rest_candles_ms`) avg / med / p90 / p95** | `32.65 ms` / `23.00 ms` / `59.49 ms` / `86.34 ms` |
| **GraphQL Composite (`graphql_terminal_ms`) avg / med / p90 / p95** | `194.65 ms` / `122.39 ms` / `194.36 ms` / `270.52 ms` |
| **Data Received** | `39.03 MB` (`1.25 MB/s`) |

## Analysis
- **Single-resource REST** sustains `86.34 ms` p95 (`23.00 ms` median) backed by immutable replay candle caching inside `MarketDataService` alongside Redis gateway rate limiting (`RateLimitFilter`).
- **Composite GraphQL** (`270.52 ms` p95) fetches three distinct domain graphs (`markets` + `candles` + `portfolio` with `@BatchMapping`) in a single HTTP round-trip; its `max` spike (`4.28 s`) occurs only when the `30s` live ticker cache refreshes from upstream exchanges inside `PortfolioService.getPortfolioSummary` (`hybrid` mode).
- Re-run locally anytime with: `k6 run -e BASE_URL=http://127.0.0.1:8080 --summary-export=docs/benchmarks/k6-summary.json tests/k6/rest-vs-graphql.js`.
