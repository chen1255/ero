import { z } from "zod";
import {
  AUCTION_CATEGORIES,
  AUCTION_STATUSES,
  DEFAULT_ANTI_SNIPE_EXTEND_SEC,
  DEFAULT_ANTI_SNIPE_WINDOW_SEC,
  ITEM_CONDITIONS,
  MAX_PRICE_CENTS,
  PUBLIC_REGISTER_ROLES,
} from "./constants";

export const registerSchema = z.object({
  email: z.string().trim().email().max(255).transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
  displayName: z.string().trim().min(2).max(100),
  // Strictly forbid self-registering as ADMIN
  role: z.enum(PUBLIC_REGISTER_ROLES).default("BUYER"),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(255).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
});

const optionalHttpUrlSchema = z
  .union([
    z
      .string()
      .trim()
      .refine(
        (u) =>
          u.startsWith("/images/") ||
          u.startsWith("http://") ||
          u.startsWith("https://"),
        "Image URL must be a valid http(s) URL or /images/ asset path",
      ),
    z.literal(""),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === "" || val === undefined ? null : val));

export const createAuctionSchema = z
  .object({
    title: z.string().trim().min(4).max(160),
    description: z.string().trim().min(10).max(5000),
    category: z.enum(AUCTION_CATEGORIES),
    condition: z.enum(ITEM_CONDITIONS),
    imageUrl: optionalHttpUrlSchema,
    startPriceCents: z.number().int().min(100).max(MAX_PRICE_CENTS),
    minIncrementCents: z.number().int().min(100).max(MAX_PRICE_CENTS),
    reservePriceCents: z
      .number()
      .int()
      .min(100)
      .max(MAX_PRICE_CENTS)
      .nullable()
      .optional(),
    durationMinutes: z.number().int().min(1).max(43_200),
    antiSnipeWindowSec: z
      .number()
      .int()
      .min(10)
      .max(300)
      .default(DEFAULT_ANTI_SNIPE_WINDOW_SEC),
    antiSnipeExtendSec: z
      .number()
      .int()
      .min(10)
      .max(300)
      .default(DEFAULT_ANTI_SNIPE_EXTEND_SEC),
  })
  .refine(
    (data) =>
      data.reservePriceCents == null ||
      data.reservePriceCents >= data.startPriceCents,
    {
      path: ["reservePriceCents"],
      message: "Reserve price must be greater than or equal to start price",
    },
  );

export const updateAuctionSchema = z
  .object({
    title: z.string().trim().min(4).max(160).optional(),
    description: z.string().trim().min(10).max(5000).optional(),
    category: z.enum(AUCTION_CATEGORIES).optional(),
    condition: z.enum(ITEM_CONDITIONS).optional(),
    imageUrl: optionalHttpUrlSchema,
    startPriceCents: z.number().int().min(100).max(MAX_PRICE_CENTS).optional(),
    minIncrementCents: z.number().int().min(100).max(MAX_PRICE_CENTS).optional(),
    reservePriceCents: z
      .number()
      .int()
      .min(100)
      .max(MAX_PRICE_CENTS)
      .nullable()
      .optional(),
    durationMinutes: z.number().int().min(1).max(43_200).optional(),
    antiSnipeWindowSec: z.number().int().min(10).max(300).optional(),
    antiSnipeExtendSec: z.number().int().min(10).max(300).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

export const approveAuctionSchema = z.object({
  startsAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(500).optional(),
});

export const rejectAuctionSchema = z.object({
  mode: z.enum(["RETURN_TO_DRAFT", "CANCEL"]).default("RETURN_TO_DRAFT"),
  reason: z.string().trim().min(3, "Rejection reason is required").max(500),
});

export const cancelAuctionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const listPublicAuctionsQuerySchema = z.object({
  status: z.enum(["ACTIVE", "ENDED", "SETTLED"]).default("ACTIVE"),
  category: z.enum(AUCTION_CATEGORIES).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z
    .enum(["ending_soon", "newest", "price_desc", "price_asc"])
    .default("ending_soon"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const listSellerAuctionsQuerySchema = z.object({
  status: z.enum(AUCTION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const listAdminAuctionsQuerySchema = z.object({
  status: z.enum(AUCTION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const listAuditLogsQuerySchema = z.object({
  entityType: z.enum(["AUCTION", "ORDER", "USER"]).optional(),
  entityId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(128, "Idempotency-Key must be at most 128 characters")
  .regex(
    /^[A-Za-z0-9_\-:.]+$/,
    "Idempotency-Key may only contain letters, digits, '_', '-', ':', and '.'",
  );

export const placeBidSchema = z.object({
  amountCents: z
    .number()
    .int("Bid amount must be an integer number of cents")
    .min(100, "Bid amount must be at least $1.00")
    .max(MAX_PRICE_CENTS, "Bid amount exceeds maximum allowed limit"),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const settleExpiredSchema = z.object({
  limit: z.number().int().min(1).max(100).default(50),
});

