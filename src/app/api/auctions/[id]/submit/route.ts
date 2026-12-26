import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseUuid } from "@/server/http/response";
import { submitAuctionForReview } from "@/server/services/auction.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const auction = await submitAuctionForReview(user, auctionId, requestId);

    return jsonOk({ auction }, { requestId });
  },
);
