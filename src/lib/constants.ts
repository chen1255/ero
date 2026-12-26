export const USER_ROLES = ["BUYER", "SELLER", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PUBLIC_REGISTER_ROLES = ["BUYER", "SELLER"] as const;
export type PublicRegisterRole = (typeof PUBLIC_REGISTER_ROLES)[number];

export const AUCTION_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "ACTIVE",
  "ENDED",
  "SETTLED",
  "CANCELLED",
] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];

export const PUBLIC_VISIBLE_AUCTION_STATUSES: readonly AuctionStatus[] = [
  "ACTIVE",
  "ENDED",
  "SETTLED",
];

export const AUCTION_CATEGORIES = [
  "SNEAKERS",
  "COLLECTIBLES",
  "ELECTRONICS",
  "WATCHES",
  "TRADING_CARDS",
] as const;
export type AuctionCategory = (typeof AUCTION_CATEGORIES)[number];

export const ITEM_CONDITIONS = [
  "NEW_SEALED",
  "MINT",
  "LIKE_NEW",
  "USED",
] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PAID",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const MAX_PRICE_CENTS = 100_000_000; // $1,000,000.00
export const DEFAULT_ANTI_SNIPE_WINDOW_SEC = 30;
export const DEFAULT_ANTI_SNIPE_EXTEND_SEC = 30;
export const MAX_ANTI_SNIPE_EXTENSIONS = 20;
export const PLATFORM_FEE_BPS = 500; // 5%
export const PAYMENT_DUE_HOURS = 48;
