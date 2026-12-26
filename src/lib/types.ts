import type {
  AuctionCategory,
  AuctionStatus,
  ItemCondition,
  OrderStatus,
  UserRole,
} from "./constants";

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AuctionDto {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  description: string;
  category: AuctionCategory | string;
  condition: ItemCondition | string;
  imageUrl: string | null;
  status: AuctionStatus;
  startPriceCents: number;
  minIncrementCents: number;
  currentPriceCents: number;
  minNextBidCents: number;
  hasReserve: boolean;
  reserveMet: boolean;
  reservePriceCents?: number | null;
  highestBidderId: string | null;
  highestBidId: string | null;
  bidCount: number;
  durationMinutes: number;
  startsAt: string | null;
  endsAt: string | null;
  originalEndsAt: string | null;
  antiSnipeWindowSec: number;
  antiSnipeExtendSec: number;
  extensionCount: number;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  closeReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBidDto {
  id: string;
  auctionId: string;
  amountCents: number;
  bidderId: string;
  bidderLabel: string;
  isSelf: boolean;
  triggeredExtension: boolean;
  newEndsAt: string | null;
  createdAt: string;
}

export interface BuyerBidDto {
  id: string;
  auctionId: string;
  auctionTitle: string;
  auctionStatus: AuctionStatus;
  auctionCategory: string;
  auctionImageUrl: string | null;
  amountCents: number;
  currentPriceCents: number;
  isHighestBid: boolean;
  isLeadingAuction: boolean;
  triggeredExtension: boolean;
  endsAt: string | null;
  createdAt: string;
}

export interface OrderDto {
  id: string;
  auctionId: string;
  auctionTitle: string;
  auctionCategory: string;
  auctionImageUrl: string | null;
  auctionStatus: AuctionStatus;
  winningBidId: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  finalPriceCents: number;
  platformFeeCents: number;
  sellerPayoutCents: number;
  status: OrderStatus;
  paymentDueAt: string;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorRole: string;
  actorName: string;
  actorEmail: string | null;
  entityType: string;
  entityId: string;
  action: string;
  fromState: string | null;
  toState: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
