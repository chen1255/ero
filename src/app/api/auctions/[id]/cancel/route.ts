import { cancelAuctionSchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import {
  jsonOk,
  parseOptionalJsonBody,
  parseUuid,
} from "@/server/http/response";
import { cancelAuction } from "@/server/services/auction.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ id: string }>(
  async (request, { requestId, params }) => {
    const user = await requireAuth(request);
    const auctionId = parseUuid(params.id, "id");
    const input = await parseOptionalJsonBody(request, cancelAuctionSchema);
    const auction = await cancelAuction(
      user,
      auctionId,
      input.reason,
      requestId,
    );

    return jsonOk({ auction }, { requestId });
  },
);
