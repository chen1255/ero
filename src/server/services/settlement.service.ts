import { and, asc, eq, lte, sql, type SQL } from "drizzle-orm";
import { PAYMENT_DUE_HOURS, PLATFORM_FEE_BPS } from "@/lib/constants";
import type { AuthUser } from "../auth/session";
import { getDb } from "../db";
import { auctions, auditLogs, orders } from "../db/schema";
import { notifyAuctionEvent } from "../realtime/hub";

export interface SettlementItemResult {
  auctionId: string;
  outcome: "SOLD" | "UNSOLD" | "RESERVE_NOT_MET";
  finalStatus: "ENDED" | "CANCELLED";
  orderId: string | null;
  finalPriceCents: number | null;
}

export interface SettlementSummary {
  processedCount: number;
  soldCount: number;
  unsoldCount: number;
  results: SettlementItemResult[];
}

/**
 * Claims expired ACTIVE auctions using FOR UPDATE SKIP LOCKED so concurrent
 * sweeper invocations across multiple workers never double-settle or oversell.
 */
export async function settleExpiredAuctions(params: {
  actor: AuthUser | null;
  limit: number;
  auctionId?: string;
  requestId: string;
}): Promise<SettlementSummary> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const clockRes = await tx.execute<{ now: Date }>(sql`SELECT NOW() AS now`);
    const dbNow = clockRes.rows[0]?.now
      ? new Date(clockRes.rows[0].now)
      : new Date();

    const conditions: SQL[] = [
      eq(auctions.status, "ACTIVE"),
      lte(auctions.endsAt, dbNow),
    ];
    if (params.auctionId) {
      conditions.push(eq(auctions.id, params.auctionId));
    }

    const expiredAuctions = await tx
      .select()
      .from(auctions)
      .where(and(...conditions))
      .orderBy(asc(auctions.endsAt))
      .limit(params.limit)
      .for("update", { skipLocked: true });

    const results: SettlementItemResult[] = [];
    let soldCount = 0;
    let unsoldCount = 0;

    const actorId = params.actor?.id ?? null;
    const actorRole = params.actor?.role ?? "SYSTEM";

    for (const row of expiredAuctions) {
      const metReserve =
        row.reservePriceCents === null ||
        row.currentPriceCents >= row.reservePriceCents;
      const isSold =
        row.bidCount > 0 &&
        row.highestBidderId !== null &&
        row.highestBidId !== null &&
        metReserve;

      const nextVersion = row.version + 1;
      const minNextBidCents =
        row.bidCount === 0
          ? row.startPriceCents
          : row.currentPriceCents + row.minIncrementCents;

      if (isSold && row.highestBidderId && row.highestBidId) {
        const finalPriceCents = row.currentPriceCents;
        const platformFeeCents = Math.round(
          (finalPriceCents * PLATFORM_FEE_BPS) / 10_000,
        );
        const paymentDueAt = new Date(
          dbNow.getTime() + PAYMENT_DUE_HOURS * 60 * 60 * 1000,
        );

        await tx
          .update(auctions)
          .set({
            status: "ENDED",
            closeReason: "SOLD",
            version: nextVersion,
            updatedAt: dbNow,
          })
          .where(eq(auctions.id, row.id));

        const [createdOrder] = await tx
          .insert(orders)
          .values({
            auctionId: row.id,
            winningBidId: row.highestBidId,
            buyerId: row.highestBidderId,
            sellerId: row.sellerId,
            finalPriceCents,
            platformFeeCents,
            status: "PENDING_PAYMENT",
            paymentDueAt,
            createdAt: dbNow,
            updatedAt: dbNow,
          })
          .returning({ id: orders.id });

        if (!createdOrder) {
          throw new Error(`Failed to create order for auction ${row.id}`);
        }

        await tx.insert(auditLogs).values({
          actorId,
          actorRole,
          entityType: "AUCTION",
          entityId: row.id,
          action: "AUCTION_ENDED_SOLD",
          fromState: "ACTIVE",
          toState: "ENDED",
          metadata: {
            requestId: params.requestId,
            orderId: createdOrder.id,
            buyerId: row.highestBidderId,
            finalPriceCents,
            platformFeeCents,
          },
        });

        await notifyAuctionEvent(tx, {
          type: "auction_ended",
          auctionId: row.id,
          version: nextVersion,
          status: "ENDED",
          currentPriceCents: finalPriceCents,
          minNextBidCents,
          bidCount: row.bidCount,
          highestBidderId: row.highestBidderId,
          endsAt: row.endsAt ? row.endsAt.toISOString() : null,
          extensionCount: row.extensionCount,
          reserveMet: true,
          closeReason: "SOLD",
          serverTime: dbNow.toISOString(),
          outcome: "SOLD",
          orderId: createdOrder.id,
        });

        soldCount += 1;
        results.push({
          auctionId: row.id,
          outcome: "SOLD",
          finalStatus: "ENDED",
          orderId: createdOrder.id,
          finalPriceCents,
        });
      } else {
        const closeReason: "UNSOLD" | "RESERVE_NOT_MET" =
          row.bidCount === 0 ? "UNSOLD" : "RESERVE_NOT_MET";

        await tx
          .update(auctions)
          .set({
            status: "CANCELLED",
            closeReason,
            version: nextVersion,
            updatedAt: dbNow,
          })
          .where(eq(auctions.id, row.id));

        await tx.insert(auditLogs).values([
          {
            actorId,
            actorRole,
            entityType: "AUCTION",
            entityId: row.id,
            action: "AUCTION_ENDED_UNSOLD",
            fromState: "ACTIVE",
            toState: "ENDED",
            metadata: {
              requestId: params.requestId,
              closeReason,
              bidCount: row.bidCount,
              currentPriceCents: row.currentPriceCents,
            },
          },
          {
            actorId,
            actorRole,
            entityType: "AUCTION",
            entityId: row.id,
            action: "AUCTION_CLOSED_UNSOLD",
            fromState: "ENDED",
            toState: "CANCELLED",
            metadata: {
              requestId: params.requestId,
              closeReason,
            },
          },
        ]);

        await notifyAuctionEvent(tx, {
          type: "auction_ended",
          auctionId: row.id,
          version: nextVersion,
          status: "CANCELLED",
          currentPriceCents: row.currentPriceCents,
          minNextBidCents,
          bidCount: row.bidCount,
          highestBidderId: row.highestBidderId,
          endsAt: row.endsAt ? row.endsAt.toISOString() : null,
          extensionCount: row.extensionCount,
          reserveMet: false,
          closeReason,
          serverTime: dbNow.toISOString(),
          outcome: closeReason,
        });

        unsoldCount += 1;
        results.push({
          auctionId: row.id,
          outcome: closeReason,
          finalStatus: "CANCELLED",
          orderId: null,
          finalPriceCents: null,
        });
      }
    }

    return {
      processedCount: results.length,
      soldCount,
      unsoldCount,
      results,
    };
  });
}
