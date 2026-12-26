CREATE TYPE "public"."auction_status" AS ENUM('DRAFT', 'PENDING_REVIEW', 'ACTIVE', 'ENDED', 'SETTLED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('PENDING_PAYMENT', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('BUYER', 'SELLER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "auctions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_id" uuid NOT NULL,
	"title" varchar(160) NOT NULL,
	"description" text NOT NULL,
	"category" varchar(64) NOT NULL,
	"condition" varchar(32) NOT NULL,
	"image_url" text,
	"status" "auction_status" DEFAULT 'DRAFT' NOT NULL,
	"start_price_cents" bigint NOT NULL,
	"min_increment_cents" bigint NOT NULL,
	"reserve_price_cents" bigint,
	"current_price_cents" bigint NOT NULL,
	"highest_bidder_id" uuid,
	"highest_bid_id" uuid,
	"bid_count" integer DEFAULT 0 NOT NULL,
	"duration_minutes" integer NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"original_ends_at" timestamp with time zone,
	"anti_snipe_window_sec" integer DEFAULT 30 NOT NULL,
	"anti_snipe_extend_sec" integer DEFAULT 30 NOT NULL,
	"extension_count" integer DEFAULT 0 NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"close_reason" varchar(64),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_auctions_start_price_pos" CHECK ("auctions"."start_price_cents" > 0),
	CONSTRAINT "chk_auctions_min_increment_pos" CHECK ("auctions"."min_increment_cents" > 0),
	CONSTRAINT "chk_auctions_reserve_gte_start" CHECK ("auctions"."reserve_price_cents" IS NULL OR "auctions"."reserve_price_cents" >= "auctions"."start_price_cents"),
	CONSTRAINT "chk_auctions_current_gte_start" CHECK ("auctions"."current_price_cents" >= "auctions"."start_price_cents"),
	CONSTRAINT "chk_auctions_bid_count_nonneg" CHECK ("auctions"."bid_count" >= 0),
	CONSTRAINT "chk_auctions_duration_range" CHECK ("auctions"."duration_minutes" >= 1 AND "auctions"."duration_minutes" <= 43200),
	CONSTRAINT "chk_auctions_extension_nonneg" CHECK ("auctions"."extension_count" >= 0),
	CONSTRAINT "chk_auctions_time_window" CHECK ("auctions"."ends_at" IS NULL OR "auctions"."starts_at" IS NULL OR "auctions"."ends_at" > "auctions"."starts_at"),
	CONSTRAINT "chk_auctions_bidder_consistency" CHECK (("auctions"."bid_count" = 0 AND "auctions"."highest_bidder_id" IS NULL) OR ("auctions"."bid_count" > 0 AND "auctions"."highest_bidder_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_role" varchar(32) NOT NULL,
	"entity_type" varchar(32) NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" varchar(64) NOT NULL,
	"from_state" varchar(32),
	"to_state" varchar(32),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bids" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auction_id" uuid NOT NULL,
	"bidder_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"triggered_extension" boolean DEFAULT false NOT NULL,
	"new_ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_bids_amount_pos" CHECK ("bids"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"scope" varchar(96) NOT NULL,
	"key" varchar(128) NOT NULL,
	"request_hash" char(64) NOT NULL,
	"status_code" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auction_id" uuid NOT NULL,
	"winning_bid_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"seller_id" uuid NOT NULL,
	"final_price_cents" bigint NOT NULL,
	"platform_fee_cents" bigint NOT NULL,
	"status" "order_status" DEFAULT 'PENDING_PAYMENT' NOT NULL,
	"payment_due_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_orders_final_price_pos" CHECK ("orders"."final_price_cents" > 0),
	CONSTRAINT "chk_orders_platform_fee_nonneg" CHECK ("orders"."platform_fee_cents" >= 0),
	CONSTRAINT "chk_orders_distinct_parties" CHECK ("orders"."buyer_id" <> "orders"."seller_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" char(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" varchar(100) NOT NULL,
	"role" "user_role" DEFAULT 'BUYER' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_highest_bidder_id_users_id_fk" FOREIGN KEY ("highest_bidder_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auctions" ADD CONSTRAINT "auctions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_bidder_id_users_id_fk" FOREIGN KEY ("bidder_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_auction_id_auctions_id_fk" FOREIGN KEY ("auction_id") REFERENCES "public"."auctions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_winning_bid_id_bids_id_fk" FOREIGN KEY ("winning_bid_id") REFERENCES "public"."bids"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_seller_id_users_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_auctions_status_ends_at" ON "auctions" USING btree ("status","ends_at");--> statement-breakpoint
CREATE INDEX "idx_auctions_status_category_ends_at" ON "auctions" USING btree ("status","category","ends_at");--> statement-breakpoint
CREATE INDEX "idx_auctions_seller_status_created" ON "auctions" USING btree ("seller_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_auctions_pending_review" ON "auctions" USING btree ("created_at") WHERE "auctions"."status" = 'PENDING_REVIEW';--> statement-breakpoint
CREATE INDEX "idx_audit_entity_created" ON "audit_logs" USING btree ("entity_type","entity_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_audit_actor_created" ON "audit_logs" USING btree ("actor_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_bids_auction_amount" ON "bids" USING btree ("auction_id","amount_cents");--> statement-breakpoint
CREATE INDEX "idx_bids_auction_amount_desc" ON "bids" USING btree ("auction_id","amount_cents" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_bids_bidder_created_desc" ON "bids" USING btree ("bidder_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_idempotency_user_scope_key" ON "idempotency_keys" USING btree ("user_id","scope","key");--> statement-breakpoint
CREATE INDEX "idx_idempotency_expires_at" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_orders_auction_id" ON "orders" USING btree ("auction_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_orders_winning_bid_id" ON "orders" USING btree ("winning_bid_id");--> statement-breakpoint
CREATE INDEX "idx_orders_buyer_created" ON "orders" USING btree ("buyer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_orders_seller_created" ON "orders" USING btree ("seller_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sessions_token_hash" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "idx_sessions_user_id" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_expires_at" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_users_email" ON "users" USING btree ("email");