# ERO Exchange — Multi-Sided Live Auction Marketplace

A production-grade, real-time collector auction and multi-sided matching marketplace (**Buyer · Seller · Admin**) built with **Next.js (App Router + TypeScript)**, **PostgreSQL 16**, **Drizzle ORM**, **Zod**, **Server-Sent Events (SSE)** backed by **PostgreSQL `LISTEN/NOTIFY`**, and **Docker**.

Designed and engineered from first principles to demonstrate high-concurrency transactional integrity, strict RBAC & ownership isolation, idempotent financial mutations, anti-sniping mechanics, and real-time multi-client synchronization.

---

## Key Engineering Highlights

- **High-Concurrency Transactional Bidding Engine**: Serializes concurrent bids per auction using PostgreSQL `READ COMMITTED` transactions with row-level exclusive locks (`SELECT ... FOR UPDATE`), guaranteeing strictly monotonic bid ledgers backed by a physical database unique constraint (`UNIQUE (auction_id, amount_cents)`).
- **Stripe-Grade Atomic Idempotency**: All financial write endpoints (`POST /api/auctions/[id]/bids` & `POST /api/orders/[id]/pay`) require `Idempotency-Key`, checked **inside the row lock** against `idempotency_keys`. Simultaneous duplicate retries return cached responses (`X-Idempotent-Replayed: true`) with zero duplicate writes; key reuse with tampered payloads is rejected with `422 IDEMPOTENCY_KEY_CONFLICT`.
- **Anti-Sniping Protection**: Valid bids placed inside the final 30 seconds atomically extend `ends_at` to at least `NOW() + 30s` (capped at 20 extensions) using PostgreSQL `NOW()` as the single authoritative clock.
- **Transactional Real-Time Streaming (PG `LISTEN/NOTIFY` + SSE)**: `pg_notify('auction_events', ...)` runs **inside the same database transaction** as bid insertion—ensuring zero phantom events on rollback—and fans out through a shared listener hub to SSE streams with gap-free snapshots, server clock calibration, monotonic `version` out-of-order rejection, and 15s keep-alive heartbeats.
- **Strict Multi-Sided RBAC + Ownership + Audit Trail**: Stateful database-backed sessions (`SHA-256` hashed tokens + `HttpOnly` cookies + `scrypt` timing-safe password verification) enforce role and ownership guards on every mutating route, hide seller reserve prices from non-owners, block self-bidding (`403 SELF_BID_FORBIDDEN`), and record immutable `audit_logs` on every lifecycle transition.
- **Deadlock-Free Settlement & Oversell Prevention**: Expired auction settlement uses `SELECT ... FOR UPDATE SKIP LOCKED` combined with `UNIQUE (auction_id)` on `orders` and a strict global lock hierarchy (`auctions -> orders`) so concurrent settlement sweepers never oversell or deadlock.
- **Verified Under 20-Way Concurrency Stress Testing**: Includes automated E2E security and 20-way concurrent stampede test suites (`pnpm test:phase2`, `pnpm test:stress`).

---

## System Architecture

```mermaid
flowchart LR
    Client["Next.js App Router UI<br/>(Lobby / Live Room / Workbenches)"]
    API["Next.js Route Handlers<br/>(Zod + withApiHandler + RBAC)"]
    Service["Domain Services<br/>(Bid / Auction / Review / Settlement / Order)"]
    Hub["PG Realtime Hub<br/>(Dedicated LISTEN Client + Fan-out Map)"]
    PG[("PostgreSQL 16<br/>Row Locks + CHECK + Indexes")]

    Client -->|"REST JSON + Idempotency-Key"| API
    Client <-->|"SSE /api/auctions/:id/stream"| Hub
    API --> Service
    Service -->|"BEGIN + FOR UPDATE + pg_notify"| PG
    PG -->|"NOTIFY auction_events (post-COMMIT)"| Hub
```

### Auction Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: "Seller creates listing"
    DRAFT --> PENDING_REVIEW: "Seller (Owner) submits"
    DRAFT --> CANCELLED: "Seller discards draft"

    PENDING_REVIEW --> DRAFT: "Admin returns with review_note"
    PENDING_REVIEW --> ACTIVE: "Admin approves (sets starts_at / ends_at)"
    PENDING_REVIEW --> CANCELLED: "Admin rejects listing"

    ACTIVE --> ENDED: "Sweeper closes expired winning auction"
    ACTIVE --> CANCELLED: "Seller cancels (bid_count=0) / Admin cancels / Unsold"

    ENDED --> SETTLED: "Winning buyer confirms idempotent payment"
    ENDED --> CANCELLED: "Admin cancels unpaid order"

    SETTLED --> [*]
    CANCELLED --> [*]
