"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { AuctionDto, PublicBidDto } from "@/lib/types";

export type StreamConnectionState = "connecting" | "live" | "reconnecting";

interface SnapshotEventPayload {
  auction: AuctionDto;
  recentBids: PublicBidDto[];
  serverTime: string;
}

interface LiveEventPayload {
  type: "bid_placed" | "auction_ended" | "auction_settled" | "auction_cancelled";
  auctionId: string;
  version: number;
  status: AuctionDto["status"];
  currentPriceCents: number;
  minNextBidCents: number;
  bidCount: number;
  highestBidderId: string | null;
  endsAt: string | null;
  extensionCount: number;
  reserveMet: boolean;
  closeReason: string | null;
  serverTime: string;
  bid?: PublicBidDto;
  outcome?: string;
  orderId?: string;
}

export interface AuthoritativeBidCommit {
  bid: {
    id: string;
    auctionId: string;
    bidderId: string;
    bidderLabel: string;
    amountCents: number;
    triggeredExtension: boolean;
    newEndsAt: string | null;
    createdAt: string;
  };
  auction: {
    status: AuctionDto["status"];
    currentPriceCents: number;
    minNextBidCents: number;
    bidCount: number;
    highestBidderId: string | null;
    endsAt: string | null;
    extensionCount: number;
    hasReserve: boolean;
    reserveMet: boolean;
    version: number;
  };
}

