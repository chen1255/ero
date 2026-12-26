import { timingSafeEqual } from "node:crypto";
import { settleExpiredSchema } from "@/lib/validation";
import { requireAuth, requireRole } from "@/server/auth/guards";
import type { AuthUser } from "@/server/auth/session";
import { getEnv } from "@/server/env";
import { Errors } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseOptionalJsonBody } from "@/server/http/response";
import { settleExpiredAuctions } from "@/server/services/settlement.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function constantTimeMatch(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

function hasValidCronOrInternalSecret(request: Request): boolean {
  const env = getEnv();

  const internalHeader = request.headers.get("x-internal-secret")?.trim();
  if (internalHeader && constantTimeMatch(internalHeader, env.INTERNAL_CRON_SECRET)) {
    return true;
  }

  // Support Vercel Cron standard header: Authorization: Bearer <CRON_SECRET>
  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (env.CRON_SECRET && constantTimeMatch(bearer, env.CRON_SECRET)) {
      return true;
    }
    if (constantTimeMatch(bearer, env.INTERNAL_CRON_SECRET)) {
      return true;
    }
  }

  return false;
}

// Vercel Cron issues GET requests with Authorization: Bearer <CRON_SECRET>
export const GET = withApiHandler(async (request, { requestId }) => {
  if (!hasValidCronOrInternalSecret(request)) {
    throw Errors.unauthorized("Valid cron secret required");
  }

  const summary = await settleExpiredAuctions({
    actor: null,
    limit: 50,
    requestId,
  });

  return jsonOk(summary, { requestId });
});

// Admin console & internal automation scripts invoke POST
export const POST = withApiHandler(async (request, { requestId }) => {
  let actor: AuthUser | null = null;
  if (!hasValidCronOrInternalSecret(request)) {
    const user = await requireAuth(request);
    requireRole(user, ["ADMIN"]);
    actor = user;
  }

  const input = await parseOptionalJsonBody(request, settleExpiredSchema);
  const summary = await settleExpiredAuctions({
    actor,
    limit: input.limit,
    requestId,
  });

  return jsonOk(summary, { requestId });
});