```

---

## Database Schema & Indexing Strategy

Managed via Drizzle ORM ([`src/server/db/schema.ts`](src/server/db/schema.ts)) and versioned pure SQL migrations ([`drizzle/0000_init_marketplace_schema.sql`](drizzle/0000_init_marketplace_schema.sql)). All monetary values are stored as integer cents (`BIGINT`).

| Table | Purpose | Key Constraints & Composite/Partial Indexes |
| :--- | :--- | :--- |
| `users` | Buyer, Seller, and Admin accounts | `uq_users_email` (lowercased email uniqueness) |
| `sessions` | Stateful revocable sessions | `uq_sessions_token_hash` (SHA-256 only), `idx_sessions_user_id`, `idx_sessions_expires_at` |
| `auctions` | Core auction aggregate & lock target | `CHECK` invariants (`current >= start`, `ends > starts`, `bid_count`/`highest_bidder_id` consistency); `idx_auctions_status_ends_at (status, ends_at)` for lobby & sweeper; `idx_auctions_status_category_ends_at`; `idx_auctions_seller_status_created`; **partial index** `idx_auctions_pending_review (created_at) WHERE status = 'PENDING_REVIEW'` |
| `bids` | Append-only immutable bid ledger | `uq_bids_auction_amount (auction_id, amount_cents)` physical duplicate-price guard; `idx_bids_auction_amount_desc` for instant top-N bid feeds; `idx_bids_bidder_created_desc` |
| `idempotency_keys` | Atomic replay & payload conflict ledger | `uq_idempotency_user_scope_key (user_id, scope, key)`, `idx_idempotency_expires_at` |
| `orders` | Post-auction winning settlement orders | `uq_orders_auction_id` physical anti-oversell guard; `uq_orders_winning_bid_id`; `CHECK (buyer_id <> seller_id)`; buyer/seller created-at indexes |
| `audit_logs` | Compliance & state transition trail | `idx_audit_entity_created (entity_type, entity_id, created_at DESC)`, `idx_audit_actor_created` |

---

## Local Quickstart (3 Minutes)

### Prerequisites
- Node.js `>= 22` & `pnpm` (`12.x`)
- Docker Desktop / Docker Engine with Compose

### 1. Install Dependencies & Start PostgreSQL
```bash
cp .env.example .env
pnpm install
pnpm db:up          # Launches PostgreSQL 16 in Docker with healthcheck
pnpm db:migrate     # Applies SQL migrations from drizzle/
pnpm db:seed        # Idempotently seeds 5 demo accounts + 4 studio-photographed auctions
```

### 2. Run Development Server
```bash
pnpm dev
```
Open `http://localhost:3000`.

### 3. Pre-Seeded Demo Accounts (One-Click Fill on `/login`)

All seeded accounts share the local demo password **`Password123!`**:

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| **ADMIN** | `admin@ero.local` | Approve/reject `PENDING_REVIEW` queue, view private reserve prices, run settlement sweeper, force-cancel, inspect `audit_logs` |
| **SELLER** | `seller1@ero.local` | Create/edit/submit drafts, view sold payouts, bid on *other* sellers' listings (self-bidding blocked) |
| **SELLER** | `seller2@ero.local` | Second seller account for testing cross-seller ownership isolation (`403 FORBIDDEN`) |
| **BUYER** | `buyer1@ero.local` | Place real-time bids, track leading status on `/buyer`, complete idempotent order payment |
| **BUYER** | `buyer2@ero.local` | Second buyer account for side-by-side dual-window live SSE bidding demos |

---

## Automated Verification & 20-Way Concurrency Stress Test

Start the server (`pnpm dev` or `pnpm start`), then run both suites in another terminal:

```bash
# 1. Auth, RBAC, ownership isolation, reserve-price privacy, state machine & audit trail
pnpm test:phase2

# 2. 20-way concurrent bidding stampede, idempotency replay, anti-sniping, SSE & concurrent settlement
pnpm test:stress
```

### Verified Stress Test Assertions (`scripts/stress-test-bids.ts`)

