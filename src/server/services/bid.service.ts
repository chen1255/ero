import { createHash } from "node:crypto";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { MAX_ANTI_SNIPE_EXTENSIONS } from "@/lib/constants";
import { maskDisplayName } from "@/lib/format";
import { requireRole } from "../auth/guards";
import type { AuthUser } from "../auth/session";
import { getDb } from "../db";
import { auctions, bids, idempotencyKeys, users } from "../db/schema";
import { AppError, Errors } from "../http/errors";
import { notifyAuctionEvent } from "../realtime/hub";
import { getAuctionDetail } from "./auction.service";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface PublicBidItem {
  id: string;
  auctionId: string;
  amountCents: number;
  bidderId: string;
  bidderLabel: string;
  isSelf: boolean;
  triggeredExtension: boolean;
  newEndsAt: string | null;
  createdAt: string;
}

export interface PlaceBidResponseData {
  bid: {
    id: string;
    auctionId: string;
    bidderId: string;
    bidderLabel: string;
    amountCents: number;
    triggeredExtension: boolean;
    newEndsAt: string | null;
    createdAt: string;
  };
  auction: {
    id: string;
    status: string;
    currentPriceCents: number;
    minNextBidCents: number;
    bidCount: number;
    highestBidderId: string | null;
    endsAt: string | null;
    extensionCount: number;
    hasReserve: boolean;
    reserveMet: boolean;
    version: number;
  };
}

export interface PlaceBidResult {
  replayed: boolean;
  statusCode: number;
  data: PlaceBidResponseData;
}

function hashBidPayload(auctionId: string, amountCents: number): string {
  return createHash("sha256")
    .update(JSON.stringify({ auctionId, amountCents }))
    .digest("hex");
}

