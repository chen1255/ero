import { sql } from "drizzle-orm";
import { getDb } from "@/server/db";
import { AppError } from "@/server/http/errors";
import { withApiHandler } from "@/server/http/handler";
import { jsonOk } from "@/server/http/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (_request, { requestId }) => {
  const startedAt = Date.now();
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
  } catch {
    throw new AppError(
      503,
      "DATABASE_UNAVAILABLE",
      "Database health check failed",
    );
  }

  return jsonOk(
    {
      status: "ok",
      database: "connected",
      dbLatencyMs: Date.now() - startedAt,
    },
    { requestId },
  );
});
