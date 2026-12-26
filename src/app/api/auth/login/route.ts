import { eq } from "drizzle-orm";
import { loginSchema } from "@/lib/validation";
import { verifyPassword } from "@/server/auth/password";
import { attachSessionCookie, createSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { Errors } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseJsonBody } from "@/server/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler(async (request, { requestId }) => {
  const input = await parseJsonBody(request, loginSchema);
  const db = getDb();

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      passwordHash: users.passwordHash,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  const user = rows[0];
  if (!user) {
    throw Errors.unauthorized("Invalid email or password");
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw Errors.unauthorized("Invalid email or password");
  }

  if (!user.isActive) {
    throw Errors.forbidden("This account has been suspended");
  }

  const { rawToken, expiresAt } = await createSession(user.id);
  const response = jsonOk(
    {
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
      },
    },
    { requestId },
  );
  attachSessionCookie(response, rawToken, expiresAt, request);
  return response;
});