export async function placeBid(params: {
  auctionId: string;
  bidder: AuthUser;
  amountCents: number;
  idempotencyKey: string;
}): Promise<PlaceBidResult> {
  // Admins cannot bid to prevent conflict of interest; non-owner sellers and buyers may bid.
  requireRole(params.bidder, ["BUYER", "SELLER"]);

  const scope = `PLACE_BID:${params.auctionId}`;
  const requestHash = hashBidPayload(params.auctionId, params.amountCents);
  const db = getDb();

  return db.transaction(async (tx) => {
    // 1. Acquire exclusive row lock on the target auction to serialize concurrent bids
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, params.auctionId))
      .for("update");

    if (!auction) {
      throw Errors.notFound("Auction not found");
    }

    // Authoritative database server timestamp
    const clockRes = await tx.execute<{ now: Date }>(sql`SELECT NOW() AS now`);
    const dbNow = clockRes.rows[0]?.now
      ? new Date(clockRes.rows[0].now)
      : new Date();

    // 2. Check idempotency key INSIDE the row lock so simultaneous duplicate retries serialize cleanly
    const [existingKey] = await tx
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, params.bidder.id),
          eq(idempotencyKeys.scope, scope),
          eq(idempotencyKeys.key, params.idempotencyKey),
        ),
      )
      .limit(1);

    if (existingKey) {
      if (existingKey.expiresAt.getTime() > dbNow.getTime()) {
        if (existingKey.requestHash !== requestHash) {
          throw Errors.unprocessable(
            "IDEMPOTENCY_KEY_CONFLICT",
            "Idempotency-Key was already used with a different bid amount",
          );
        }
        return {
          replayed: true,
          statusCode: existingKey.statusCode,
          data: existingKey.responseBody as PlaceBidResponseData,
        };
      }
      // Clean up expired key before accepting a fresh request with the same key
      await tx
        .delete(idempotencyKeys)
        .where(eq(idempotencyKeys.id, existingKey.id));
    }

    // 3. Enforce ownership, lifecycle, DB clock window, and monotonic price invariants
    if (auction.sellerId === params.bidder.id) {
      throw new AppError(
        403,
        "SELF_BID_FORBIDDEN",
        "Sellers cannot bid on their own auctions",
      );
    }

    if (auction.status !== "ACTIVE") {
      throw Errors.conflict(
        "AUCTION_NOT_ACTIVE",
        `Auction is not open for bidding (current status: ${auction.status})`,
        { status: auction.status },
      );
    }

    if (!auction.startsAt || !auction.endsAt) {
      throw Errors.conflict(
        "AUCTION_NOT_SCHEDULED",
        "Auction schedule has not been initialized",
      );
    }

    if (dbNow.getTime() < auction.startsAt.getTime()) {
      throw Errors.conflict(
        "AUCTION_NOT_STARTED",
        "Auction bidding has not started yet",
        { startsAt: auction.startsAt.toISOString() },
      );
    }

    if (dbNow.getTime() >= auction.endsAt.getTime()) {
      throw Errors.conflict(
        "AUCTION_ENDED",
        "Auction bidding window has already closed",
        { endsAt: auction.endsAt.toISOString() },
      );
    }

    if (auction.highestBidderId === params.bidder.id) {
      throw Errors.conflict(
        "ALREADY_HIGHEST_BIDDER",
        "You already hold the highest bid on this auction",
        {
          currentPriceCents: auction.currentPriceCents,
          version: auction.version,
        },
      );
    }

    const minRequiredCents =
      auction.bidCount === 0
        ? auction.startPriceCents
        : auction.currentPriceCents + auction.minIncrementCents;

    if (params.amountCents < minRequiredCents) {
      throw Errors.conflict(
        "BID_TOO_LOW",
        `Bid must be at least ${minRequiredCents} cents`,
        {
          currentPriceCents: auction.currentPriceCents,
          minNextBidCents: minRequiredCents,
          version: auction.version,
        },
      );
    }

    // 4. Anti-sniping: reset remaining window to at least antiSnipeExtendSec when within final window
    const remainingMs = auction.endsAt.getTime() - dbNow.getTime();
    const windowMs = auction.antiSnipeWindowSec * 1000;
    const extendMs = auction.antiSnipeExtendSec * 1000;

    let nextEndsAt = auction.endsAt;
    let triggeredExtension = false;
    let nextExtensionCount = auction.extensionCount;

    if (
      remainingMs <= windowMs &&
      auction.extensionCount < MAX_ANTI_SNIPE_EXTENSIONS
    ) {
      const candidateEndsAt = new Date(dbNow.getTime() + extendMs);
      if (candidateEndsAt.getTime() > auction.endsAt.getTime()) {
        nextEndsAt = candidateEndsAt;
        triggeredExtension = true;
        nextExtensionCount = auction.extensionCount + 1;
      }
    }

    // 5. Persist bid, update auction snapshot, store idempotency record, and emit transactional NOTIFY
    const [createdBid] = await tx
      .insert(bids)
      .values({
        auctionId: auction.id,
        bidderId: params.bidder.id,
        amountCents: params.amountCents,
        idempotencyKey: params.idempotencyKey,
        triggeredExtension,
        newEndsAt: triggeredExtension ? nextEndsAt : null,
        createdAt: dbNow,
      })
      .returning();

    if (!createdBid) {
      throw new Error("Failed to insert bid record");
    }

    const nextBidCount = auction.bidCount + 1;
    const nextVersion = auction.version + 1;
    const nextMinBidCents = params.amountCents + auction.minIncrementCents;
    const hasReserve = auction.reservePriceCents !== null;
    const reserveMet =
      auction.reservePriceCents === null ||
      params.amountCents >= auction.reservePriceCents;

    await tx
      .update(auctions)
      .set({
        currentPriceCents: params.amountCents,
        highestBidderId: params.bidder.id,
        highestBidId: createdBid.id,
        bidCount: nextBidCount,
        endsAt: nextEndsAt,
        extensionCount: nextExtensionCount,
        version: nextVersion,
        updatedAt: dbNow,
      })
      .where(eq(auctions.id, auction.id));

    const bidderLabel = maskDisplayName(params.bidder.displayName);

    const responseData: PlaceBidResponseData = {
      bid: {
        id: createdBid.id,
        auctionId: createdBid.auctionId,
        bidderId: createdBid.bidderId,
        bidderLabel,
        amountCents: createdBid.amountCents,
        triggeredExtension: createdBid.triggeredExtension,
        newEndsAt: createdBid.newEndsAt
          ? createdBid.newEndsAt.toISOString()
          : null,
        createdAt: createdBid.createdAt.toISOString(),
      },
      auction: {
        id: auction.id,
        status: auction.status,
        currentPriceCents: params.amountCents,
        minNextBidCents: nextMinBidCents,
        bidCount: nextBidCount,
        highestBidderId: params.bidder.id,
        endsAt: nextEndsAt.toISOString(),
        extensionCount: nextExtensionCount,
        hasReserve,
        reserveMet,
        version: nextVersion,
      },
    };

    await tx.insert(idempotencyKeys).values({
      userId: params.bidder.id,
      scope,
      key: params.idempotencyKey,
      requestHash,
      statusCode: 201,
      responseBody: responseData,
      expiresAt: new Date(dbNow.getTime() + IDEMPOTENCY_TTL_MS),
    });

    await notifyAuctionEvent(tx, {
      type: "bid_placed",
      auctionId: auction.id,
      version: nextVersion,
      status: "ACTIVE",
      currentPriceCents: params.amountCents,
      minNextBidCents: nextMinBidCents,
      bidCount: nextBidCount,
      highestBidderId: params.bidder.id,
      endsAt: nextEndsAt.toISOString(),
      extensionCount: nextExtensionCount,
      reserveMet,
      closeReason: null,
      serverTime: dbNow.toISOString(),
      bid: {
        id: createdBid.id,
        amountCents: createdBid.amountCents,
        bidderId: createdBid.bidderId,
        bidderLabel,
        triggeredExtension: createdBid.triggeredExtension,
        newEndsAt: createdBid.newEndsAt
          ? createdBid.newEndsAt.toISOString()
          : null,
        createdAt: createdBid.createdAt.toISOString(),
      },
    });

    return {
      replayed: false,
      statusCode: 201,
      data: responseData,
    };
  });
}

