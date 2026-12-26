import type { NextRequest } from "next/server";
import type { UserRole } from "@/lib/constants";
import { Errors } from "../http/errors";
import { getSessionUser, type AuthUser } from "./session";

export async function requireAuth(request: NextRequest): Promise<AuthUser> {
  const user = await getSessionUser(request);
  if (!user) {
    throw Errors.unauthorized("Please sign in to access this resource");
  }
  return user;
}

export function requireRole(
  user: AuthUser,
  allowedRoles: readonly UserRole[],
): void {
  if (!allowedRoles.includes(user.role)) {
    throw Errors.forbidden(
      `Action requires one of roles: ${allowedRoles.join(", ")}`,
    );
  }
}

export function assertOwner(
  ownerId: string,
  user: AuthUser,
  resourceLabel = "resource",
): void {
  if (ownerId !== user.id) {
    throw Errors.forbidden(`You do not own this ${resourceLabel}`);
  }
}
