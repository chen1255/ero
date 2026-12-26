import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError, mapPgErrorToAppError } from "./errors";
import { logger } from "./logger";
import { jsonError } from "./response";

export interface ApiHandlerContext<
  TParams extends Record<string, string> = Record<string, string>,
> {
  requestId: string;
  params: TParams;
}

type RouteContext<TParams extends Record<string, string>> = {
  params: Promise<TParams>;
};

export function withApiHandler<
  TParams extends Record<string, string> = Record<string, string>,
>(
  handler: (
    request: NextRequest,
    ctx: ApiHandlerContext<TParams>,
  ) => Promise<NextResponse>,
) {
  return async (
    request: NextRequest,
    routeCtx: RouteContext<TParams>,
  ): Promise<NextResponse> => {
    const requestId =
      request.headers.get("x-request-id")?.trim() || `req_${randomUUID()}`;
    const startedAt = Date.now();
    const pathname = new URL(request.url).pathname;

    try {
      const params = routeCtx?.params ? await routeCtx.params : ({} as TParams);
      const response = await handler(request, { requestId, params });
      response.headers.set("X-Request-Id", requestId);

      logger.info("http_request", {
        requestId,
        method: request.method,
        path: pathname,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });

      return response;
    } catch (err) {
      let appError: AppError;

      if (err instanceof AppError) {
        appError = err;
      } else if (err instanceof ZodError) {
        appError = new AppError(
          400,
          "VALIDATION_ERROR",
          "Request validation failed",
          err.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        );
      } else {
        const mappedPg = mapPgErrorToAppError(err);
        if (mappedPg) {
          appError = mappedPg;
        } else {
          appError = new AppError(
            500,
            "INTERNAL_SERVER_ERROR",
            "An unexpected error occurred",
          );
        }
      }

      const logLevel = appError.status >= 500 ? "error" : "warn";
      logger[logLevel]("http_error", {
        requestId,
        method: request.method,
        path: pathname,
        status: appError.status,
        code: appError.code,
        durationMs: Date.now() - startedAt,
        ...(appError.status >= 500
          ? {
              errorMessage: err instanceof Error ? err.message : String(err),
              stack: err instanceof Error ? err.stack : undefined,
            }
          : {}),
      });

      return jsonError(appError, { requestId });
    }
  };
}
