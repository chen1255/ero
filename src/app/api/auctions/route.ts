import {
  createAuctionSchema,
  listPublicAuctionsQuerySchema,
} from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { getSessionUser } from "@/server/auth/session";
import { withApiHandler } from "@/server/http/handler";
import {
  jsonOk,
  parseJsonBody,
  parseQueryParams,
} from "@/server/http/response";
import {
  createDraftAuction,
  listPublicAuctions,
} from "@/server/services/auction.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (request, { requestId }) => {
  const query = parseQueryParams(request.url, listPublicAuctionsQuerySchema);
  const viewer = await getSessionUser(request);

  const result = await listPublicAuctions({
    ...query,
    viewer,
  });

  return jsonOk(result, { requestId });
});

export const POST = withApiHandler(async (request, { requestId }) => {
  const user = await requireAuth(request);
  const input = await parseJsonBody(request, createAuctionSchema);

  const auction = await createDraftAuction(user, input, requestId);
  return jsonOk({ auction }, { status: 201, requestId });
});
