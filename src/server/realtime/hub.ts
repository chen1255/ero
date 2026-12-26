import { sql } from "drizzle-orm";
import { Client } from "pg";
import type { AuctionStatus } from "@/lib/constants";
import type { AppDatabase } from "../db";
import { getDirectDatabaseUrl } from "../env";
import { logger } from "../http/logger";

export const AUCTION_EVENTS_CHANNEL = "auction_events";

export type AuctionRealtimeEventType =
  | "bid_placed"
  | "auction_ended"
  | "auction_settled"
  | "auction_cancelled";

export interface AuctionRealtimeBidPayload {
  id: string;
  amountCents: number;
  bidderId: string;
  bidderLabel: string;
  triggeredExtension: boolean;
  newEndsAt: string | null;
  createdAt: string;
}

export interface AuctionRealtimeEvent {
  type: AuctionRealtimeEventType;
  auctionId: string;
  version: number;
  status: AuctionStatus;
  currentPriceCents: number;
  minNextBidCents: number;
  bidCount: number;
  highestBidderId: string | null;
  endsAt: string | null;
  extensionCount: number;
  reserveMet: boolean;
  closeReason: string | null;
  serverTime: string;
  bid?: AuctionRealtimeBidPayload;
  outcome?: string;
  orderId?: string;
}

type TransactionExecutor = Pick<AppDatabase, "execute">;

/**
 * Emits a PostgreSQL NOTIFY inside the active transaction so the event is
 * guaranteed to be delivered if and only if the transaction commits.
 */
export async function notifyAuctionEvent(
  tx: TransactionExecutor,
  event: AuctionRealtimeEvent,
): Promise<void> {
  const payload = JSON.stringify(event);
  await tx.execute(
    sql`SELECT pg_notify(${AUCTION_EVENTS_CHANNEL}, ${payload})`,
  );
}

type EventListener = (event: AuctionRealtimeEvent) => void;

class AuctionRealtimeHub {
  private client: Client | null = null;
  private connectPromise: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private readonly subscribers = new Map<string, Set<EventListener>>();

  async ensureConnected(): Promise<void> {
    if (this.client) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = this.connectInternal().finally(() => {
      this.connectPromise = null;
    });
    return this.connectPromise;
  }

  private async connectInternal(): Promise<void> {
    const client = new Client({
      connectionString: getDirectDatabaseUrl(),
      application_name: "ero_realtime_listener",
    });

    client.on("notification", (msg) => {
      if (msg.channel !== AUCTION_EVENTS_CHANNEL || !msg.payload) {
        return;
      }
      try {
        const parsed = JSON.parse(msg.payload) as AuctionRealtimeEvent;
        this.dispatch(parsed);
      } catch (err) {
        logger.error("realtime_payload_parse_error", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });

    client.on("error", (err) => {
      logger.error("realtime_pg_listener_error", {
        error: err.message,
      });
      this.handleDisconnect(client);
    });

    client.on("end", () => {
      this.handleDisconnect(client);
    });

    try {
      await client.connect();
      await client.query(`LISTEN ${AUCTION_EVENTS_CHANNEL}`);
      this.client = client;
      this.reconnectAttempts = 0;
      logger.info("realtime_pg_listener_connected", {
        channel: AUCTION_EVENTS_CHANNEL,
      });
    } catch (err) {
      try {
        await client.end();
      } catch {
        // Ignore cleanup errors on failed initial connect
      }
      throw err;
    }
  }

  private handleDisconnect(disconnectedClient: Client): void {
    if (this.client !== disconnectedClient) {
      return;
    }
    this.client = null;

    if (this.subscribers.size === 0 || this.reconnectTimer) {
      return;
    }

    const delayMs = Math.min(500 * 2 ** this.reconnectAttempts, 10_000);
    this.reconnectAttempts += 1;

    logger.warn("realtime_pg_listener_reconnecting", {
      delayMs,
      attempt: this.reconnectAttempts,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected().catch((err) => {
        logger.error("realtime_pg_reconnect_failed", {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, delayMs);
  }

  private dispatch(event: AuctionRealtimeEvent): void {
    const listeners = this.subscribers.get(event.auctionId);
    if (!listeners || listeners.size === 0) {
      return;
    }
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (err) {
        logger.warn("realtime_subscriber_dispatch_error", {
          auctionId: event.auctionId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  subscribe(auctionId: string, listener: EventListener): () => void {
    let set = this.subscribers.get(auctionId);
    if (!set) {
      set = new Set();
      this.subscribers.set(auctionId, set);
    }
    set.add(listener);

    return () => {
      const current = this.subscribers.get(auctionId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.subscribers.delete(auctionId);
      }
    };
  }

  getSubscriberCount(auctionId?: string): number {
    if (auctionId) {
      return this.subscribers.get(auctionId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.subscribers.values()) {
      total += set.size;
    }
    return total;
  }
}

declare global {
  var __eroRealtimeHub: AuctionRealtimeHub | undefined;
}

export function getRealtimeHub(): AuctionRealtimeHub {
  if (!globalThis.__eroRealtimeHub) {
    globalThis.__eroRealtimeHub = new AuctionRealtimeHub();
  }
  return globalThis.__eroRealtimeHub;
}
