# Deploying CryptoPulse for €0 / $0 per Month

For a verified GitHub Actions release, use the [production deployment guide](release.md). Oracle may reclaim idle free instances.

CryptoPulse is architected to run completely free in production while keeping enterprise-grade hardening (`postgres:16-alpine` multi-arch ARM64 support, Redis rate limiting & quotas, Nginx CSP + request limits, non-root containers, internal network isolation, and OpenRouter `:free` AI routing).

---

## Option A (Recommended): Oracle Cloud Always Free ARM64 + Caddy HTTPS (Always Free quota)

Oracle Cloud Free Tier grants **2 Ampere A1 ARM64 OCPUs and 12 GB RAM** permanently at **$0/month** (outside any trial). CryptoPulse's entire production stack fits under **~2.4 GB peak memory limits** (`mem_limit` caps across all 6 containers).

### 1. Provision & Harden the VM
1. Create a `VM.Standard.A1.Flex` instance (**2 OCPU / 12 GB RAM**, Ubuntu 24.04 Minimal ARM64).
2. In your Oracle VCN Security List, allow inbound TCP on ports **22** (SSH, restrict to your IP), **80** (HTTP), and **443** (HTTPS). Leave `5432`, `6379`, `8001`, and `8080` **closed**—`docker-compose.prod.yml` removes all host port bindings for internal services.
3. On Ubuntu VM, open `iptables`/`ufw` for HTTP/HTTPS and install Docker Engine + Compose plugin:
   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable

   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   ```

### 2. Configure Secrets & Free Domain
Use a free DuckDNS subdomain (e.g. `cryptopulse-demo.duckdns.org`) pointing to the VM's public IPv4 address so Caddy issues automatic Let's Encrypt HTTPS certificates:

```bash
git clone https://github.com/CristianEstebanGomez/cryptopulse.git
cd cryptopulse
cp .env.example .env
```

Generate cryptographically strong secrets and update `.env`:
```bash
# Run locally or on server to generate strong random values:
openssl rand -hex 32   # Paste into POSTGRES_PASSWORD
openssl rand -hex 32   # Paste into JWT_SECRET
```

Set production values in `.env`:
```env
POSTGRES_PASSWORD=<64-hex-secret>
JWT_SECRET=<64-hex-secret>
SITE_ADDRESS=cryptopulse-demo.duckdns.org
CORS_ALLOWED_ORIGINS=https://cryptopulse-demo.duckdns.org
OPENROUTER_API_KEY=<optional-free-openrouter-key>
COPILOT_ALLOW_PAID_SERVER_MODELS=false
COPILOT_DEMO_DAILY_LIMIT=15
```

### 3. Launch Production Stack
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Caddy automatically obtains and renews TLS certificates and forwards traffic to the hardened `frontend` Nginx container (`/`, `/api/`, `/graphql`, `/ws/`).

---

## Option B: Cloudflare Tunnel (€0/month, No Public Firewall Ports Needed)

Ideal if hosting on Oracle Free **without opening inbound 80/443**, or even sharing an instant evaluator demo directly from your workstation/home server behind CG-NAT:

1. Start the production compose stack with `SITE_ADDRESS=:80`:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
   ```
2. **Ephemeral Evaluator URL (no Cloudflare account required):**
   ```bash
   cloudflared tunnel --url http://localhost:80
   ```
   Generates a temporary `https://...trycloudflare.com` URL protected by Cloudflare HTTPS.
3. **Persistent Named Tunnel (with any domain on Cloudflare Free plan):**
   Create a Zero Trust Tunnel in Cloudflare dashboard pointing hostname `cryptopulse.yourdomain.com` -> `http://localhost:80` and run the provided `cloudflared` connector token as a systemd service. Cloudflare terminates public TLS, provides DDoS mitigation, and never exposes your origin IP.

---

## Option C: Free Split Serverless Stack (Notes & Caveats)

If you prefer managed PaaS services without managing a Linux VM:

| Tier | Suggested Free Provider | Notes |
| --- | --- | --- |
| Angular Frontend | **Cloudflare Pages** (Free unlimited bandwidth) | Point `/api/` proxy via Cloudflare Worker/Page Functions to backend |
| PostgreSQL DB | **Neon Free Tier** or **Supabase Free** | Supports `Flyway` migrations automatically (`postgres:16` compatible) |
| Redis Cache/Limits | **Upstash Redis Free** | 10,000 commands/day for rate limiting & market cache |
| FastAPI + Spring Boot | **Hugging Face Spaces (16 GB RAM Free)** or **Render Free** | Render sleeps after 15 min idle (30-50s cold start); HF Spaces keep containers hot longer |
| AI Quant Copilot | **OpenRouter `:free`** | Always works with zero key (`deterministic-quant` fallback) or client BYOK |

---

## Pre-Go-Live Security Checklist

- [ ] Replace default dev `JWT_SECRET` and `POSTGRES_PASSWORD` with `openssl rand -hex 32`.
- [ ] Verify `CORS_ALLOWED_ORIGINS` matches your exact HTTPS origin (`https://...`).
- [ ] Keep `ALERT_ALLOW_LOCAL_WEBHOOKS=false` (prevents SSRF against private/loopback networks).
- [ ] Keep `COPILOT_ALLOW_PAID_SERVER_MODELS=false` if supplying a server `OPENROUTER_API_KEY`.
- [ ] Verify compose overlay validates cleanly: `docker compose -f docker-compose.yml -f docker-compose.prod.yml config -q`.
