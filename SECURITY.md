# Security & Reliability Policy — CryptoPulse

CryptoPulse is built to operate safely when exposed as a public portfolio demo or hosted multi-service deployment.

## Implemented Hardening Controls

1. **Multi-Layer Rate Limiting & Concurrency Bulkheads**
   - **Nginx edge (`frontend/nginx.conf`)**: `limit_req_zone` throttling (`cp_compute` `3 req/s` on `/api/v1/agent/analyze` and `/api/v1/backtests/sweep`, `cp_api` `40 req/s` on general API/GraphQL routes), `client_max_body_size 512k`, `server_tokens off`, and strict response security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`).
   - **Spring Boot Gateway (`RateLimitFilter.java`)**: Redis-backed fixed-window IP throttling with bounded local fallback (`compute: 15/min`, `backtest: 30/min`, `write: 45/min`, `read: 3000/min`), returning HTTP `429` with `Retry-After`.
   - **Python Engine (`main.py`)**: `BoundedSemaphore` caps concurrent backtests (`6`) and parameter sweeps (`2`), preventing pandas/CPU memory exhaustion under burst traffic.

2. **Authentication, Ownership & GraphQL Protection**
   - JWT writes enforcement on REST mutations (`POST/PATCH/DELETE` on portfolio, alerts, webhooks) and `@EnableMethodSecurity` (`@PreAuthorize("isAuthenticated()")`) on GraphQL mutations (`addPosition`, `deletePosition`, `createAlert`, `toggleAlert`).
   - Strict owner matching (`ownerUsername`) before toggling or deleting alerts, webhooks, or portfolio positions (`IDOR` protection).

3. **SSRF, Path Traversal & OpenRouter Free-Tier Guardrails**
   - **Watchdog Webhooks (`AlertWatchdogService`)**: enforces `HTTPS` and resolves DNS to block loopback, link-local (`169.254.0.0/16`), and RFC1918 private IPs (`allowLocalWebhooks=false` outside tests). Webhook URLs are masked in API reads.
   - **Pair & Replay Validation (`engine-python`)**: strict regex (`^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$` and `^[A-Za-z0-9_]{3,40}$`) eliminates path traversal on Parquet session filenames.
   - **OpenRouter Guard (`copilot_service.py`)**: server-managed API keys never route to non-`:free` models unless explicitly permitted; BYOK keys remain in client memory / per-request `X-OpenRouter-Key` header and are never written to PostgreSQL, Redis, or logs.

4. **Resource Caps & Container Isolation (`docker-compose.yml`)**
   - Non-root execution (`USER app`) for `backend-java` and `engine-python`, `no-new-privileges:true`, per-container `mem_limit` + `pids_limit`, WebSocket session caps (`100` gateway / `50` engine), log rotation, and automatic DB retention caps per user (`25` positions, `20` alerts, `5` webhooks, `40` backtest runs, `50` alert deliveries).

## Production Checklist Before Public Hosting
- Replace `JWT_SECRET` in `.env` with a generated 32+ byte cryptographic secret.
- Keep `ALERT_ALLOW_LOCAL_WEBHOOKS=false` and `COPILOT_ALLOW_PAID_SERVER_MODELS=false`.
- Terminate TLS (`HTTPS` / `WSS`) via reverse proxy or platform ingress in front of port `80`.
