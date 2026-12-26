import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getEnv } from "../env";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema>;

declare global {
  var __eroPgPool: Pool | undefined;
  var __eroDrizzleDb: AppDatabase | undefined;
}

export function getPool(): Pool {
  if (!globalThis.__eroPgPool) {
    const env = getEnv();
    globalThis.__eroPgPool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return globalThis.__eroPgPool;
}

export function getDb(): AppDatabase {
  if (!globalThis.__eroDrizzleDb) {
    globalThis.__eroDrizzleDb = drizzle(getPool(), { schema });
  }
  return globalThis.__eroDrizzleDb;
}

export async function closeDbPool(): Promise<void> {
  if (globalThis.__eroPgPool) {
    await globalThis.__eroPgPool.end();
    globalThis.__eroPgPool = undefined;
    globalThis.__eroDrizzleDb = undefined;
  }
}

export { schema };
