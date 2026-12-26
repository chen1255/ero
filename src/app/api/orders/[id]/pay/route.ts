import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import {
  jsonOk,
  parseUuid,
  requireIdempotencyKey,
} from "@/server/http/response";
import { payOrder } from "@/server/services/order.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const orderId = parseUuid(params.id, "id");
    const idempotencyKey = requireIdempotencyKey(request);

    const result = await payOrder({
      orderId,
      buyer: user,
      idempotencyKey,
      requestId,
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
