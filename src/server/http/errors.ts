export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  badRequest: (code: string, message: string, details?: unknown) =>
    new AppError(400, code, message, details),
  unauthorized: (message = "Authentication required") =>
    new AppError(401, "UNAUTHORIZED", message),
  forbidden: (message = "You do not have permission to perform this action") =>
    new AppError(403, "FORBIDDEN", message),
  notFound: (message = "Resource not found") =>
    new AppError(404, "NOT_FOUND", message),
  conflict: (code: string, message: string, details?: unknown) =>
    new AppError(409, code, message, details),
  unprocessable: (code: string, message: string, details?: unknown) =>
    new AppError(422, code, message, details),
};

interface PgLikeError {
  code?: string;
  constraint?: string;
  detail?: string;
  cause?: unknown;
}

/**
 * Extracts a PostgreSQL error code even when wrapped inside Drizzle's Error.cause chain.
 */
export function extractPgError(
  err: unknown,
): { code: string; constraint?: string; detail?: string } | null {
  if (!err || typeof err !== "object") {
    return null;
  }
  const candidate = err as PgLikeError;
  if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
    return {
      code: candidate.code,
      constraint: candidate.constraint,
      detail: candidate.detail,
    };
  }
  if (candidate.cause && candidate.cause !== err) {
    return extractPgError(candidate.cause);
  }
  return null;
}

export function mapPgErrorToAppError(err: unknown): AppError | null {
  const pgErr = extractPgError(err);
  if (!pgErr) {
    return null;
  }

  switch (pgErr.code) {
    case "23505":
      return new AppError(
        409,
        "UNIQUE_CONFLICT",
        "A conflicting record already exists",
        pgErr.constraint ? { constraint: pgErr.constraint } : undefined,
      );
    case "23503":
      return new AppError(
        400,
        "FOREIGN_KEY_VIOLATION",
        "Referenced entity does not exist",
        pgErr.constraint ? { constraint: pgErr.constraint } : undefined,
      );
    case "23514":
      return new AppError(
        400,
        "CONSTRAINT_VIOLATION",
        "Operation violates database integrity constraint",
        pgErr.constraint ? { constraint: pgErr.constraint } : undefined,
      );
    case "22P02":
      return new AppError(
        400,
        "INVALID_IDENTIFIER",
        "Invalid identifier syntax",
      );
    default:
      return null;
  }
}
