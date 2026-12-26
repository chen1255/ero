import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/auth/session";
import { withApiHandler } from "@/server/http/handler";
import { parseUuid } from "@/server/http/response";
import {
  getRealtimeHub,
  type AuctionRealtimeEvent,
} from "@/server/realtime/hub";
import { getAuctionDetail } from "@/server/services/auction.service";
import { listAuctionBids } from "@/server/services/bid.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEARTBEAT_INTERVAL_MS = 15_000;

function formatSseFrame(
  eventName: string,
  data: unknown,
  id?: string | number,
): string {
  const lines: string[] = [];
  if (id !== undefined) {
    lines.push(`id: ${id}`);
  }
  lines.push(`event: ${eventName}`);
  lines.push(`data: ${JSON.stringify(data)}`);
  return `${lines.join("\n")}\n\n`;
}

export const GET = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const auctionId = parseUuid(params.id, "id");
    const viewer = await getSessionUser(request);

    // Enforce visibility before opening an SSE stream (blocks non-owners from DRAFT/PENDING_REVIEW)
    await getAuctionDetail(auctionId, viewer);

    const hub = getRealtimeHub();
    await hub.ensureConnected();

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let snapshotVersion = 0;
        let snapshotSent = false;
        const bufferedEvents: AuctionRealtimeEvent[] = [];

        const safeEnqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            doCleanup();
          }
        };

        const emitRealtimeEvent = (event: AuctionRealtimeEvent) => {
          if (event.version <= snapshotVersion) {
            return;
          }
          const payload = {
            ...event,
            ...(event.bid
              ? {
                  bid: {
                    ...event.bid,
                    isSelf: viewer?.id === event.bid.bidderId,
                  },
                }
              : {}),
          };
          safeEnqueue(formatSseFrame(event.type, payload, event.version));
        };

        // Subscribe BEFORE loading snapshot so no concurrent committed bid falls in the gap
        const unsubscribe = hub.subscribe(auctionId, (event) => {
          if (!snapshotSent) {
            bufferedEvents.push(event);
            return;
          }
          emitRealtimeEvent(event);
        });

        const heartbeatTimer = setInterval(() => {
          safeEnqueue(`: keep-alive ${new Date().toISOString()}\n\n`);
        }, HEARTBEAT_INTERVAL_MS);

        const doCleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeatTimer);
          unsubscribe();
          request.signal.removeEventListener("abort", doCleanup);
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        };

        cleanup = doCleanup;
        request.signal.addEventListener("abort", doCleanup);

        try {
          const [auction, recentBids] = await Promise.all([
            getAuctionDetail(auctionId, viewer),
            listAuctionBids({ auctionId, viewer, page: 1, pageSize: 15 }),
          ]);

          snapshotVersion = auction.version;
          safeEnqueue(
            formatSseFrame(
              "snapshot",
              {
                auction,
                recentBids: recentBids.items,
                serverTime: new Date().toISOString(),
              },
              auction.version,
            ),
          );
          snapshotSent = true;

          // Flush any events that arrived while snapshot was being loaded
          bufferedEvents.sort((a, b) => a.version - b.version);
          for (const queued of bufferedEvents) {
            emitRealtimeEvent(queued);
          }
          bufferedEvents.length = 0;
        } catch {
          doCleanup();
        }
      },
      cancel() {
        cleanup?.();
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Request-Id": requestId,
      },
    });
  },
);
