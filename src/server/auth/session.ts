import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import type { UserRole } from "@/lib/constants";
import { getDb } from "../db";
import { sessions, users } from "../db/schema";
import { getEnv } from "../env";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export async function createSession(
  userId: string,
): Promise<{ rawToken: string; expiresAt: Date }> {
  const env = getEnv();
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(
    Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  );

  const db = getDb();
  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export function getRawSessionToken(request: NextRequest): string | null {
  const env = getEnv();
  const cookie = request.cookies.get(env.SESSION_COOKIE_NAME);
  return cookie?.value?.trim() || null;
}

async function lookupUserByRawToken(rawToken: string): Promise<AuthUser | null> {
  const tokenHash = hashSessionToken(rawToken);
  const db = getDb();

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())),
    )
    .limit(1);

  const user = rows[0];
  if (!user || !user.isActive) {
    return null;
  }

  return user;
}

export async function getSessionUser(
  request: NextRequest,
): Promise<AuthUser | null> {
  const rawToken = getRawSessionToken(request);
  if (!rawToken) {
    return null;
  }
  return lookupUserByRawToken(rawToken);
}

/**
 * Reads the authenticated session user inside Server Components without triggering
 * client-side /api/auth/me 401 probes on anonymous page loads.
 */
export async function getServerSessionUser(): Promise<AuthUser | null> {
  try {
    const env = getEnv();
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(env.SESSION_COOKIE_NAME)?.value?.trim();
    if (!rawToken) {
      return null;
    }
    return lookupUserByRawToken(rawToken);
  } catch {
    return null;
  }
}

function shouldUseSecureCookie(request?: NextRequest): boolean {
  const env = getEnv();
  if (env.COOKIE_SECURE === "true") return true;
  if (env.COOKIE_SECURE === "false") return false;
  if (!request) return env.NODE_ENV === "production";

  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim() === "https";
  }
  return request.url.startsWith("https://");
}

export function attachSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date,
  request?: NextRequest,
): void {
  const env = getEnv();
  response.cookies.set(env.SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(request),
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(
  response: NextResponse,
  request?: NextRequest,
): void {
  const env = getEnv();
  response.cookies.set(env.SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(request),
    path: "/",
    maxAge: 0,
  });
}
