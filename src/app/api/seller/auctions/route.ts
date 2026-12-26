import { listSellerAuctionsQuerySchema } from "@/lib/validation";
import { requireAuth } from "@/server/auth/guards";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseQueryParams } from "@/server/http/response";
import { listSellerAuctions } from "@/server/services/auction.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (request, { requestId }) => {
  const user = await requireAuth(request);
  const query = parseQueryParams(request.url, listSellerAuctionsQuerySchema);
  const result = await listSellerAuctions({
    seller: user,
    ...query,
  });

  return jsonOk(result, { requestId });
});
