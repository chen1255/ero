import type { Metadata } from "next";
import { LiveAuctionRoom } from "@/components/LiveAuctionRoom";

export const metadata: Metadata = {
  title: "实时竞拍室 — ERO Exchange",
  description: "实时 SSE 出价同步、防狙击倒计时与原子事务竞标体验。",
};

export default async function AuctionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LiveAuctionRoom auctionId={id} />;
}
