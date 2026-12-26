import { eq } from "drizzle-orm";
import { registerSchema } from "@/lib/validation";
import { hashPassword } from "@/server/auth/password";
import { attachSessionCookie, createSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { Errors, extractPgError } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk, parseJsonBody } from "@/server/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiHandler(async (request, { requestId }) => {
  const input = await parseJsonBody(request, registerSchema);
  const db = getDb();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (existing.length > 0) {
    throw Errors.conflict(
      "EMAIL_ALREADY_EXISTS",
      "An account with this email already exists",
    );
  }

  const passwordHash = await hashPassword(input.password);

  let createdUser:
    | {
        id: string;
        email: string;
        displayName: string;
        role: "BUYER" | "SELLER" | "ADMIN";
        createdAt: Date;
      }
    | undefined;

  try {
    const rows = await db
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        displayName: input.displayName,
        role: input.role,
      })
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        createdAt: users.createdAt,
      });
    createdUser = rows[0];
  } catch (err) {
    const pgErr = extractPgError(err);
    if (pgErr?.code === "23505") {
      throw Errors.conflict(
        "EMAIL_ALREADY_EXISTS",
        "An account with this email already exists",
      );
    }
    throw err;
  }

  if (!createdUser) {
    throw new Error("Failed to create user record");
  }

  const { rawToken, expiresAt } = await createSession(createdUser.id);
  const response = jsonOk(
    { user: createdUser },
    { status: 201, requestId },
  );
  attachSessionCookie(response, rawToken, expiresAt, request);
  return response;
});