export function useAuctionStream(
  auctionId: string,
  initialAuction: AuctionDto | null,
  initialBids: PublicBidDto[],
  enabled: boolean,
) {
  const [auction, setAuction] = useState<AuctionDto | null>(initialAuction);
  const [bids, setBids] = useState<PublicBidDto[]>(initialBids);
  const [connectionState, setConnectionState] =
    useState<StreamConnectionState>("connecting");
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [latestBidId, setLatestBidId] = useState<string | null>(null);
  const [extensionNotice, setExtensionNotice] = useState<string | null>(null);

  const versionRef = useRef<number>(initialAuction?.version ?? 0);

  useEffect(() => {
    if (initialAuction && initialAuction.version >= versionRef.current) {
      versionRef.current = initialAuction.version;
      setAuction(initialAuction);
    }
  }, [initialAuction]);

  useEffect(() => {
    if (initialBids.length > 0 && bids.length === 0) {
      setBids(initialBids);
    }
  }, [initialBids, bids.length]);

  /**
   * Immediately applies the committed HTTP 201 bid response to local state (0ms UX).
   * Subsequent SSE bid_placed frames with the same version are deduplicated via versionRef.
   */
  const applyBidResult = useCallback(
    (commit: AuthoritativeBidCommit, serverTime?: string) => {
      if (serverTime) {
        const serverMs = Date.parse(serverTime);
        if (!Number.isNaN(serverMs)) {
          setServerOffsetMs(serverMs - Date.now());
        }
      }

      if (commit.auction.version <= versionRef.current) {
        return;
      }
      versionRef.current = commit.auction.version;

      setAuction((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: commit.auction.status,
          currentPriceCents: commit.auction.currentPriceCents,
          minNextBidCents: commit.auction.minNextBidCents,
          bidCount: commit.auction.bidCount,
          highestBidderId: commit.auction.highestBidderId,
          highestBidId: commit.bid.id,
          endsAt: commit.auction.endsAt,
          extensionCount: commit.auction.extensionCount,
          hasReserve: commit.auction.hasReserve,
          reserveMet: commit.auction.reserveMet,
          version: commit.auction.version,
        };
      });

      const selfBid: PublicBidDto = {
        ...commit.bid,
        isSelf: true,
      };
      setLatestBidId(selfBid.id);
      setBids((prev) => {
        if (prev.some((b) => b.id === selfBid.id)) {
          return prev;
        }
        return [selfBid, ...prev].slice(0, 30);
      });

      if (commit.bid.triggeredExtension) {
        setExtensionNotice(
          `防狙击触发：结拍倒计时已自动顺延（累计第 ${commit.auction.extensionCount} 次）`,
        );
      }
    },
    [],
  );

  useEffect(() => {
    if (!enabled || !auctionId) return;

    setConnectionState("connecting");
    const source = new EventSource(`/api/auctions/${auctionId}/stream`, {
      withCredentials: true,
    });

    const syncClock = (serverTime?: string) => {
      if (!serverTime) return;
      const serverMs = Date.parse(serverTime);
      if (!Number.isNaN(serverMs)) {
        setServerOffsetMs(serverMs - Date.now());
      }
    };

    const handleSnapshot = (ev: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(ev.data) as SnapshotEventPayload;
        syncClock(payload.serverTime);
        if (payload.auction.version >= versionRef.current) {
          versionRef.current = payload.auction.version;
          setAuction(payload.auction);
          setBids(payload.recentBids);
        }
        setConnectionState("live");
      } catch {
        // Ignore malformed frame
      }
    };

    const handleMutationEvent = (ev: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(ev.data) as LiveEventPayload;
        syncClock(payload.serverTime);

        // Out-of-order & duplicate protection
        if (payload.version <= versionRef.current) {
          return;
        }
        versionRef.current = payload.version;

        setAuction((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            status: payload.status,
            currentPriceCents: payload.currentPriceCents,
            minNextBidCents: payload.minNextBidCents,
            bidCount: payload.bidCount,
            highestBidderId: payload.highestBidderId,
            endsAt: payload.endsAt,
            extensionCount: payload.extensionCount,
            reserveMet: payload.reserveMet,
            closeReason: payload.closeReason,
            version: payload.version,
          };
        });

        if (payload.bid) {
          const incomingBid = payload.bid;
          setLatestBidId(incomingBid.id);
          setBids((prev) => {
            if (prev.some((b) => b.id === incomingBid.id)) {
              return prev;
            }
            return [incomingBid, ...prev].slice(0, 30);
          });

          if (incomingBid.triggeredExtension) {
            setExtensionNotice(
              `防狙击触发：结拍倒计时已自动顺延（累计第 ${payload.extensionCount} 次）`,
            );
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };

    source.addEventListener("snapshot", handleSnapshot as EventListener);
    source.addEventListener("bid_placed", handleMutationEvent as EventListener);
    source.addEventListener(
      "auction_ended",
      handleMutationEvent as EventListener,
    );
    source.addEventListener(
      "auction_settled",
      handleMutationEvent as EventListener,
    );
    source.addEventListener(
      "auction_cancelled",
      handleMutationEvent as EventListener,
    );

    source.onopen = () => {
      setConnectionState("live");
    };

    source.onerror = () => {
      setConnectionState("reconnecting");
    };

    return () => {
      source.close();
    };
  }, [auctionId, enabled]);

  // Resilience fallback: if SSE is reconnecting (e.g., behind strict proxy), refresh snapshot every 5s
  useEffect(() => {
    if (!enabled || connectionState !== "reconnecting") return;
    const timer = setInterval(() => {
      void Promise.all([
        apiFetch<{ auction: AuctionDto }>(`/api/auctions/${auctionId}`),
        apiFetch<{ items: PublicBidDto[] }>(
          `/api/auctions/${auctionId}/bids?page=1&pageSize=25`,
        ),
      ])
        .then(([aRes, bRes]) => {
          if (aRes.data.auction.version > versionRef.current) {
            versionRef.current = aRes.data.auction.version;
            setAuction(aRes.data.auction);
            setBids(bRes.data.items);
          }
        })
        .catch(() => {});
    }, 5_000);
    return () => clearInterval(timer);
  }, [auctionId, enabled, connectionState]);

  return {
    auction,
    setAuction,
    bids,
    setBids,
    applyBidResult,
    connectionState,
    serverOffsetMs,
    latestBidId,
    extensionNotice,
    clearExtensionNotice: () => setExtensionNotice(null),
  };
}
