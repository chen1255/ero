import assert from "node:assert/strict";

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

class TestClient {
  private cookieHeader = "";

  async request<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: ApiEnvelope<T>; setCookie: string | null }> {
    const headers: Record<string, string> = {};
    if (this.cookieHeader) {
      headers["cookie"] = this.cookieHeader;
    }
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }

    const res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      const pair = setCookie.split(";")[0];
      if (pair) {
        this.cookieHeader = pair;
      }
    }

    const json = (await res.json()) as ApiEnvelope<T>;
    assert.ok(
      json.meta?.requestId,
      `Missing meta.requestId on ${method} ${path}`,
    );
    return { status: res.status, json, setCookie };
  }

  getCookie(): string {
    return this.cookieHeader;
  }

  setRawCookie(cookie: string): void {
    this.cookieHeader = cookie;
  }
}

async function loginAs(email: string, password = "Password123!") {
  const client = new TestClient();
  const res = await client.request<{ user: { id: string; role: string } }>(
    "POST",
    "/api/auth/login",
    { email, password },
  );
  assert.equal(res.status, 200, `Login failed for ${email}`);
  assert.ok(
    res.setCookie?.toLowerCase().includes("httponly"),
    "Session cookie must set HttpOnly flag",
  );
  return { client, user: res.json.data!.user };
}

