import { approveAuctionSchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import {
  jsonOk,
  parseOptionalJsonBody,
  parseUuid,
} from "@/server/http/response";
import { approveAuction } from "@/server/services/review.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const input = await parseOptionalJsonBody(request, approveAuctionSchema);
    const auction = await approveAuction(user, auctionId, input, requestId);

    return jsonOk({ auction }, { requestId });
  },
);
