import { paginationQuerySchema, placeBidSchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { getSessionUser } from "@/server/auth/session";
import { withApiHandler } from "@/server/http/handler";
import {
  jsonOk,
  parseJsonBody,
  parseQueryParams,
  parseUuid,
  requireIdempotencyKey,
} from "@/server/http/response";
import { listAuctionBids, placeBid } from "@/server/services/bid.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const auctionId = parseUuid(params.id, "id");
    const query = parseQueryParams(request.url, paginationQuerySchema);
    const viewer = await getSessionUser(request);

    const result = await listAuctionBids({
      auctionId,
      viewer,
      ...query,
    });

    return jsonOk(result, { requestId });
  },
);

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const idempotencyKey = requireIdempotencyKey(request);
    const input = await parseJsonBody(request, placeBidSchema);

    const result = await placeBid({
      auctionId,
      bidder: user,
      amountCents: input.amountCents,
      idempotencyKey,
    });

    return jsonOk(result.data, {
      status: result.statusCode,
      requestId,
      headers: result.replayed
        ? { "X-Idempotent-Replayed": "true" }
        : undefined,
    });
  },
);
