import { z } from "zod";

const pgUrlSchema = z
  .string()
  .min(1)
  .refine(
    (val) => val.startsWith("postgres://") || val.startsWith("postgresql://"),
    "Must be a valid PostgreSQL connection string",
  );

const optionalPgUrlSchema = z
  .string()
  .optional()
  .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined))
  .pipe(pgUrlSchema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: pgUrlSchema,
  // Optional non-pooled direct connection for LISTEN/NOTIFY & migrations on Neon/Supabase
  DATABASE_DIRECT_URL: optionalPgUrlSchema,
  SESSION_COOKIE_NAME: z.string().min(1).default("ero_session"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  COOKIE_SECURE: z.enum(["auto", "true", "false"]).default("auto"),
  INTERNAL_CRON_SECRET: z
    .string()
    .min(8)
    .default("dev_local_cron_secret_change_me"),
  // Optional Vercel Cron Authorization: Bearer <CRON_SECRET>
  CRON_SECRET: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

/**
 * Returns the direct (session-mode) PostgreSQL URL for LISTEN/NOTIFY and DDL migrations,
 * falling back to DATABASE_URL when not split across a transaction pooler.
 */
export function getDirectDatabaseUrl(): string {
  const env = getEnv();
  return env.DATABASE_DIRECT_URL ?? env.DATABASE_URL;
}
