import { rejectAuctionSchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseJsonBody, parseUuid } from "@/server/http/response";
import { rejectAuction } from "@/server/services/review.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const input = await parseJsonBody(request, rejectAuctionSchema);
    const auction = await rejectAuction(user, auctionId, input, requestId);

    return jsonOk({ auction }, { requestId });
  },
);
