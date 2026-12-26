import { updateAuctionSchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { getSessionUser } from "@/server/auth/session";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseJsonBody, parseUuid } from "@/server/http/response";
import {
  getAuctionDetail,
  updateDraftAuction,
} from "@/server/services/auction.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const auctionId = parseUuid(params.id, "id");
    const viewer = await getSessionUser(request);
    const auction = await getAuctionDetail(auctionId, viewer);

    return jsonOk({ auction }, { requestId });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const input = await parseJsonBody(request, updateAuctionSchema);
    const auction = await updateDraftAuction(user, auctionId, input);

    return jsonOk({ auction }, { requestId });
  },
);
