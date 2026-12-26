import { paginationQuerySchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseQueryParams } from "@/server/http/response";
import { listBuyerBids } from "@/server/services/bid.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (request, { requestId }) => {
  const user = await requireAuth(request);
  const query = parseQueryParams(request.url, paginationQuerySchema);

  const result = await listBuyerBids({
    user,
    ...query,
  });

  return jsonOk(result, { requestId });
});
