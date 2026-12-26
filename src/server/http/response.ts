import { NextResponse } from "next/server";
import { z, type ZodType } from "zod";
import { AppError, Errors } from "./errors";

const uuidSchema = z.string().uuid();

export function jsonOk<T>(
  data: T,
  options: {
    status?: number;
    requestId: string;
    headers?: HeadersInit;
  },
): NextResponse {
  const response = NextResponse.json(
    {
      data,
      meta: {
        requestId: options.requestId,
        serverTime: new Date().toISOString(),
      },
    },
    {
      status: options.status ?? 200,
      headers: options.headers,
    },
  );
  response.headers.set("X-Request-Id", options.requestId);
  return response;
}

export function jsonError(
  error: AppError,
  options: { requestId: string },
): NextResponse {
  const response = NextResponse.json(
    {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      meta: {
        requestId: options.requestId,
        serverTime: new Date().toISOString(),
      },
    },
    { status: error.status },
  );
  response.headers.set("X-Request-Id", options.requestId);
  return response;
}

export async function parseJsonBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw Errors.badRequest("INVALID_JSON", "Request body must be valid JSON");
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.badRequest(
      "VALIDATION_ERROR",
      "Request payload validation failed",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

export async function parseOptionalJsonBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<T> {
  const text = (await request.text()).trim();
  let raw: unknown = {};
  if (text.length > 0) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw Errors.badRequest("INVALID_JSON", "Request body must be valid JSON");
    }
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.badRequest(
      "VALIDATION_ERROR",
      "Request payload validation failed",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

export function parseQueryParams<T>(
  url: string,
  schema: ZodType<T>,
): T {
  const searchParams = new URL(url).searchParams;
  const raw: Record<string, string> = {};
  searchParams.forEach((value, key) => {
    raw[key] = value;
  });

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.badRequest(
      "VALIDATION_ERROR",
      "Query parameter validation failed",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}

export function parseUuid(value: string, label = "id"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw Errors.badRequest(
      "INVALID_UUID",
      `Parameter '${label}' must be a valid UUID`,
    );
  }
  return parsed.data;
}

export function requireIdempotencyKey(request: Request): string {
  const raw = request.headers.get("idempotency-key");
  if (!raw || raw.trim().length === 0) {
    throw Errors.badRequest(
      "MISSING_IDEMPOTENCY_KEY",
      "Header 'Idempotency-Key' is required for this operation",
    );
  }
  const trimmed = raw.trim();
  if (
    trimmed.length < 8 ||
    trimmed.length > 128 ||
    !/^[A-Za-z0-9_\-:.]+$/.test(trimmed)
  ) {
    throw Errors.badRequest(
      "INVALID_IDEMPOTENCY_KEY",
      "Header 'Idempotency-Key' must be 8-128 characters matching [A-Za-z0-9_-:.]",
    );
  }
  return trimmed;
}