export async function listAuctionBids(params: {
  auctionId: string;
  viewer: AuthUser | null;
  page: number;
  pageSize: number;
}) {
  // Enforce auction existence and visibility rules
  await getAuctionDetail(params.auctionId, params.viewer);

  const db = getDb();
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        bid: bids,
        bidderName: users.displayName,
      })
      .from(bids)
      .innerJoin(users, eq(bids.bidderId, users.id))
      .where(eq(bids.auctionId, params.auctionId))
      .orderBy(desc(bids.amountCents))
      .limit(params.pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(bids)
      .where(eq(bids.auctionId, params.auctionId)),
  ]);

  const total = totalRows[0]?.total ?? 0;

  const items: PublicBidItem[] = rows.map((r) => ({
    id: r.bid.id,
    auctionId: r.bid.auctionId,
    amountCents: r.bid.amountCents,
    bidderId: r.bid.bidderId,
    bidderLabel: maskDisplayName(r.bidderName),
    isSelf: params.viewer?.id === r.bid.bidderId,
    triggeredExtension: r.bid.triggeredExtension,
    newEndsAt: r.bid.newEndsAt ? r.bid.newEndsAt.toISOString() : null,
    createdAt: r.bid.createdAt.toISOString(),
  }));

  return {
    items,
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function listBuyerBids(params: {
  user: AuthUser;
  page: number;
  pageSize: number;
}) {
  requireRole(params.user, ["BUYER", "SELLER"]);

  const db = getDb();
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        bid: bids,
        auctionTitle: auctions.title,
        auctionStatus: auctions.status,
        auctionCategory: auctions.category,
        auctionImageUrl: auctions.imageUrl,
        currentPriceCents: auctions.currentPriceCents,
        highestBidId: auctions.highestBidId,
        highestBidderId: auctions.highestBidderId,
        endsAt: auctions.endsAt,
      })
      .from(bids)
      .innerJoin(auctions, eq(bids.auctionId, auctions.id))
      .where(eq(bids.bidderId, params.user.id))
      .orderBy(desc(bids.createdAt))
      .limit(params.pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(bids)
      .where(eq(bids.bidderId, params.user.id)),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return {
    items: rows.map((r) => ({
      id: r.bid.id,
      auctionId: r.bid.auctionId,
      auctionTitle: r.auctionTitle,
      auctionStatus: r.auctionStatus,
      auctionCategory: r.auctionCategory,
      auctionImageUrl: r.auctionImageUrl,
      amountCents: r.bid.amountCents,
      currentPriceCents: r.currentPriceCents,
      isHighestBid: r.highestBidId === r.bid.id,
      isLeadingAuction: r.highestBidderId === params.user.id,
      triggeredExtension: r.bid.triggeredExtension,
      endsAt: r.endsAt ? r.endsAt.toISOString() : null,
      createdAt: r.bid.createdAt.toISOString(),
    })),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}
