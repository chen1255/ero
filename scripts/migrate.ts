import "dotenv/config";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { getDirectDatabaseUrl } from "../src/server/env";

async function main() {
  const migrationsFolder = path.resolve(process.cwd(), "drizzle");
  const pool = new Pool({
    connectionString: getDirectDatabaseUrl(),
    max: 1,
  });

  try {
    console.log(`[migrate] Applying SQL migrations from ${migrationsFolder}...`);
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder });
    console.log("[migrate] All migrations applied successfully.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("[migrate] Failed:", err);
  process.exit(1);
});
