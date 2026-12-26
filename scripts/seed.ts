import "dotenv/config";
import { hashPassword } from "../src/server/auth/password";
import { closeDbPool, getDb } from "../src/server/db";
import { auctions, auditLogs, users } from "../src/server/db/schema";

const DEMO_PASSWORD = "Password123!";

// Deterministic UUIDs make the seed script 100% idempotent on repeated runs
const SEED_IDS = {
  admin: "10000000-0000-4000-8000-000000000001",
  seller1: "10000000-0000-4000-8000-000000000002",
  seller2: "10000000-0000-4000-8000-000000000003",
  buyer1: "10000000-0000-4000-8000-000000000004",
  buyer2: "10000000-0000-4000-8000-000000000005",
  auctionActive1: "20000000-0000-4000-8000-000000000001",
  auctionActive2: "20000000-0000-4000-8000-000000000002",
  auctionPending: "20000000-0000-4000-8000-000000000003",
  auctionDraft: "20000000-0000-4000-8000-000000000004",
  auditSeed1: "30000000-0000-4000-8000-000000000001",
  auditSeed2: "30000000-0000-4000-8000-000000000002",
} as const;

async function main() {
  const db = getDb();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date();
  const in60Min = new Date(now.getTime() + 60 * 60 * 1000);
  const in6Hours = new Date(now.getTime() + 6 * 60 * 60 * 1000);

  console.log("[seed] Upserting demo accounts (idempotent)...");
  await db
    .insert(users)
    .values([
      {
        id: SEED_IDS.admin,
        email: "admin@ero.local",
        passwordHash,
        displayName: "Platform Admin",
        role: "ADMIN",
      },
      {
        id: SEED_IDS.seller1,
        email: "seller1@ero.local",
        passwordHash,
        displayName: "KicksVault Tokyo",
        role: "SELLER",
      },
      {
        id: SEED_IDS.seller2,
        email: "seller2@ero.local",
        passwordHash,
        displayName: "RetroLab Collectibles",
        role: "SELLER",
      },
      {
        id: SEED_IDS.buyer1,
        email: "buyer1@ero.local",
        passwordHash,
        displayName: "Alex Chen",
        role: "BUYER",
      },
      {
        id: SEED_IDS.buyer2,
        email: "buyer2@ero.local",
        passwordHash,
        displayName: "Maya Lin",
        role: "BUYER",
      },
    ])
    .onConflictDoNothing();

  console.log("[seed] Inserting sample auctions across lifecycle states...");
  await db
    .insert(auctions)
    .values([
      {
        id: SEED_IDS.auctionActive1,
        sellerId: SEED_IDS.seller1,
        title: "Travis Scott x Air Jordan 1 Low OG Reverse Mocha (US 10)",
        description:
          "Deadstock original box with extra laces and authentication tag. Stored in climate-controlled vault.",
        category: "SNEAKERS",
        condition: "NEW_SEALED",
        imageUrl: "/images/auctions/sneaker.jpg",
        status: "ACTIVE",
        startPriceCents: 85_000, // $850.00
        minIncrementCents: 2_500, // $25.00
        reservePriceCents: 110_000, // $1,100.00
        currentPriceCents: 85_000,
        durationMinutes: 60,
        startsAt: now,
        endsAt: in60Min,
        originalEndsAt: in60Min,
        reviewedBy: SEED_IDS.admin,
        reviewedAt: now,
        reviewNote: "Authenticated and approved for live auction.",
      },
      {
        id: SEED_IDS.auctionActive2,
        sellerId: SEED_IDS.seller2,
        title: "Leica M6 TTL 0.72 Black Chrome 35mm Rangefinder (Mint)",
        description:
          "Freshly CLA-serviced body, crisp shutter speeds, clean viewfinder patch, original presentation box included.",
        category: "ELECTRONICS",
        condition: "MINT",
        imageUrl: "/images/auctions/camera.jpg",
        status: "ACTIVE",
        startPriceCents: 220_000, // $2,200.00
        minIncrementCents: 5_000, // $50.00
        reservePriceCents: null,
        currentPriceCents: 220_000,
        durationMinutes: 360,
        startsAt: now,
        endsAt: in6Hours,
        originalEndsAt: in6Hours,
        reviewedBy: SEED_IDS.admin,
        reviewedAt: now,
        reviewNote: "Serial number verified.",
      },
      {
        id: SEED_IDS.auctionPending,
        sellerId: SEED_IDS.seller2,
        title: "BE@RBRICK KAWS Tension 1000% Medicom Toy (Sealed)",
        description:
          "Unopened factory shipper carton with original Medicom hologram seal intact.",
        category: "COLLECTIBLES",
        condition: "NEW_SEALED",
        imageUrl: "/images/auctions/collectible.jpg",
        status: "PENDING_REVIEW",
        startPriceCents: 150_000, // $1,500.00
        minIncrementCents: 5_000,
        reservePriceCents: 180_000,
        currentPriceCents: 150_000,
        durationMinutes: 120,
      },
      {
        id: SEED_IDS.auctionDraft,
        sellerId: SEED_IDS.seller1,
        title: "Omega Speedmaster Moonwatch Professional 3861 (Full Set)",
        description:
          "2025 full kit with sapphire sandwich caseback, warranty cards, and unworn nylon strap.",
        category: "WATCHES",
        condition: "LIKE_NEW",
        imageUrl: "/images/auctions/watch.jpg",
        status: "DRAFT",
        startPriceCents: 480_000, // $4,800.00
        minIncrementCents: 10_000,
        reservePriceCents: 550_000,
        currentPriceCents: 480_000,
        durationMinutes: 180,
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(auditLogs)
    .values([
      {
        id: SEED_IDS.auditSeed1,
        actorId: SEED_IDS.admin,
        actorRole: "ADMIN",
        entityType: "AUCTION",
        entityId: SEED_IDS.auctionActive1,
        action: "AUCTION_APPROVED",
        fromState: "PENDING_REVIEW",
        toState: "ACTIVE",
        metadata: { source: "seed", note: "Initial active catalog item" },
      },
      {
        id: SEED_IDS.auditSeed2,
        actorId: SEED_IDS.admin,
        actorRole: "ADMIN",
        entityType: "AUCTION",
        entityId: SEED_IDS.auctionActive2,
        action: "AUCTION_APPROVED",
        fromState: "PENDING_REVIEW",
        toState: "ACTIVE",
        metadata: { source: "seed", note: "Initial active catalog item" },
      },
    ])
    .onConflictDoNothing();

  console.log("[seed] Done! Demo credentials (password for all accounts: Password123!):");
  console.log("  - ADMIN:   admin@ero.local");
  console.log("  - SELLER1: seller1@ero.local");
  console.log("  - SELLER2: seller2@ero.local");
  console.log("  - BUYER1:  buyer1@ero.local");
  console.log("  - BUYER2:  buyer2@ero.local");
}

main()
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbPool();
  });
