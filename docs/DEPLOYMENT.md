# Production Deployment Guide

ERO Live Auction Marketplace supports two production deployment topologies:

1. **Full-Stack Docker Container Deployment (Recommended for Real-Time SSE)** — Single VPS, Railway, Render, Fly.io, or AWS ECS/Fargate with a long-lived Node.js process and PostgreSQL 16.
2. **Serverless Deployment (Vercel + Neon / Supabase)** — Zero-ops managed Postgres + Vercel App Router hosting with pooled/direct connection splitting and scheduled cron settlement.

---

## Option A: Full-Stack Docker Deployment (Recommended)

Long-lived Node.js containers provide unrestricted SSE stream duration and a single persistent PostgreSQL `LISTEN auction_events` connection per replica.

### 1. Prepare Production Environment
Copy `.env.example` to `.env` and replace all local dev defaults:

```bash
cp .env.example .env
# Generate a strong 32-byte secret for cron settlement
openssl rand -hex 32
```

Recommended production `.env` values:
```dotenv
POSTGRES_USER=ero_prod
POSTGRES_PASSWORD=<strong-random-password>
POSTGRES_DB=ero_auction
COOKIE_SECURE=true
INTERNAL_CRON_SECRET=<64-char-hex-secret>
AUTO_MIGRATE=true
AUTO_SEED=false
APP_PORT=3000
```

### 2. Build & Launch Full Stack
```bash
docker compose --profile full up -d --build
```

The container entrypoint (`docker-entrypoint.sh`) executes:
1. Idempotent Drizzle SQL migrations (`node /app/dist-scripts/migrate.cjs`) when `AUTO_MIGRATE=true`.
2. Optional demo seeding (`node /app/dist-scripts/seed.cjs`) only when `AUTO_SEED=true` (keep `false` in production!).
3. Starts the Next.js standalone server (`exec node /app/server.js`) as PID 1 under the non-root `nextjs` user.

### 3. Verify Container Health
```bash
docker compose --profile full ps
curl -fsS http://127.0.0.1:3000/api/health
```

### 4. Reverse Proxy & Periodic Settlement (Nginx / Caddy)
When placing Nginx in front of the container, disable proxy buffering on SSE paths:
```nginx
location ~ ^/api/auctions/.+/stream$ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
}
```

Schedule automatic expiration settlement every minute (cron / systemd timer / GitHub Actions):
```bash
* * * * * curl -fsS -X POST https://your-domain.com/api/admin/auctions/settle-expired \
  -H "X-Internal-Secret: $INTERNAL_CRON_SECRET" >/dev/null
```

---

## Option B: Vercel + Neon / Supabase (Serverless)

### 1. Provision PostgreSQL (Neon or Supabase)
Create a PostgreSQL 16 database and obtain **both** connection strings:
- **Pooled URL (`DATABASE_URL`)**: PgBouncer Transaction Pooler URL for high-concurrency serverless API invocations.
- **Direct URL (`DATABASE_DIRECT_URL`)**: Unpooled Session-mode URL required for DDL migrations (`drizzle-kit` / `migrate.ts`) and PostgreSQL `LISTEN/NOTIFY`.

> **Why split `DATABASE_URL` and `DATABASE_DIRECT_URL`?**  
> Transaction-mode connection poolers (PgBouncer / Neon Pooler / Supabase Supavisor port 6543) multiplex sessions per transaction and **cannot maintain persistent `LISTEN` subscriptions**. Routing the dedicated realtime client and migration runner through `DATABASE_DIRECT_URL` avoids silent realtime event loss.

### 2. Configure Vercel Environment Variables
In Vercel Project Settings → Environment Variables, set:
- `DATABASE_URL` = Pooled PostgreSQL connection string (`?sslmode=require`)
- `DATABASE_DIRECT_URL` = Direct PostgreSQL connection string (`?sslmode=require`)
- `COOKIE_SECURE` = `true`
- `SESSION_COOKIE_NAME` = `ero_session`
- `SESSION_TTL_DAYS` = `7`
- `INTERNAL_CRON_SECRET` = `<32-byte random hex>`
- `CRON_SECRET` = `<32-byte random hex>` (used automatically by Vercel Cron via `Authorization: Bearer <CRON_SECRET>`)

### 3. Run SQL Migrations Before Serving Traffic
Run migrations from CI or your local terminal pointing to the cloud database:
```bash
DATABASE_DIRECT_URL="postgresql://..." DATABASE_URL="postgresql://..." pnpm db:migrate
```
*(Optional for demo deployments only)*: run `pnpm db:seed` once to load demo accounts and studio-photographed auctions.

### 4. Serverless SSE & Cron Tradeoffs
- **SSE Function Timeout**: Serverless platforms cap streaming function duration (e.g., 60s–300s depending on Vercel plan). When an SSE stream closes at the platform timeout, browsers automatically reconnect via `EventSource`, receive a fresh `snapshot` frame with `version`, and our `useAuctionStream` hook also runs a silent 5-second fallback sync during reconnection so users never miss a bid.
- **Cron Cadence**: `vercel.json` is preconfigured with a daily cron (`0 0 * * *`) so free Hobby deployments succeed without plan errors. On Vercel Pro, update `vercel.json` to `* * * * *`, or trigger `POST /api/admin/auctions/settle-expired` every minute via an external scheduler / GitHub Actions workflow using `Authorization: Bearer $CRON_SECRET`.

---

## Pre-Launch Production Checklist

- [ ] `.env` is never committed to Git (verified via `.gitignore` and `.dockerignore`).
- [ ] `COOKIE_SECURE=true` is enabled behind HTTPS TLS termination.
- [ ] `INTERNAL_CRON_SECRET` and `CRON_SECRET` are replaced with high-entropy 32-byte secrets (`openssl rand -hex 32`).
- [ ] `AUTO_SEED=false` in production (remove or change demo account passwords if seeded in staging).
- [ ] Automated PostgreSQL daily backups / Point-in-Time Recovery (PITR) enabled.
- [ ] `/api/health` wired into container orchestrator / uptime monitor.
- [ ] Smoke-test staging with `TEST_BASE_URL=https://staging.example.com pnpm test:phase2`.
