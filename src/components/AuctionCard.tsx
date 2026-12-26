"use client";

import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Shield } from "lucide-react";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  formatCents,
} from "@/lib/format";
import type { AuctionDto } from "@/lib/types";
import { LiveCountdown } from "./LiveCountdown";
import { StatusBadge } from "./StatusBadge";

interface AuctionCardProps {
  auction: AuctionDto;
  serverOffsetMs?: number;
}

export function AuctionCard({
  auction,
  serverOffsetMs = 0,
}: AuctionCardProps) {
  return (
    <Link
      href={`/auctions/${auction.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#E6E3DC] bg-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C7C2B6] hover:shadow-[0_10px_28px_-14px_rgba(20,20,19,0.18)]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3F1EC]">
        {auction.imageUrl ? (
          // Using plain img keeps local & arbitrary user-supplied URLs working without remotePatterns config friction
          <img
            src={auction.imageUrl}
            alt={auction.title}
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs font-medium tracking-widest text-[#87857E] uppercase">
            NO IMAGE
          </div>
        )}
        <div className="absolute left-3 top-3 flex items-center gap-2">
          <StatusBadge status={auction.status} />
        </div>
        {auction.extensionCount > 0 && auction.status === "ACTIVE" && (
          <div className="absolute right-3 top-3 rounded bg-[#FEF5E7]/95 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] backdrop-blur-sm">
            防狙击 +{auction.extensionCount}次
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#87857E]">
            <span>{CATEGORY_LABELS[auction.category] ?? auction.category}</span>
            <span>{CONDITION_LABELS[auction.condition] ?? auction.condition}</span>
          </div>

          <h2 className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight text-[#141413] group-hover:text-[#0F6B4A]">
            {auction.title}
          </h2>

          <p className="mt-1 text-xs text-[#87857E]">
            卖家：{auction.sellerName}
          </p>
        </div>

        <div className="mt-4 border-t border-[#F0EDE6] pt-3.5">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-[#87857E]">
                {auction.bidCount > 0 ? "当前最高价" : "起拍价"}
              </div>
              <div className="font-mono-num text-xl font-bold tracking-tight text-[#141413]">
                {formatCents(auction.currentPriceCents)}
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono-num text-xs font-semibold text-[#54534E]">
                {auction.bidCount} 次出价
              </div>
              <div className="mt-1">
                <LiveCountdown
                  endsAt={auction.endsAt}
                  status={auction.status}
                  serverOffsetMs={serverOffsetMs}
                  antiSnipeWindowSec={auction.antiSnipeWindowSec}
                  compact
                />
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between text-[11px] text-[#54534E]">
            <span className="inline-flex items-center gap-1">
              {auction.hasReserve ? (
                auction.reserveMet ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0F6B4A]" />
                    <span className="text-[#0F6B4A]">已达保留价</span>
                  </>
                ) : (
                  <>
                    <Shield className="h-3.5 w-3.5 text-[#87857E]" />
                    <span>设有保留价</span>
                  </>
                )
              ) : (
                <span>无保留价</span>
              )}
            </span>
            <span className="inline-flex items-center gap-0.5 font-medium text-[#141413] transition-transform group-hover:translate-x-0.5">
              进入竞拍室
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
