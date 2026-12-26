import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { closeDbPool, getDb } from "../src/server/db";
import { auctions, bids, orders } from "../src/server/db/schema";

const BASE_URL = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3000";

interface ApiEnvelope<T = Record<string, unknown>> {
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    requestId: string;
    serverTime: string;
  };
}

class HttpClient {
  private cookieHeader = "";
  public userId = "";
  public email = "";

  async request<T = Record<string, unknown>>(
    method: string,
    path: string,
    options?: {
      body?: unknown;
      headers?: Record<string, string>;
    },
  ): Promise<{
    status: number;
    json: ApiEnvelope<T>;
    headers: Headers;
  }> {
    const headers: Record<string, string> = {
      ...(options?.headers ?? {}),
    };
    if (this.cookieHeader) {
      headers["cookie"] = this.cookieHeader;
    }
    if (options?.body !== undefined) {
      headers["content-type"] = "application/json";
    }

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body:
        options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const pair = setCookie.split(";")[0];
      if (pair) {
        this.cookieHeader = pair;
      }
    }

    const json = (await res.json()) as ApiEnvelope<T>;
    return { status: res.status, json, headers: res.headers };
  }

  getCookie(): string {
    return this.cookieHeader;
  }
}

async function loginAs(email: string, password = "Password123!") {
  const client = new HttpClient();
  const res = await client.request<{ user: { id: string; email: string } }>(
    "POST",
    "/api/auth/login",
    { body: { email, password } },
  );
  assert.equal(res.status, 200, `Login failed for ${email}`);
  client.userId = res.json.data!.user.id;
  client.email = res.json.data!.user.email;
  return client;
}

async function registerBuyer(index: number) {
  const client = new HttpClient();
  const email = `stress_buyer_${Date.now()}_${index}_${Math.floor(Math.random() * 10_000)}@ero.local`;
  const res = await client.request<{ user: { id: string; email: string } }>(
    "POST",
    "/api/auth/register",
    {
      body: {
        email,
        password: "Password123!",
        displayName: `Stress Bidder ${index}`,
        role: "BUYER",
      },
    },
  );
  assert.equal(res.status, 201, `Failed registering stress buyer ${index}`);
  client.userId = res.json.data!.user.id;
  client.email = res.json.data!.user.email;
  return client;
}

interface ParsedSseEvent {
  event: string;
  id?: string;
  data: unknown;
}

