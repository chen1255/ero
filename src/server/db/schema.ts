import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["BUYER", "SELLER", "ADMIN"]);

export const auctionStatusEnum = pgEnum("auction_status", [
  "DRAFT",
  "PENDING_REVIEW",
  "ACTIVE",
  "ENDED",
  "SETTLED",
  "CANCELLED",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "PENDING_PAYMENT",
  "PAID",
  "CANCELLED",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 100 }).notNull(),
    role: userRoleEnum("role").notNull().default("BUYER"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("uq_users_email").on(table.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_sessions_token_hash").on(table.tokenHash),
    index("idx_sessions_user_id").on(table.userId),
    index("idx_sessions_expires_at").on(table.expiresAt),
  ],
);

export const auctions = pgTable(
  "auctions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sellerId: uuid("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description").notNull(),
    category: varchar("category", { length: 64 }).notNull(),
    condition: varchar("condition", { length: 32 }).notNull(),
    imageUrl: text("image_url"),
    status: auctionStatusEnum("status").notNull().default("DRAFT"),
    startPriceCents: bigint("start_price_cents", { mode: "number" }).notNull(),
    minIncrementCents: bigint("min_increment_cents", {
      mode: "number",
    }).notNull(),
    reservePriceCents: bigint("reserve_price_cents", { mode: "number" }),
    currentPriceCents: bigint("current_price_cents", {
      mode: "number",
    }).notNull(),
    highestBidderId: uuid("highest_bidder_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    // Stored without cyclic FK to bids to keep DDL/migrations acyclic; enforced transactionally
    highestBidId: uuid("highest_bid_id"),
    bidCount: integer("bid_count").notNull().default(0),
    durationMinutes: integer("duration_minutes").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    originalEndsAt: timestamp("original_ends_at", { withTimezone: true }),
    antiSnipeWindowSec: integer("anti_snipe_window_sec").notNull().default(30),
    antiSnipeExtendSec: integer("anti_snipe_extend_sec").notNull().default(30),
    extensionCount: integer("extension_count").notNull().default(0),
    reviewedBy: uuid("reviewed_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    closeReason: varchar("close_reason", { length: 64 }),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("chk_auctions_start_price_pos", sql`${table.startPriceCents} > 0`),
    check(
      "chk_auctions_min_increment_pos",
      sql`${table.minIncrementCents} > 0`,
    ),
    check(
      "chk_auctions_reserve_gte_start",
      sql`${table.reservePriceCents} IS NULL OR ${table.reservePriceCents} >= ${table.startPriceCents}`,
    ),
    check(
      "chk_auctions_current_gte_start",
      sql`${table.currentPriceCents} >= ${table.startPriceCents}`,
    ),
    check("chk_auctions_bid_count_nonneg", sql`${table.bidCount} >= 0`),
    check(
      "chk_auctions_duration_range",
      sql`${table.durationMinutes} >= 1 AND ${table.durationMinutes} <= 43200`,
    ),
    check(
      "chk_auctions_extension_nonneg",
      sql`${table.extensionCount} >= 0`,
    ),
    check(
      "chk_auctions_time_window",
      sql`${table.endsAt} IS NULL OR ${table.startsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
    ),
    check(
      "chk_auctions_bidder_consistency",
      sql`(${table.bidCount} = 0 AND ${table.highestBidderId} IS NULL) OR (${table.bidCount} > 0 AND ${table.highestBidderId} IS NOT NULL)`,
    ),
    index("idx_auctions_status_ends_at").on(table.status, table.endsAt),
    index("idx_auctions_status_category_ends_at").on(
      table.status,
      table.category,
      table.endsAt,
    ),
    index("idx_auctions_seller_status_created").on(
      table.sellerId,
      table.status,
      table.createdAt.desc(),
    ),
    index("idx_auctions_pending_review")
      .on(table.createdAt)
      .where(sql`${table.status} = 'PENDING_REVIEW'`),
  ],
);

export const bids = pgTable(
  "bids",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auctionId: uuid("auction_id")
      .notNull()
      .references(() => auctions.id, { onDelete: "restrict" }),
    bidderId: uuid("bidder_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    triggeredExtension: boolean("triggered_extension").notNull().default(false),
    newEndsAt: timestamp("new_ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("chk_bids_amount_pos", sql`${table.amountCents} > 0`),
    uniqueIndex("uq_bids_auction_amount").on(
      table.auctionId,
      table.amountCents,
    ),
    index("idx_bids_auction_amount_desc").on(
      table.auctionId,
      table.amountCents.desc(),
    ),
    index("idx_bids_bidder_created_desc").on(
      table.bidderId,
      table.createdAt.desc(),
    ),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: varchar("scope", { length: 96 }).notNull(),
    key: varchar("key", { length: 128 }).notNull(),
    requestHash: char("request_hash", { length: 64 }).notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("uq_idempotency_user_scope_key").on(
      table.userId,
      table.scope,
      table.key,
    ),
    index("idx_idempotency_expires_at").on(table.expiresAt),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    auctionId: uuid("auction_id")
      .notNull()
      .references(() => auctions.id, { onDelete: "restrict" }),
    winningBidId: uuid("winning_bid_id")
      .notNull()
      .references(() => bids.id, { onDelete: "restrict" }),
    buyerId: uuid("buyer_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    sellerId: uuid("seller_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    finalPriceCents: bigint("final_price_cents", { mode: "number" }).notNull(),
    platformFeeCents: bigint("platform_fee_cents", {
      mode: "number",
    }).notNull(),
    status: orderStatusEnum("status").notNull().default("PENDING_PAYMENT"),
    paymentDueAt: timestamp("payment_due_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("chk_orders_final_price_pos", sql`${table.finalPriceCents} > 0`),
    check(
      "chk_orders_platform_fee_nonneg",
      sql`${table.platformFeeCents} >= 0`,
    ),
    check("chk_orders_distinct_parties", sql`${table.buyerId} <> ${table.sellerId}`),
    uniqueIndex("uq_orders_auction_id").on(table.auctionId),
    uniqueIndex("uq_orders_winning_bid_id").on(table.winningBidId),
    index("idx_orders_buyer_created").on(table.buyerId, table.createdAt.desc()),
    index("idx_orders_seller_created").on(
      table.sellerId,
      table.createdAt.desc(),
    ),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorRole: varchar("actor_role", { length: 32 }).notNull(),
    entityType: varchar("entity_type", { length: 32 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    action: varchar("action", { length: 64 }).notNull(),
    fromState: varchar("from_state", { length: 32 }),
    toState: varchar("to_state", { length: 32 }),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_audit_entity_created").on(
      table.entityType,
      table.entityId,
      table.createdAt.desc(),
    ),
    index("idx_audit_actor_created").on(table.actorId, table.createdAt.desc()),
  ],
);

export type UserRecord = typeof users.$inferSelect;
export type SessionRecord = typeof sessions.$inferSelect;
export type AuctionRecord = typeof auctions.$inferSelect;
export type BidRecord = typeof bids.$inferSelect;
export type IdempotencyKeyRecord = typeof idempotencyKeys.$inferSelect;
export type OrderRecord = typeof orders.$inferSelect;
export type AuditLogRecord = typeof auditLogs.$inferSelect;
