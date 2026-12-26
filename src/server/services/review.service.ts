import { and, asc, count, desc, eq, sql, type SQL } from "drizzle-orm";
import type { AuctionStatus } from "@/lib/constants";
import { canTransitionAuction } from "@/lib/state-machine";
import { requireRole } from "../auth/guards";
import type { AuthUser } from "../auth/session";
import { getDb } from "../db";
import { auctions, auditLogs, users } from "../db/schema";
import { Errors } from "../http/errors";
import { serializeAuction, type SerializedAuction } from "./auction.service";

export async function listAdminAuctions(params: {
  admin: AuthUser;
  status?: AuctionStatus;
  page: number;
  pageSize: number;
}) {
  requireRole(params.admin, ["ADMIN"]);

  const db = getDb();
  const conditions: SQL[] = [];
  if (params.status) {
    conditions.push(eq(auctions.status, params.status));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (params.page - 1) * params.pageSize;

  // FIFO ordering when viewing the PENDING_REVIEW moderation queue
  const orderByClause =
    params.status === "PENDING_REVIEW"
      ? asc(auctions.createdAt)
      : desc(auctions.createdAt);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        auction: auctions,
        sellerName: users.displayName,
      })
      .from(auctions)
      .innerJoin(users, eq(auctions.sellerId, users.id))
      .where(whereClause)
      .orderBy(orderByClause)
      .limit(params.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(auctions).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return {
    items: rows.map((r) =>
      serializeAuction(r.auction, r.sellerName, params.admin),
    ),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

export async function approveAuction(
  admin: AuthUser,
  auctionId: string,
  input: { startsAt?: string; note?: string },
  requestId: string,
): Promise<SerializedAuction> {
  requireRole(admin, ["ADMIN"]);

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

    if (
      existing.status !== "PENDING_REVIEW" ||
      !canTransitionAuction(existing.status, "ACTIVE")
    ) {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Only PENDING_REVIEW auctions can be approved (current status: ${existing.status})`,
      );
    }

    // Use database NOW() as authoritative clock reference
    const clockResult = await tx.execute<{ now: Date }>(
      sql`SELECT NOW() AS now`,
    );
    const dbNow = clockResult.rows[0]?.now
      ? new Date(clockResult.rows[0].now)
      : new Date();

    let startsAt = dbNow;
    if (input.startsAt) {
      const requested = new Date(input.startsAt);
      if (Number.isNaN(requested.getTime())) {
        throw Errors.badRequest("INVALID_STARTS_AT", "Invalid startsAt date");
      }
      // Reject start times significantly in the past
      if (requested.getTime() < dbNow.getTime() - 60_000) {
        throw Errors.badRequest(
          "INVALID_STARTS_AT",
          "startsAt cannot be in the past",
        );
      }
      startsAt = requested;
    }

    const endsAt = new Date(
      startsAt.getTime() + existing.durationMinutes * 60_000,
    );

    const [saved] = await tx
      .update(auctions)
      .set({
        status: "ACTIVE",
        startsAt,
        endsAt,
        originalEndsAt: endsAt,
        reviewedBy: admin.id,
        reviewedAt: dbNow,
        reviewNote: input.note?.trim() || null,
        version: sql`${auctions.version} + 1`,
        updatedAt: dbNow,
      })
      .where(eq(auctions.id, auctionId))
      .returning();

    if (!saved) {
      throw new Error("Failed to approve auction");
    }

    await tx.insert(auditLogs).values({
      actorId: admin.id,
      actorRole: admin.role,
      entityType: "AUCTION",
      entityId: auctionId,
      action: "AUCTION_APPROVED",
      fromState: existing.status,
      toState: "ACTIVE",
      metadata: {
        requestId,
        note: input.note?.trim() || null,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
      },
    });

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

  return serializeAuction(result.auction, result.sellerName, admin);
}

export async function rejectAuction(
  admin: AuthUser,
  auctionId: string,
  input: { mode: "RETURN_TO_DRAFT" | "CANCEL"; reason: string },
  requestId: string,
): Promise<SerializedAuction> {
  requireRole(admin, ["ADMIN"]);

  const targetStatus: AuctionStatus =
    input.mode === "RETURN_TO_DRAFT" ? "DRAFT" : "CANCELLED";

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

    if (
      existing.status !== "PENDING_REVIEW" ||
      !canTransitionAuction(existing.status, targetStatus)
    ) {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Only PENDING_REVIEW auctions can be rejected (current status: ${existing.status})`,
      );
    }

    const now = new Date();
    const [saved] = await tx
      .update(auctions)
      .set({
        status: targetStatus,
        reviewedBy: admin.id,
        reviewedAt: now,
        reviewNote: input.reason.trim(),
        ...(targetStatus === "CANCELLED"
          ? { closeReason: "ADMIN_REJECTED" }
          : {}),
        version: sql`${auctions.version} + 1`,
        updatedAt: now,
      })
      .where(eq(auctions.id, auctionId))
      .returning();

    if (!saved) {
      throw new Error("Failed to reject auction");
    }

    await tx.insert(auditLogs).values({
      actorId: admin.id,
      actorRole: admin.role,
      entityType: "AUCTION",
      entityId: auctionId,
      action:
        targetStatus === "DRAFT"
          ? "AUCTION_RETURNED_TO_DRAFT"
          : "AUCTION_REJECTED_CANCELLED",
      fromState: existing.status,
      toState: targetStatus,
      metadata: {
        requestId,
        mode: input.mode,
        reason: input.reason.trim(),
      },
    });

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

  return serializeAuction(result.auction, result.sellerName, admin);
}

export async function listAuditLogs(params: {
  admin: AuthUser;
  entityType?: "AUCTION" | "ORDER" | "USER";
  entityId?: string;
  page: number;
  pageSize: number;
}) {
  requireRole(params.admin, ["ADMIN"]);

  const db = getDb();
  const conditions: SQL[] = [];
  if (params.entityType) {
    conditions.push(eq(auditLogs.entityType, params.entityType));
  }
  if (params.entityId) {
    conditions.push(eq(auditLogs.entityId, params.entityId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        log: auditLogs,
        actorName: users.displayName,
        actorEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(params.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(auditLogs).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return {
    items: rows.map((r) => ({
      id: r.log.id,
      actorId: r.log.actorId,
      actorRole: r.log.actorRole,
      actorName: r.actorName ?? "System",
      actorEmail: r.actorEmail ?? null,
      entityType: r.log.entityType,
      entityId: r.log.entityId,
      action: r.log.action,
      fromState: r.log.fromState,
      toState: r.log.toState,
      metadata: r.log.metadata,
      createdAt: r.log.createdAt.toISOString(),
    })),
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}
