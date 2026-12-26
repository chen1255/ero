import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  PUBLIC_VISIBLE_AUCTION_STATUSES,
  type AuctionCategory,
  type AuctionStatus,
  type ItemCondition,
} from "@/lib/constants";
import { canTransitionAuction } from "@/lib/state-machine";
import { assertOwner, requireRole } from "../auth/guards";
import type { AuthUser } from "../auth/session";
import { getDb } from "../db";
import {
  auctions,
  auditLogs,
  orders,
  users,
  type AuctionRecord,
} from "../db/schema";
import { Errors } from "../http/errors";
import { notifyAuctionEvent } from "../realtime/hub";

export interface SerializedAuction {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description: string;
  category: string;
  condition: string;
  imageUrl: string | null;
  status: AuctionStatus;
  startPriceCents: number;
  minIncrementCents: number;
  currentPriceCents: number;
  minNextBidCents: number;
  hasReserve: boolean;
  reserveMet: boolean;
  // Private field: only exposed to the auction owner or ADMIN
  reservePriceCents?: number | null;
  highestBidderId: string | null;
  highestBidId: string | null;
  bidCount: number;
  durationMinutes: number;
  startsAt: string | null;
  endsAt: string | null;
  originalEndsAt: string | null;
  antiSnipeWindowSec: number;
  antiSnipeExtendSec: number;
  extensionCount: number;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  closeReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function serializeAuction(
  row: AuctionRecord,
  sellerName: string,
  viewer: AuthUser | null,
): SerializedAuction {
  const canSeePrivateFields =
    viewer !== null && (viewer.role === "ADMIN" || viewer.id === row.sellerId);

  const hasReserve = row.reservePriceCents !== null;
  const reserveMet =
    row.reservePriceCents === null ||
    (row.bidCount > 0 && row.currentPriceCents >= row.reservePriceCents);

  const minNextBidCents =
    row.bidCount === 0
      ? row.startPriceCents
      : row.currentPriceCents + row.minIncrementCents;

  return {
    id: row.id,
    sellerId: row.sellerId,
    sellerName,
    title: row.title,
    description: row.description,
    category: row.category,
    condition: row.condition,
    imageUrl: row.imageUrl,
    status: row.status,
    startPriceCents: row.startPriceCents,
    minIncrementCents: row.minIncrementCents,
    currentPriceCents: row.currentPriceCents,
    minNextBidCents,
    hasReserve,
    reserveMet,
    ...(canSeePrivateFields
      ? { reservePriceCents: row.reservePriceCents }
      : {}),
    highestBidderId: row.highestBidderId,
    highestBidId: row.highestBidId,
    bidCount: row.bidCount,
    durationMinutes: row.durationMinutes,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    originalEndsAt: row.originalEndsAt ? row.originalEndsAt.toISOString() : null,
    antiSnipeWindowSec: row.antiSnipeWindowSec,
    antiSnipeExtendSec: row.antiSnipeExtendSec,
    extensionCount: row.extensionCount,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    reviewNote: canSeePrivateFields ? row.reviewNote : null,
    closeReason: row.closeReason,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPublicAuctions(params: {
  status: "ACTIVE" | "ENDED" | "SETTLED";
  category?: AuctionCategory;
  q?: string;
  sort: "ending_soon" | "newest" | "price_desc" | "price_asc";
  page: number;
  pageSize: number;
  viewer: AuthUser | null;
}) {
  const db = getDb();
  const conditions: SQL[] = [eq(auctions.status, params.status)];

  if (params.category) {
    conditions.push(eq(auctions.category, params.category));
  }
  if (params.q) {
    const pattern = `%${params.q}%`;
    const searchCond = or(
      ilike(auctions.title, pattern),
      ilike(auctions.description, pattern),
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }

  const whereClause = and(...conditions);

  const orderByClause = (() => {
    switch (params.sort) {
      case "newest":
        return desc(auctions.createdAt);
      case "price_desc":
        return desc(auctions.currentPriceCents);
      case "price_asc":
        return asc(auctions.currentPriceCents);
      case "ending_soon":
      default:
        return asc(auctions.endsAt);
    }
  })();

  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        auction: auctions,
        sellerName: users.displayName,
      })
      .from(auctions)
      .innerJoin(users, eq(auctions.sellerId, users.id))
      .where(whereClause)
      .orderBy(orderByClause, desc(auctions.createdAt))
      .limit(params.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(auctions).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return {
    items: rows.map((r) =>
      serializeAuction(r.auction, r.sellerName, params.viewer),
    ),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function getAuctionDetail(
  auctionId: string,
  viewer: AuthUser | null,
): Promise<SerializedAuction> {
  const db = getDb();
  const rows = await db
    .select({
      auction: auctions,
      sellerName: users.displayName,
    })
    .from(auctions)
    .innerJoin(users, eq(auctions.sellerId, users.id))
    .where(eq(auctions.id, auctionId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw Errors.notFound("Auction not found");
  }

  const isPublic = PUBLIC_VISIBLE_AUCTION_STATUSES.includes(row.auction.status);
  const isOwnerOrAdmin =
    viewer !== null &&
    (viewer.role === "ADMIN" || viewer.id === row.auction.sellerId);

  if (!isPublic && !isOwnerOrAdmin) {
    throw Errors.forbidden(
      "This auction is not publicly visible in its current state",
    );
  }

  return serializeAuction(row.auction, row.sellerName, viewer);
}

export async function listSellerAuctions(params: {
  seller: AuthUser;
  status?: AuctionStatus;
  page: number;
  pageSize: number;
}) {
  requireRole(params.seller, ["SELLER"]);

  const db = getDb();
  const conditions: SQL[] = [eq(auctions.sellerId, params.seller.id)];
  if (params.status) {
    conditions.push(eq(auctions.status, params.status));
  }

  const whereClause = and(...conditions);
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select()
      .from(auctions)
      .where(whereClause)
      .orderBy(desc(auctions.createdAt))
      .limit(params.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(auctions).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return {
    items: rows.map((row) =>
      serializeAuction(row, params.seller.displayName, params.seller),
    ),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function createDraftAuction(
  seller: AuthUser,
  input: {
    title: string;
    description: string;
    category: AuctionCategory;
    condition: ItemCondition;
    imageUrl: string | null;
    startPriceCents: number;
    minIncrementCents: number;
    reservePriceCents?: number | null;
    durationMinutes: number;
    antiSnipeWindowSec: number;
    antiSnipeExtendSec: number;
  },
  requestId: string,
): Promise<SerializedAuction> {
  requireRole(seller, ["SELLER"]);

  const db = getDb();
  const created = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(auctions)
      .values({
        sellerId: seller.id,
        title: input.title,
        description: input.description,
        category: input.category,
        condition: input.condition,
        imageUrl: input.imageUrl,
        status: "DRAFT",
        startPriceCents: input.startPriceCents,
        minIncrementCents: input.minIncrementCents,
        reservePriceCents: input.reservePriceCents ?? null,
        currentPriceCents: input.startPriceCents,
        durationMinutes: input.durationMinutes,
        antiSnipeWindowSec: input.antiSnipeWindowSec,
        antiSnipeExtendSec: input.antiSnipeExtendSec,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert auction draft");
    }

    await tx.insert(auditLogs).values({
      actorId: seller.id,
      actorRole: seller.role,
      entityType: "AUCTION",
      entityId: inserted.id,
      action: "AUCTION_CREATED",
      fromState: null,
      toState: "DRAFT",
      metadata: { requestId },
    });

    return inserted;
  });

  return serializeAuction(created, seller.displayName, seller);
}

export async function updateDraftAuction(
  seller: AuthUser,
  auctionId: string,
  input: {
    title?: string;
    description?: string;
    category?: AuctionCategory;
    condition?: ItemCondition;
    imageUrl?: string | null;
    startPriceCents?: number;
    minIncrementCents?: number;
    reservePriceCents?: number | null;
    durationMinutes?: number;
    antiSnipeWindowSec?: number;
    antiSnipeExtendSec?: number;
  },
): Promise<SerializedAuction> {
  requireRole(seller, ["SELLER"]);

  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for("update");

    if (!existing) {
      throw Errors.notFound("Auction not found");
    }

    assertOwner(existing.sellerId, seller, "auction");

    if (existing.status !== "DRAFT") {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Only DRAFT auctions can be edited (current status: ${existing.status})`,
      );
    }

    const nextStartPrice = input.startPriceCents ?? existing.startPriceCents;
    const nextReservePrice =
      input.reservePriceCents === undefined
        ? existing.reservePriceCents
        : input.reservePriceCents;

    if (nextReservePrice !== null && nextReservePrice < nextStartPrice) {
      throw Errors.badRequest(
        "VALIDATION_ERROR",
        "Reserve price must be greater than or equal to start price",
      );
    }

    const [saved] = await tx
      .update(auctions)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.condition !== undefined ? { condition: input.condition } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        startPriceCents: nextStartPrice,
        currentPriceCents: nextStartPrice,
        ...(input.minIncrementCents !== undefined
          ? { minIncrementCents: input.minIncrementCents }
          : {}),
        reservePriceCents: nextReservePrice,
        ...(input.durationMinutes !== undefined
          ? { durationMinutes: input.durationMinutes }
          : {}),
        ...(input.antiSnipeWindowSec !== undefined
          ? { antiSnipeWindowSec: input.antiSnipeWindowSec }
          : {}),
        ...(input.antiSnipeExtendSec !== undefined
          ? { antiSnipeExtendSec: input.antiSnipeExtendSec }
          : {}),
        version: sql`${auctions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(auctions.id, auctionId))
      .returning();

    if (!saved) {
      throw new Error("Failed to update auction draft");
    }
    return saved;
  });

  return serializeAuction(updated, seller.displayName, seller);
}

export async function submitAuctionForReview(
  seller: AuthUser,
  auctionId: string,
  requestId: string,
): Promise<SerializedAuction> {
  requireRole(seller, ["SELLER"]);

  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for("update");

    if (!existing) {
      throw Errors.notFound("Auction not found");
    }

    assertOwner(existing.sellerId, seller, "auction");

    if (
      existing.status !== "DRAFT" ||
      !canTransitionAuction(existing.status, "PENDING_REVIEW")
    ) {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Cannot submit auction for review from status ${existing.status}`,
      );
    }

    const [saved] = await tx
      .update(auctions)
      .set({
        status: "PENDING_REVIEW",
        reviewNote: null,
        version: sql`${auctions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(auctions.id, auctionId))
      .returning();

    if (!saved) {
      throw new Error("Failed to submit auction for review");
    }

    await tx.insert(auditLogs).values({
      actorId: seller.id,
      actorRole: seller.role,
      entityType: "AUCTION",
      entityId: auctionId,
      action: "AUCTION_SUBMITTED",
      fromState: existing.status,
      toState: "PENDING_REVIEW",
      metadata: { requestId },
    });

    return saved;
  });

  return serializeAuction(updated, seller.displayName, seller);
}

export async function cancelAuction(
  actor: AuthUser,
  auctionId: string,
  reason: string | undefined,
  requestId: string,
): Promise<SerializedAuction> {
  requireRole(actor, ["SELLER", "ADMIN"]);

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, auctionId))
      .for("update");

    if (!existing) {
      throw Errors.notFound("Auction not found");
    }

    if (actor.role === "SELLER") {
      assertOwner(existing.sellerId, actor, "auction");
    }

    if (!canTransitionAuction(existing.status, "CANCELLED")) {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Cannot cancel auction from terminal status ${existing.status}`,
      );
    }

    if (actor.role === "SELLER") {
      if (existing.status === "ENDED") {
        throw Errors.forbidden(
          "Ended auctions can only be cancelled by a platform admin",
        );
      }
      if (existing.status === "ACTIVE" && existing.bidCount > 0) {
        throw Errors.conflict(
          "AUCTION_HAS_BIDS",
          "Cannot cancel an active auction that already has bids",
          { bidCount: existing.bidCount },
        );
      }
    }

    if (actor.role === "ADMIN" && (!reason || reason.trim().length < 3)) {
      throw Errors.badRequest(
        "REASON_REQUIRED",
        "Platform admins must provide a cancellation reason (min 3 characters)",
      );
    }

    const closeReason =
      actor.role === "ADMIN" ? "ADMIN_CANCELLED" : "SELLER_CANCELLED";

    // Follow global lock order (auctions -> orders) if an ended auction has an associated order
    if (existing.status === "ENDED") {
      const [existingOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.auctionId, auctionId))
        .for("update");

      if (existingOrder) {
        if (existingOrder.status === "PAID") {
          throw Errors.conflict(
            "ORDER_ALREADY_PAID",
            "Cannot cancel an auction whose winning order has already been paid",
          );
        }
        if (existingOrder.status === "PENDING_PAYMENT") {
          await tx
            .update(orders)
            .set({ status: "CANCELLED", updatedAt: new Date() })
            .where(eq(orders.id, existingOrder.id));
        }
      }
    }

    const now = new Date();
    const [saved] = await tx
      .update(auctions)
      .set({
        status: "CANCELLED",
        closeReason,
        ...(actor.role === "ADMIN"
          ? {
              reviewedBy: actor.id,
              reviewedAt: now,
              reviewNote: reason?.trim() ?? null,
            }
          : {}),
        version: sql`${auctions.version} + 1`,
        updatedAt: now,
      })
      .where(eq(auctions.id, auctionId))
      .returning();

    if (!saved) {
      throw new Error("Failed to cancel auction");
    }

    await tx.insert(auditLogs).values({
      actorId: actor.id,
      actorRole: actor.role,
      entityType: "AUCTION",
      entityId: auctionId,
      action: "AUCTION_CANCELLED",
      fromState: existing.status,
      toState: "CANCELLED",
      metadata: {
        requestId,
        closeReason,
        reason: reason?.trim() ?? null,
      },
    });

    if (existing.status === "ACTIVE" || existing.status === "ENDED") {
      const minNextBidCents =
        saved.bidCount === 0
          ? saved.startPriceCents
          : saved.currentPriceCents + saved.minIncrementCents;
      await notifyAuctionEvent(tx, {
        type: "auction_cancelled",
        auctionId: saved.id,
        version: saved.version,
        status: "CANCELLED",
        currentPriceCents: saved.currentPriceCents,
        minNextBidCents,
        bidCount: saved.bidCount,
        highestBidderId: saved.highestBidderId,
        endsAt: saved.endsAt ? saved.endsAt.toISOString() : null,
        extensionCount: saved.extensionCount,
        reserveMet:
          saved.reservePriceCents === null ||
          (saved.bidCount > 0 &&
            saved.currentPriceCents >= saved.reservePriceCents),
        closeReason,
        serverTime: now.toISOString(),
      });
    }

    const [sellerRow] = await tx
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, saved.sellerId))
      .limit(1);

    return {
      auction: saved,
      sellerName: sellerRow?.displayName ?? "Unknown Seller",
    };
  });

  return serializeAuction(result.auction, result.sellerName, actor);
}
