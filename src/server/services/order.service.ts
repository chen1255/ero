import { createHash } from "node:crypto";
import { and, count, desc, eq, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { assertOwner, requireRole } from "../auth/guards";
import type { AuthUser } from "../auth/session";
import { getDb } from "../db";
import { auctions, auditLogs, idempotencyKeys, orders, users } from "../db/schema";
import { Errors } from "../http/errors";
import { notifyAuctionEvent } from "../realtime/hub";

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface SerializedOrder {
  id: string;
  auctionId: string;
  auctionTitle: string;
  auctionCategory: string;
  auctionImageUrl: string | null;
  auctionStatus: string;
  winningBidId: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  finalPriceCents: number;
  platformFeeCents: number;
  sellerPayoutCents: number;
  status: string;
  paymentDueAt: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listOrders(params: {
  user: AuthUser;
  page: number;
  pageSize: number;
}) {
  const db = getDb();
  const buyerUsers = alias(users, "buyer_users");
  const sellerUsers = alias(users, "seller_users");

  const conditions: SQL[] = [];
  if (params.user.role === "BUYER") {
    conditions.push(eq(orders.buyerId, params.user.id));
  } else if (params.user.role === "SELLER") {
    conditions.push(
      sql`(${orders.sellerId} = ${params.user.id} OR ${orders.buyerId} = ${params.user.id})`,
    );
  }
  // ADMIN views all orders

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (params.page - 1) * params.pageSize;

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        order: orders,
        auctionTitle: auctions.title,
        auctionCategory: auctions.category,
        auctionImageUrl: auctions.imageUrl,
        auctionStatus: auctions.status,
        buyerName: buyerUsers.displayName,
        sellerName: sellerUsers.displayName,
      })
      .from(orders)
      .innerJoin(auctions, eq(orders.auctionId, auctions.id))
      .innerJoin(buyerUsers, eq(orders.buyerId, buyerUsers.id))
      .innerJoin(sellerUsers, eq(orders.sellerId, sellerUsers.id))
      .where(whereClause)
      .orderBy(desc(orders.createdAt))
      .limit(params.pageSize)
      .offset(offset),
    db.select({ total: count() }).from(orders).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  const items: SerializedOrder[] = rows.map((r) => ({
    id: r.order.id,
    auctionId: r.order.auctionId,
    auctionTitle: r.auctionTitle,
    auctionCategory: r.auctionCategory,
    auctionImageUrl: r.auctionImageUrl,
    auctionStatus: r.auctionStatus,
    winningBidId: r.order.winningBidId,
    buyerId: r.order.buyerId,
    buyerName: r.buyerName,
    sellerId: r.order.sellerId,
    sellerName: r.sellerName,
    finalPriceCents: r.order.finalPriceCents,
    platformFeeCents: r.order.platformFeeCents,
    sellerPayoutCents: r.order.finalPriceCents - r.order.platformFeeCents,
    status: r.order.status,
    paymentDueAt: r.order.paymentDueAt.toISOString(),
    paidAt: r.order.paidAt ? r.order.paidAt.toISOString() : null,
    createdAt: r.order.createdAt.toISOString(),
    updatedAt: r.order.updatedAt.toISOString(),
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

export interface PayOrderResponseData {
  order: {
    id: string;
    auctionId: string;
    status: "PAID";
    finalPriceCents: number;
    platformFeeCents: number;
    paidAt: string;
  };
  auction: {
    id: string;
    status: "SETTLED";
    version: number;
  };
}

export async function payOrder(params: {
  orderId: string;
  buyer: AuthUser;
  idempotencyKey: string;
  requestId: string;
}): Promise<{ replayed: boolean; statusCode: number; data: PayOrderResponseData }> {
  requireRole(params.buyer, ["BUYER", "SELLER"]);

  const db = getDb();

  // Read auctionId first so we always acquire locks in global order: auctions -> orders (deadlock-free)
  const [lookup] = await db
    .select({ id: orders.id, auctionId: orders.auctionId })
    .from(orders)
    .where(eq(orders.id, params.orderId))
    .limit(1);

  if (!lookup) {
    throw Errors.notFound("Order not found");
  }

  const scope = `PAY_ORDER:${params.orderId}`;
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ orderId: params.orderId }))
    .digest("hex");

  return db.transaction(async (tx) => {
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(eq(auctions.id, lookup.auctionId))
      .for("update");

    if (!auction) {
      throw Errors.notFound("Associated auction not found");
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, params.orderId))
      .for("update");

    if (!order) {
      throw Errors.notFound("Order not found");
    }

    const clockRes = await tx.execute<{ now: Date }>(sql`SELECT NOW() AS now`);
    const dbNow = clockRes.rows[0]?.now
      ? new Date(clockRes.rows[0].now)
      : new Date();

    // Enforce buyer ownership before replaying or mutating
    assertOwner(order.buyerId, params.buyer, "order");

    const [existingKey] = await tx
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, params.buyer.id),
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
            "Idempotency-Key conflict",
          );
        }
        return {
          replayed: true,
          statusCode: existingKey.statusCode,
          data: existingKey.responseBody as PayOrderResponseData,
        };
      }
      await tx
        .delete(idempotencyKeys)
        .where(eq(idempotencyKeys.id, existingKey.id));
    }

    if (order.status !== "PENDING_PAYMENT") {
      throw Errors.conflict(
        "ORDER_NOT_PAYABLE",
        `Order cannot be paid from status ${order.status}`,
        { orderStatus: order.status },
      );
    }

    if (auction.status !== "ENDED") {
      throw Errors.conflict(
        "INVALID_STATE_TRANSITION",
        `Auction cannot be settled from status ${auction.status}`,
        { auctionStatus: auction.status },
      );
    }

    const nextVersion = auction.version + 1;

    await tx
      .update(orders)
      .set({
        status: "PAID",
        paidAt: dbNow,
        updatedAt: dbNow,
      })
      .where(eq(orders.id, order.id));

    await tx
      .update(auctions)
      .set({
        status: "SETTLED",
        version: nextVersion,
        updatedAt: dbNow,
      })
      .where(eq(auctions.id, auction.id));

    await tx.insert(auditLogs).values({
      actorId: params.buyer.id,
      actorRole: params.buyer.role,
      entityType: "ORDER",
      entityId: order.id,
      action: "ORDER_PAID",
      fromState: "ENDED",
      toState: "SETTLED",
      metadata: {
        requestId: params.requestId,
        auctionId: auction.id,
        finalPriceCents: order.finalPriceCents,
        platformFeeCents: order.platformFeeCents,
      },
    });

    const responseData: PayOrderResponseData = {
      order: {
        id: order.id,
        auctionId: order.auctionId,
        status: "PAID",
        finalPriceCents: order.finalPriceCents,
        platformFeeCents: order.platformFeeCents,
        paidAt: dbNow.toISOString(),
      },
      auction: {
        id: auction.id,
        status: "SETTLED",
        version: nextVersion,
      },
    };

    await tx.insert(idempotencyKeys).values({
      userId: params.buyer.id,
      scope,
      key: params.idempotencyKey,
      requestHash,
      statusCode: 200,
      responseBody: responseData,
      expiresAt: new Date(dbNow.getTime() + IDEMPOTENCY_TTL_MS),
    });

    const minNextBidCents =
      auction.bidCount === 0
        ? auction.startPriceCents
        : auction.currentPriceCents + auction.minIncrementCents;

    await notifyAuctionEvent(tx, {
      type: "auction_settled",
      auctionId: auction.id,
      version: nextVersion,
      status: "SETTLED",
      currentPriceCents: auction.currentPriceCents,
      minNextBidCents,
      bidCount: auction.bidCount,
      highestBidderId: auction.highestBidderId,
      endsAt: auction.endsAt ? auction.endsAt.toISOString() : null,
      extensionCount: auction.extensionCount,
      reserveMet: true,
      closeReason: auction.closeReason,
      serverTime: dbNow.toISOString(),
      orderId: order.id,
    });

    return {
      replayed: false,
      statusCode: 200,
      data: responseData,
    };
  });
}
