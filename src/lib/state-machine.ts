import type { AuctionStatus } from "./constants";

/**
 * Canonical auction lifecycle transition matrix:
 * DRAFT -> PENDING_REVIEW -> ACTIVE -> ENDED -> SETTLED / CANCELLED
 */
export const ALLOWED_AUCTION_TRANSITIONS: Record<
  AuctionStatus,
  readonly AuctionStatus[]
> = {
  DRAFT: ["PENDING_REVIEW", "CANCELLED"],
  PENDING_REVIEW: ["DRAFT", "ACTIVE", "CANCELLED"],
  ACTIVE: ["ENDED", "CANCELLED"],
  ENDED: ["SETTLED", "CANCELLED"],
  SETTLED: [],
  CANCELLED: [],
};

export function canTransitionAuction(
  from: AuctionStatus,
  to: AuctionStatus,
): boolean {
  return ALLOWED_AUCTION_TRANSITIONS[from].includes(to);
}

export function isTerminalAuctionStatus(status: AuctionStatus): boolean {
  return status === "SETTLED" || status === "CANCELLED";
}