async function openSseListener(path: string, cookie: string) {
  const controller = new AbortController();
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "GET",
    headers: {
      accept: "text/event-stream",
      ...(cookie ? { cookie } : {}),
    },
    signal: controller.signal,
  });

  assert.equal(res.status, 200, `SSE failed to connect: HTTP ${res.status}`);
  assert.ok(
    res.headers.get("content-type")?.includes("text/event-stream"),
    "SSE Content-Type must be text/event-stream",
  );
  assert.ok(res.body, "SSE response body missing");

  const events: ParsedSseEvent[] = [];
  const waiters: Array<{
    predicate: (ev: ParsedSseEvent) => boolean;
    resolve: (ev: ParsedSseEvent) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const rawBlock = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf("\n\n");

          if (!rawBlock.trim() || rawBlock.startsWith(":")) {
            continue;
          }

          let eventName = "message";
          let id: string | undefined;
          const dataLines: string[] = [];

          for (const line of rawBlock.split("\n")) {
            if (line.startsWith("event:")) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith("id:")) {
              id = line.slice(3).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length > 0) {
            const parsed: ParsedSseEvent = {
              event: eventName,
              id,
              data: JSON.parse(dataLines.join("\n")),
            };
            events.push(parsed);

            for (let i = waiters.length - 1; i >= 0; i -= 1) {
              const waiter = waiters[i]!;
              if (waiter.predicate(parsed)) {
                clearTimeout(waiter.timer);
                waiters.splice(i, 1);
                waiter.resolve(parsed);
              }
            }
          }
        }
      }
    } catch {
      // Expected AbortError when closing stream
    }
  })();

  const waitForEvent = (
    predicate: (ev: ParsedSseEvent) => boolean,
    timeoutMs = 5000,
  ): Promise<ParsedSseEvent> => {
    const existing = events.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for SSE event`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  };

  const close = async () => {
    controller.abort();
    await pump.catch(() => {});
  };

  return { waitForEvent, close, events };
}

async function run() {
  console.log(`[stress-test] Targeting ${BASE_URL}`);
  const db = getDb();

  // Setup actors
  const admin = await loginAs("admin@ero.local");
  const seller1 = await loginAs("seller1@ero.local");
  const buyers: HttpClient[] = [
    await loginAs("buyer1@ero.local"),
    await loginAs("buyer2@ero.local"),
    await registerBuyer(3),
    await registerBuyer(4),
    await registerBuyer(5),
    await registerBuyer(6),
  ];

  // Create & approve a dedicated stress-test auction
  const createRes = await seller1.request<{ auction: { id: string } }>(
    "POST",
    "/api/auctions",
    {
      body: {
        title: `Stress Test Edition Watch #${Date.now()}`,
        description:
          "Automated 20-way concurrency stress test auction for verifying row locks, idempotency, anti-sniping, and SSE.",
        category: "WATCHES",
        condition: "NEW_SEALED",
        startPriceCents: 50_000, // $500
        minIncrementCents: 2_500, // $25
        reservePriceCents: 55_000, // $550
        durationMinutes: 10,
        antiSnipeWindowSec: 30,
        antiSnipeExtendSec: 30,
      },
    },
  );
  assert.equal(createRes.status, 201);
  const auctionId = createRes.json.data!.auction.id;

  assert.equal(
    (await seller1.request("POST", `/api/auctions/${auctionId}/submit`)).status,
    200,
  );
  assert.equal(
    (
      await admin.request("POST", `/api/admin/auctions/${auctionId}/approve`, {
        body: { note: "Approved for stress test" },
      })
    ).status,
    200,
  );
  console.log(`  [SETUP] Created & approved test auction ${auctionId}`);

  // =========================================================================
  // TEST 1: 20 concurrent identical-price bids ($500.00) -> STRICTLY 1 winner
  // =========================================================================
  const samePricePromises = Array.from({ length: 20 }, (_, i) => {
    const bidder = buyers[i % buyers.length]!;
    return bidder.request<{ bid: { id: string; bidderId: string } }>(
      "POST",
      `/api/auctions/${auctionId}/bids`,
      {
        headers: { "Idempotency-Key": `same-price-${i}-${randomUUID()}` },
        body: { amountCents: 50_000 },
      },
    );
  });

  const samePriceResults = await Promise.all(samePricePromises);
  const samePriceAccepted = samePriceResults.filter((r) => r.status === 201);
  const samePriceConflicts = samePriceResults.filter((r) => r.status === 409);
  const samePriceUnexpected = samePriceResults.filter(
    (r) => r.status !== 201 && r.status !== 409,
  );

  assert.equal(
    samePriceUnexpected.length,
    0,
    `Unexpected status codes in Test 1: ${JSON.stringify(samePriceUnexpected.map((r) => r.status))}`,
  );
  assert.equal(
    samePriceAccepted.length,
    1,
    `Expected strictly 1 winner among 20 same-price bids, got ${samePriceAccepted.length}`,
  );
  assert.equal(samePriceConflicts.length, 19);

  const [auctionAfterT1] = await db
    .select()
    .from(auctions)
    .where(eq(auctions.id, auctionId));
  const bidsAfterT1 = await db
    .select()
    .from(bids)
    .where(eq(bids.auctionId, auctionId));

  assert.equal(bidsAfterT1.length, 1);
  assert.equal(auctionAfterT1!.bidCount, 1);
  assert.equal(auctionAfterT1!.currentPriceCents, 50_000);
  assert.equal(auctionAfterT1!.highestBidId, bidsAfterT1[0]!.id);
  console.log(
    "  [PASS] Test 1: 20-way identical-price stampede -> strictly 1 accepted, 19 rejected (409), DB exact",
  );

  // =========================================================================
  // TEST 2: 20 concurrent shuffled escalating bids -> strict monotonic ledger
  // =========================================================================
  const rawSteps = Array.from({ length: 20 }, (_, i) => ({
    amountCents: 52_500 + i * 2_500, // $525 .. $1,000
    bidder: buyers[(i + 1) % buyers.length]!,
    idx: i,
  }));
  // Deterministic shuffle so high & low prices arrive out of order concurrently
  const shuffledSteps = rawSteps.sort(
    (a, b) => ((a.idx * 7) % 20) - ((b.idx * 7) % 20),
  );

  const escalatingResults = await Promise.all(
    shuffledSteps.map((step) =>
      step.bidder.request("POST", `/api/auctions/${auctionId}/bids`, {
        headers: {
          "Idempotency-Key": `escalate-${step.idx}-${randomUUID()}`,
        },
        body: { amountCents: step.amountCents },
      }),
    ),
  );

  const escalatingAccepted = escalatingResults.filter((r) => r.status === 201);
  const escalatingUnexpected = escalatingResults.filter(
    (r) => r.status !== 201 && r.status !== 409,
  );
  assert.equal(
    escalatingUnexpected.length,
    0,
    `Unexpected errors in Test 2: ${JSON.stringify(escalatingUnexpected.map((r) => ({ s: r.status, e: r.json.error })))}`,
  );
  assert.ok(
    escalatingAccepted.length >= 1,
    "At least one escalating bid must succeed",
  );

  const [auctionAfterT2] = await db
    .select()
    .from(auctions)
    .where(eq(auctions.id, auctionId));
  const bidsAfterT2 = await db
    .select()
    .from(bids)
    .where(eq(bids.auctionId, auctionId))
    .orderBy(asc(bids.createdAt), asc(bids.amountCents));

  assert.equal(bidsAfterT2.length, auctionAfterT2!.bidCount);
  assert.equal(bidsAfterT2.length, 1 + escalatingAccepted.length);

  // Assert strictly monotonic increasing amounts & zero duplicate prices
  for (let i = 1; i < bidsAfterT2.length; i += 1) {
    assert.ok(
      bidsAfterT2[i]!.amountCents > bidsAfterT2[i - 1]!.amountCents,
      `Non-monotonic bid ledger at index ${i}: ${bidsAfterT2[i - 1]!.amountCents} -> ${bidsAfterT2[i]!.amountCents}`,
    );
  }
  const topBidT2 = bidsAfterT2[bidsAfterT2.length - 1]!;
  assert.equal(auctionAfterT2!.currentPriceCents, topBidT2.amountCents);
  assert.equal(auctionAfterT2!.highestBidId, topBidT2.id);
  assert.equal(auctionAfterT2!.highestBidderId, topBidT2.bidderId);
  console.log(
    `  [PASS] Test 2: 20-way shuffled escalating stampede -> ${escalatingAccepted.length} accepted, strict monotonic ledger, final=$${(topBidT2.amountCents / 100).toFixed(2)}`,
  );

  // =========================================================================
  // TEST 3: Concurrent 5x identical Idempotency-Key replay + payload conflict
  // =========================================================================
  const nonLeadingBuyer = buyers.find(
    (b) => b.userId !== auctionAfterT2!.highestBidderId,
  )!;
  const idemKey = `idem-replay-${randomUUID()}`;
  const idemAmount =
    auctionAfterT2!.currentPriceCents + auctionAfterT2!.minIncrementCents;

  const idemResponses = await Promise.all(
    Array.from({ length: 5 }, () =>
      nonLeadingBuyer.request<{ bid: { id: string } }>(
        "POST",
        `/api/auctions/${auctionId}/bids`,
        {
          headers: { "Idempotency-Key": idemKey },
          body: { amountCents: idemAmount },
        },
      ),
    ),
  );

  for (const res of idemResponses) {
    assert.equal(res.status, 201, "All identical idempotent retries must return 201");
  }
  const uniqueBidIds = new Set(idemResponses.map((r) => r.json.data!.bid.id));
  assert.equal(
    uniqueBidIds.size,
    1,
    "5 concurrent identical Idempotency-Key requests must create strictly 1 bid",
  );
  const replayedCount = idemResponses.filter(
    (r) => r.headers.get("x-idempotent-replayed") === "true",
  ).length;
  assert.equal(replayedCount, 4, "Exactly 4 of 5 requests must be replayed");

  // Reusing the same Idempotency-Key with a DIFFERENT amount must return 422
  const conflictIdemRes = await nonLeadingBuyer.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    {
      headers: { "Idempotency-Key": idemKey },
      body: { amountCents: idemAmount + 5_000 },
    },
  );
  assert.equal(conflictIdemRes.status, 422);
  assert.equal(conflictIdemRes.json.error?.code, "IDEMPOTENCY_KEY_CONFLICT");
  console.log(
    "  [PASS] Test 3: 5x concurrent Idempotency-Key replay -> 1 DB write, 4 cached replays, payload tamper -> 422",
  );

  // =========================================================================
  // TEST 4: RBAC, Ownership & Bidding Guardrails
  // =========================================================================
  const anotherBuyer = buyers.find((b) => b.userId !== nonLeadingBuyer.userId)!;
  const validNextAmount = idemAmount + 2_500;

  // Missing Idempotency-Key
  const noKeyRes = await anotherBuyer.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    { body: { amountCents: validNextAmount } },
  );
  assert.equal(noKeyRes.status, 400);
  assert.equal(noKeyRes.json.error?.code, "MISSING_IDEMPOTENCY_KEY");

  // Seller self-bidding forbidden
  const selfBidRes = await seller1.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    {
      headers: { "Idempotency-Key": `self-bid-${randomUUID()}` },
      body: { amountCents: validNextAmount },
    },
  );
  assert.equal(selfBidRes.status, 403);
  assert.equal(selfBidRes.json.error?.code, "SELF_BID_FORBIDDEN");

  // Admin bidding forbidden
  const adminBidRes = await admin.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    {
      headers: { "Idempotency-Key": `admin-bid-${randomUUID()}` },
      body: { amountCents: validNextAmount },
    },
  );
  assert.equal(adminBidRes.status, 403);

  // Current highest bidder cannot immediately outbid themselves
  const selfOutbidRes = await nonLeadingBuyer.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    {
      headers: { "Idempotency-Key": `double-top-${randomUUID()}` },
      body: { amountCents: validNextAmount },
    },
  );
  assert.equal(selfOutbidRes.status, 409);
  assert.equal(selfOutbidRes.json.error?.code, "ALREADY_HIGHEST_BIDDER");

  // Seller cannot cancel ACTIVE auction that already has bids
  const sellerCancelWithBids = await seller1.request(
    "POST",
    `/api/auctions/${auctionId}/cancel`,
  );
  assert.equal(sellerCancelWithBids.status, 409);
  assert.equal(sellerCancelWithBids.json.error?.code, "AUCTION_HAS_BIDS");
  console.log(
    "  [PASS] Test 4: Self-bid (403), Admin-bid (403), double-top (409), missing key (400), cancel-with-bids (409)",
  );

  // =========================================================================
  // TEST 5: Real-Time SSE Stream + Anti-Sniping 30s Window Extension
  // =========================================================================
  // Move ends_at inside the final 30-second anti-sniping window (12s remaining)
  await db
    .update(auctions)
    .set({ endsAt: sql`NOW() + INTERVAL '12 seconds'` })
    .where(eq(auctions.id, auctionId));

  const [beforeSnipe] = await db
    .select()
    .from(auctions)
    .where(eq(auctions.id, auctionId));

  const sse = await openSseListener(
    `/api/auctions/${auctionId}/stream`,
    anotherBuyer.getCookie(),
  );

  const snapshotEv = await sse.waitForEvent((ev) => ev.event === "snapshot");
  const snapshotData = snapshotEv.data as {
    auction: { id: string; version: number };
    recentBids: Array<{ bidderLabel: string }>;
    serverTime: string;
  };
  assert.equal(snapshotData.auction.id, auctionId);
  assert.ok(snapshotData.serverTime);
  assert.ok(
    snapshotData.recentBids.every((b) => b.bidderLabel.includes("***")),
    "Public bid feed must mask bidder names",
  );

  // Place a sniping bid inside the final 12 seconds
  const snipeRes = await anotherBuyer.request<{
    bid: { id: string; triggeredExtension: boolean; newEndsAt: string | null };
    auction: { endsAt: string; extensionCount: number; version: number };
  }>("POST", `/api/auctions/${auctionId}/bids`, {
    headers: { "Idempotency-Key": `snipe-bid-${randomUUID()}` },
    body: { amountCents: validNextAmount },
  });
  assert.equal(snipeRes.status, 201);
  assert.equal(snipeRes.json.data!.bid.triggeredExtension, true);
  assert.equal(snipeRes.json.data!.auction.extensionCount, 1);

  const newEndsMs = new Date(snipeRes.json.data!.auction.endsAt).getTime();
  const oldEndsMs = beforeSnipe!.endsAt!.getTime();
  assert.ok(
    newEndsMs - oldEndsMs >= 14_000,
    `Expected anti-snipe extension to push endsAt forward by >=14s, got ${newEndsMs - oldEndsMs}ms`,
  );

  // Verify live SSE delivered bid_placed event matching DB commit
  const bidPlacedEv = await sse.waitForEvent(
    (ev) => ev.event === "bid_placed",
    5000,
  );
  const livePayload = bidPlacedEv.data as {
    auctionId: string;
    version: number;
    currentPriceCents: number;
    extensionCount: number;
    bid: { id: string; triggeredExtension: boolean };
  };
  assert.equal(livePayload.auctionId, auctionId);
  assert.equal(livePayload.bid.id, snipeRes.json.data!.bid.id);
  assert.equal(livePayload.currentPriceCents, validNextAmount);
  assert.equal(livePayload.version, snipeRes.json.data!.auction.version);
  assert.equal(livePayload.bid.triggeredExtension, true);
  assert.equal(livePayload.extensionCount, 1);

  await sse.close();
  console.log(
    `  [PASS] Test 5: Anti-sniping extended endsAt by +${Math.round((newEndsMs - oldEndsMs) / 1000)}s & SSE delivered snapshot + live bid_placed`,
  );

  // =========================================================================
  // TEST 6: Expired Clock Block + 5-Way Concurrent Settlement + Payment
  // =========================================================================
  // Expire ends_at in DB while status is STILL ACTIVE (shift starts_at back too to satisfy chk_auctions_time_window)
  await db
    .update(auctions)
    .set({
      startsAt: sql`NOW() - INTERVAL '10 minutes'`,
      endsAt: sql`NOW() - INTERVAL '2 seconds'`,
    })
    .where(eq(auctions.id, auctionId));

  // Late bid MUST be rejected by DB clock even before sweeper runs
  const lateBidRes = await nonLeadingBuyer.request(
    "POST",
    `/api/auctions/${auctionId}/bids`,
    {
      headers: { "Idempotency-Key": `late-bid-${randomUUID()}` },
      body: { amountCents: validNextAmount + 2_500 },
    },
  );
  assert.equal(lateBidRes.status, 409);
  assert.equal(lateBidRes.json.error?.code, "AUCTION_ENDED");

  // 5 concurrent settlement calls -> FOR UPDATE SKIP LOCKED ensures strictly 1 order
  const settleResponses = await Promise.all(
    Array.from({ length: 5 }, () =>
      admin.request<{
        processedCount: number;
        soldCount: number;
        results: Array<{ auctionId: string; orderId: string | null }>;
      }>("POST", "/api/admin/auctions/settle-expired"),
    ),
  );

  for (const res of settleResponses) {
    assert.equal(res.status, 200);
  }
  const settledForTarget = settleResponses
    .flatMap((r) => r.json.data!.results)
    .filter((item) => item.auctionId === auctionId);
  assert.equal(
    settledForTarget.length,
    1,
    `Expected target auction settled strictly once across 5 concurrent calls, got ${settledForTarget.length}`,
  );
  const orderId = settledForTarget[0]!.orderId!;
  assert.ok(orderId, "Sold auction must create an order");

  const dbOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.auctionId, auctionId));
  assert.equal(dbOrders.length, 1, "Physical anti-oversell: strictly 1 order");
  assert.equal(dbOrders[0]!.buyerId, anotherBuyer.userId);
  assert.equal(dbOrders[0]!.finalPriceCents, validNextAmount);

  // Non-winning buyer cannot pay winner's order
  const wrongPayerRes = await nonLeadingBuyer.request(
    "POST",
    `/api/orders/${orderId}/pay`,
    { headers: { "Idempotency-Key": `wrong-pay-${randomUUID()}` } },
  );
  assert.equal(wrongPayerRes.status, 403);

  // Winning buyer pays with Idempotency-Key, then retries with same key
  const payKey = `winner-pay-${randomUUID()}`;
  const payRes1 = await anotherBuyer.request<{
    order: { status: string };
    auction: { status: string };
  }>("POST", `/api/orders/${orderId}/pay`, {
    headers: { "Idempotency-Key": payKey },
  });
  assert.equal(payRes1.status, 200);
  assert.equal(payRes1.json.data!.order.status, "PAID");
  assert.equal(payRes1.json.data!.auction.status, "SETTLED");

  const payRes2 = await anotherBuyer.request<{
    order: { status: string };
    auction: { status: string };
  }>("POST", `/api/orders/${orderId}/pay`, {
    headers: { "Idempotency-Key": payKey },
  });
  assert.equal(payRes2.status, 200);
  assert.equal(payRes2.headers.get("x-idempotent-replayed"), "true");

  // Buyer orders & bid history endpoints reflect final settled state
  const buyerOrdersRes = await anotherBuyer.request<{
    items: Array<{ id: string; status: string }>;
  }>("GET", "/api/orders");
  assert.equal(buyerOrdersRes.status, 200);
  assert.ok(
    buyerOrdersRes.json.data!.items.some(
      (o) => o.id === orderId && o.status === "PAID",
    ),
  );

  const buyerBidsRes = await anotherBuyer.request<{
    items: Array<{ auctionId: string; isLeadingAuction: boolean }>;
  }>("GET", "/api/buyer/bids");
  assert.equal(buyerBidsRes.status, 200);
  assert.ok(
    buyerBidsRes.json.data!.items.some(
      (b) => b.auctionId === auctionId && b.isLeadingAuction,
    ),
  );

  console.log(
    "  [PASS] Test 6: Late bid blocked (409), 5-way concurrent settlement -> 1 order, non-owner pay blocked (403), idempotent pay -> SETTLED",
  );
  console.log("\nALL PHASE 3 STRESS, CONCURRENCY, SSE & SETTLEMENT TESTS PASSED!");
}

run()
  .catch((err) => {
    console.error("\n[stress-test] FAILED:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
