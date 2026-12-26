import {
  clearSessionCookie,
  getRawSessionToken,
  revokeSessionByToken,
} from "@/server/auth/session";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk } from "@/server/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler(async (request, { requestId }) => {
  const rawToken = getRawSessionToken(request);
  if (rawToken) {
    await revokeSessionByToken(rawToken);
  }

  const response = jsonOk({ loggedOut: true }, { requestId });
  clearSessionCookie(response, request);
  return response;
});