| Test Case | Load / Attack Pattern | Verified Outcome |
| :--- | :--- | :--- |
| **1. Identical-Price Stampede** | 20 concurrent HTTP `POST /bids` at the exact same millisecond for `$500.00` | Strictly **1** `201 Created`, **19** `409` rejections, `COUNT(bids) = 1`, `auctions.bid_count = 1` |
| **2. Shuffled Escalating Stampede** | 20 concurrent out-of-order escalating bids (`$525`–`$1,000`) across 6 buyers | Zero `5xx`, strictly monotonic bid ledger, zero duplicate amounts, `current_price_cents === MAX(bids.amount_cents)` |
| **3. Concurrent Idempotency Replay** | 5 simultaneous identical `Idempotency-Key` bids + 1 tampered-amount reuse | Strictly **1** DB row written, **4** cached replays (`X-Idempotent-Replayed: true`), tampered payload -> `422` |
| **4. Guardrail Enforcement** | Self-bid, Admin-bid, consecutive self-outbid, missing key, cancel-with-bids | Blocked with `403`, `403`, `409`, `400`, `409` respectively |
| **5. Anti-Sniping + Live SSE** | Bid placed with 12s remaining while live SSE subscriber connected | `ends_at` extended to `NOW() + 30s` (`triggeredExtension = true`), SSE delivers `snapshot` + real-time `bid_placed` |
| **6. Late Bid + 5-Way Settlement + Pay** | Post-expiry bid before sweeper + 5 concurrent `settle-expired` calls + non-owner pay + idempotent pay | Late bid blocked (`409 AUCTION_ENDED`), strictly **1** order created via `FOR UPDATE SKIP LOCKED`, non-owner pay -> `403`, winner pay -> `PAID` & `SETTLED` |

---

## Core API Overview

All JSON endpoints return a consistent envelope with `meta.requestId` and `meta.serverTime`:
- Success: `{ "data": ..., "meta": { "requestId": "req_...", "serverTime": "..." } }`
- Error: `{ "error": { "code": "BID_TOO_LOW", "message": "...", "details": { ... } }, "meta": { ... } }`

| Domain | Endpoints |
| :--- | :--- |
| **Health & Auth** | `GET /api/health` · `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` |
| **Catalog & Seller** | `GET /api/auctions` · `POST /api/auctions` · `GET/PATCH /api/auctions/[id]` · `POST /api/auctions/[id]/submit` · `POST /api/auctions/[id]/cancel` · `GET /api/seller/auctions` |
| **Bidding & Realtime** | `POST /api/auctions/[id]/bids` · `GET /api/auctions/[id]/bids` · `GET /api/auctions/[id]/stream` (SSE) · `GET /api/buyer/bids` |
| **Admin & Settlement** | `GET /api/admin/auctions` · `POST /api/admin/auctions/[id]/approve` · `POST /api/admin/auctions/[id]/reject` · `POST/GET /api/admin/auctions/settle-expired` · `GET /api/admin/audit-logs` |
| **Orders** | `GET /api/orders` · `POST /api/orders/[id]/pay` |

---

## Production Deployment

### Path A: Full-Stack Docker (One Command)
Builds a multi-stage standalone image (`node:22-alpine`, non-root `nextjs` user, pre-bundled migration/seed scripts, built-in `/api/health` check) alongside PostgreSQL 16:

```bash
pnpm docker:up      # docker compose --profile full up -d --build
pnpm docker:down    # docker compose --profile full down
```

### Path B: Vercel + Neon / Supabase
Configure `DATABASE_URL` (pooled) and `DATABASE_DIRECT_URL` (direct session-mode for migrations and `LISTEN/NOTIFY`), plus `CRON_SECRET` and `COOKIE_SECURE=true`.

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for full Nginx SSE proxy directives, Neon/Supabase pooler instructions, Vercel Cron setup, and the pre-launch security checklist.

---

## Architecture Tradeoffs & Interview FAQ

1. **Why `READ COMMITTED` + `SELECT ... FOR UPDATE` instead of `SERIALIZABLE`?**  
   Under a 20-way bidding spike on a hot auction, `SERIALIZABLE` triggers frequent `40001` serialization aborts requiring retry loops. Pessimistic row locking on the single `auctions` row cleanly serializes competing bids for *that* auction in milliseconds with zero serialization failures, while leaving every other auction uncontended.
2. **Why check `idempotency_keys` *inside* the `FOR UPDATE` transaction?**  
   If two identical retries arrive in the same millisecond and check idempotency *before* acquiring the lock, both miss the cache and race to insert. Checking inside the auction row lock forces the second retry to wait until the first commits, immediately see the persisted response under `READ COMMITTED`, and replay `201` cleanly.
3. **How are cross-table deadlocks prevented between order payment and admin cancellation?**  
   Every transaction touching both `auctions` and `orders` follows a strict global lock hierarchy (`auctions` first, `orders` second), mathematically eliminating AB-BA lock cycles.
4. **Why emit `pg_notify` inside the DB transaction rather than an in-memory `EventEmitter`?**  
   PostgreSQL delivers `NOTIFY` only upon `COMMIT` (never on `ROLLBACK`, eliminating phantom UI events) and naturally broadcasts across multiple Next.js worker processes or container replicas sharing the database.
5. **How does the frontend avoid stale state if a Serverless SSE connection drops or proxies buffer chunks?**  
   Committed `201` bid responses immediately sync the bidder's local state (0ms UX) while `versionRef` deduplicates the subsequent SSE frame; SSE reconnects emit a full `snapshot` with `serverTime` clock offset, and `useAuctionStream` silently polls every 5 seconds while in `reconnecting` state.