async function run() {
  console.log(`[verify-phase2] Running integration suite against ${BASE_URL}`);

  const anon = new TestClient();

  // 1. Health check
  const health = await anon.request<{ status: string; database: string }>(
    "GET",
    "/api/health",
  );
  assert.equal(health.status, 200);
  assert.equal(health.json.data?.status, "ok");
  assert.equal(health.json.data?.database, "connected");
  console.log("  [PASS] GET /api/health -> DB connected");

  // 2. Auth guards, privilege escalation block & session revocation
  const unauthMe = await anon.request("GET", "/api/auth/me");
  assert.equal(unauthMe.status, 401);
  assert.equal(unauthMe.json.error?.code, "UNAUTHORIZED");

  const privEsc = await anon.request("POST", "/api/auth/register", {
    email: `evil_${Date.now()}@ero.local`,
    password: "Password123!",
    displayName: "Sneaky Admin",
    role: "ADMIN",
  });
  assert.equal(privEsc.status, 400);
  assert.equal(privEsc.json.error?.code, "VALIDATION_ERROR");

  const tempClient = new TestClient();
  const tempEmail = `verify_${Date.now()}@ero.local`;
  const reg = await tempClient.request<{ user: { role: string } }>(
    "POST",
    "/api/auth/register",
    {
      email: tempEmail,
      password: "Password123!",
      displayName: "Temp Buyer",
      role: "BUYER",
    },
  );
  assert.equal(reg.status, 201);
  assert.equal(reg.json.data?.user.role, "BUYER");
  const savedCookie = tempClient.getCookie();

  const meBeforeLogout = await tempClient.request("GET", "/api/auth/me");
  assert.equal(meBeforeLogout.status, 200);

  const logoutRes = await tempClient.request("POST", "/api/auth/logout");
  assert.equal(logoutRes.status, 200);

  // Replay revoked cookie to verify server-side DB session deletion
  tempClient.setRawCookie(savedCookie);
  const meAfterRevoke = await tempClient.request("GET", "/api/auth/me");
  assert.equal(meAfterRevoke.status, 401);
  console.log(
    "  [PASS] Auth register/login/logout, ADMIN self-registration blocked, session revocation verified",
  );

  // 3. Multi-party logins
  const { client: admin } = await loginAs("admin@ero.local");
  const { client: seller1 } = await loginAs("seller1@ero.local");
  const { client: seller2 } = await loginAs("seller2@ero.local");
  const { client: buyer1 } = await loginAs("buyer1@ero.local");

  // 4. Role & Ownership enforcement
  const buyerCreate = await buyer1.request("POST", "/api/auctions", {
    title: "Unauthorized Buyer Listing",
    description: "Buyers must never be allowed to create listings.",
    category: "SNEAKERS",
    condition: "NEW_SEALED",
    startPriceCents: 10_000,
    minIncrementCents: 500,
    durationMinutes: 30,
  });
  assert.equal(buyerCreate.status, 403);

  const sellerAdminQueue = await seller1.request("GET", "/api/admin/auctions");
  assert.equal(sellerAdminQueue.status, 403);

  // Seller 1 creates a DRAFT auction with a reserve price
  const createdRes = await seller1.request<{
    auction: { id: string; status: string; reservePriceCents?: number };
  }>("POST", "/api/auctions", {
    title: "Phase 2 Verification Grail Sneaker US 9.5",
    description: "Brand new in box with verified provenance tags for testing.",
    category: "SNEAKERS",
    condition: "NEW_SEALED",
    startPriceCents: 100_000,
    minIncrementCents: 5_000,
    reservePriceCents: 150_000,
    durationMinutes: 15,
  });
  assert.equal(createdRes.status, 201);
  const auctionId = createdRes.json.data!.auction.id;
  assert.equal(createdRes.json.data!.auction.status, "DRAFT");
  assert.equal(createdRes.json.data!.auction.reservePriceCents, 150_000);

  // Cross-seller ownership checks
  const seller2Edit = await seller2.request(
    "PATCH",
    `/api/auctions/${auctionId}`,
    { title: "Hijacked Title Attempt" },
  );
  assert.equal(seller2Edit.status, 403);

  const seller2Submit = await seller2.request(
    "POST",
    `/api/auctions/${auctionId}/submit`,
  );
  assert.equal(seller2Submit.status, 403);

  // Buyer cannot view private DRAFT
  const buyerViewDraft = await buyer1.request(
    "GET",
    `/api/auctions/${auctionId}`,
  );
  assert.equal(buyerViewDraft.status, 403);

  // Cross-field validation: reserve < start
  const badPatch = await seller1.request(
    "PATCH",
    `/api/auctions/${auctionId}`,
    { startPriceCents: 200_000 },
  );
  assert.equal(badPatch.status, 400);

  // Admin cannot bypass state machine (DRAFT -> ACTIVE directly)
  const illegalApprove = await admin.request(
    "POST",
    `/api/admin/auctions/${auctionId}/approve`,
  );
  assert.equal(illegalApprove.status, 409);
  assert.equal(illegalApprove.json.error?.code, "INVALID_STATE_TRANSITION");
  console.log(
    "  [PASS] RBAC, cross-seller ownership, draft visibility & state machine bypass guards",
  );

  // 5. Full lifecycle: DRAFT -> PENDING_REVIEW -> (rejected) DRAFT -> PENDING_REVIEW -> ACTIVE -> CANCELLED
  const submit1 = await seller1.request<{ auction: { status: string } }>(
    "POST",
    `/api/auctions/${auctionId}/submit`,
  );
  assert.equal(submit1.status, 200);
  assert.equal(submit1.json.data?.auction.status, "PENDING_REVIEW");

  // Seller cannot edit while PENDING_REVIEW
  const editPending = await seller1.request(
    "PATCH",
    `/api/auctions/${auctionId}`,
    { title: "Trying to edit while under review" },
  );
  assert.equal(editPending.status, 409);

  // Admin returns to DRAFT with reason
  const rejectToDraft = await admin.request<{
    auction: { status: string; reviewNote: string };
  }>("POST", `/api/admin/auctions/${auctionId}/reject`, {
    mode: "RETURN_TO_DRAFT",
    reason: "Please clarify box label photo details",
  });
  assert.equal(rejectToDraft.status, 200);
  assert.equal(rejectToDraft.json.data?.auction.status, "DRAFT");
  assert.ok(rejectToDraft.json.data?.auction.reviewNote.includes("box label"));

  // Seller updates draft and resubmits
  const editAfterReject = await seller1.request<{ auction: { version: number } }>(
    "PATCH",
    `/api/auctions/${auctionId}`,
    {
      description:
        "Brand new in box with verified provenance tags and crisp box label photos.",
    },
  );
  assert.equal(editAfterReject.status, 200);

  const submit2 = await seller1.request<{ auction: { status: string } }>(
    "POST",
    `/api/auctions/${auctionId}/submit`,
  );
  assert.equal(submit2.status, 200);
  assert.equal(submit2.json.data?.auction.status, "PENDING_REVIEW");

  // Admin approves -> ACTIVE
  const approveRes = await admin.request<{
    auction: {
      status: string;
      startsAt: string | null;
      endsAt: string | null;
      originalEndsAt: string | null;
    };
  }>("POST", `/api/admin/auctions/${auctionId}/approve`, {
    note: "Verified box label and provenance",
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.json.data?.auction.status, "ACTIVE");
  assert.ok(approveRes.json.data?.auction.startsAt);
  assert.ok(approveRes.json.data?.auction.endsAt);
  assert.equal(
    approveRes.json.data?.auction.endsAt,
    approveRes.json.data?.auction.originalEndsAt,
  );

  // Reserve price privacy check: buyer & anon MUST NOT see reservePriceCents; owner & admin MUST see it
  const publicView = await buyer1.request<{
    auction: {
      hasReserve: boolean;
      reserveMet: boolean;
      reservePriceCents?: number;
    };
  }>("GET", `/api/auctions/${auctionId}`);
  assert.equal(publicView.status, 200);
  assert.equal(publicView.json.data?.auction.hasReserve, true);
  assert.equal(publicView.json.data?.auction.reserveMet, false);
  assert.equal(
    publicView.json.data?.auction.reservePriceCents,
    undefined,
    "Buyer must NEVER receive exact reservePriceCents",
  );

  const ownerView = await seller1.request<{
    auction: { reservePriceCents?: number };
  }>("GET", `/api/auctions/${auctionId}`);
  assert.equal(ownerView.status, 200);
  assert.equal(ownerView.json.data?.auction.reservePriceCents, 150_000);

  // Seller cancels zero-bid ACTIVE auction
  const cancelRes = await seller1.request<{
    auction: { status: string; closeReason: string };
  }>("POST", `/api/auctions/${auctionId}/cancel`);
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.json.data?.auction.status, "CANCELLED");
  assert.equal(cancelRes.json.data?.auction.closeReason, "SELLER_CANCELLED");

  // Terminal state cannot be cancelled again
  const cancelAgain = await admin.request(
    "POST",
    `/api/auctions/${auctionId}/cancel`,
    { reason: "Double cancel test" },
  );
  assert.equal(cancelAgain.status, 409);

  // Verify full audit log sequence
  const auditRes = await admin.request<{
    items: Array<{ action: string; toState: string }>;
  }>("GET", `/api/admin/audit-logs?entityType=AUCTION&entityId=${auctionId}`);
  assert.equal(auditRes.status, 200);
  const actions = auditRes.json.data!.items.map((item) => item.action);
  for (const expected of [
    "AUCTION_CREATED",
    "AUCTION_SUBMITTED",
    "AUCTION_RETURNED_TO_DRAFT",
    "AUCTION_APPROVED",
    "AUCTION_CANCELLED",
  ]) {
    assert.ok(
      actions.includes(expected),
      `Expected audit log action ${expected}, got: ${actions.join(", ")}`,
    );
  }
  console.log(
    "  [PASS] Full review lifecycle, reserve-price privacy, cancellation & audit trail verified",
  );
  console.log("\nAll Phase 2 integration & security checks passed!");
}

run().catch((err) => {
  console.error("\n[verify-phase2] FAILED:", err);
  process.exit(1);
});
