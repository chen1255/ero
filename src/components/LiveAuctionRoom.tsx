"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Gavel,
  Radio,
  Shield,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from "lucide-react";
import {
  apiFetch,
  ApiClientError,
  generateIdempotencyKey,
} from "@/lib/api-client";
import {
  CATEGORY_LABELS,
  CLOSE_REASON_LABELS,
  CONDITION_LABELS,
  formatCents,
  formatDateTime,
} from "@/lib/format";
import type { AuctionDto, PublicBidDto } from "@/lib/types";
import { useAuctionStream } from "@/hooks/useAuctionStream";
import { useAuth } from "./AuthProvider";
import { LiveCountdown } from "./LiveCountdown";
import { StatusBadge } from "./StatusBadge";

export function LiveAuctionRoom({ auctionId }: { auctionId: string }) {
  const { user } = useAuth();
  const [initialAuction, setInitialAuction] = useState<AuctionDto | null>(null);
  const [initialBids, setInitialBids] = useState<PublicBidDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [bidDollarsInput, setBidDollarsInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [bidError, setBidError] = useState<string | null>(null);
  const [bidSuccess, setBidSuccess] = useState<string | null>(null);

  // Preserve one Idempotency-Key per distinct user bid intent so rapid retries/clicks cannot double-bid
  const pendingKeyRef = useRef<{ amountCents: number; key: string } | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      setLoading(true);
      setLoadError(null);
      try {
        const [auctionRes, bidsRes] = await Promise.all([
          apiFetch<{ auction: AuctionDto }>(`/api/auctions/${auctionId}`),
          apiFetch<{ items: PublicBidDto[] }>(
            `/api/auctions/${auctionId}/bids?page=1&pageSize=25`,
          ),
        ]);
        if (!active) return;
        setInitialAuction(auctionRes.data.auction);
        setInitialBids(bidsRes.data.items);
        setBidDollarsInput(
          String(auctionRes.data.auction.minNextBidCents / 100),
        );
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : "无法加载拍品详情，可能不存在或尚未公开",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadInitial();
    return () => {
      active = false;
    };
  }, [auctionId]);

  const {
    auction,
    bids,
    applyBidResult,
    connectionState,
    serverOffsetMs,
    latestBidId,
    extensionNotice,
    clearExtensionNotice,
  } = useAuctionStream(
    auctionId,
    initialAuction,
    initialBids,
    !loading && !loadError && initialAuction !== null,
  );

  // Keep bid input synced when a new higher bid arrives so user doesn't submit stale minimum
  useEffect(() => {
    if (!auction) return;
    const minDollars = auction.minNextBidCents / 100;
    const currentParsed = Number(bidDollarsInput);
    if (!Number.isFinite(currentParsed) || currentParsed < minDollars) {
      setBidDollarsInput(String(minDollars));
    }
  }, [auction?.minNextBidCents]); // eslint-disable-line react-hooks/exhaustive-deps

  const quickSteps = useMemo(() => {
    if (!auction) return [];
    const base = auction.minNextBidCents;
    const step = auction.minIncrementCents;
    return [
      { label: "最低有效出价", cents: base },
      { label: `+1 阶梯`, cents: base + step },
      { label: `+3 阶梯`, cents: base + step * 3 },
    ];
  }, [auction]);

  const isOwnerSeller = Boolean(user && auction && user.id === auction.sellerId);
  const isAdmin = user?.role === "ADMIN";
  const isLeading = Boolean(
    user && auction && auction.highestBidderId === user.id,
  );
  const isActive = auction?.status === "ACTIVE";

  const canSubmitBid =
    Boolean(user) &&
    isActive &&
    !isOwnerSeller &&
    !isAdmin &&
    !isLeading &&
    !submitting;

  const handlePlaceBid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auction || !canSubmitBid) return;

    setBidError(null);
    setBidSuccess(null);

    const parsedDollars = Number(bidDollarsInput);
    if (!Number.isFinite(parsedDollars) || parsedDollars <= 0) {
      setBidError("请输入有效的出价金额");
      return;
    }

    const amountCents = Math.round(parsedDollars * 100);
    if (amountCents < auction.minNextBidCents) {
      setBidError(
        `出价不得低于当前最低有效价 ${formatCents(auction.minNextBidCents)}`,
      );
      setBidDollarsInput(String(auction.minNextBidCents / 100));
      return;
    }

    if (
      !pendingKeyRef.current ||
      pendingKeyRef.current.amountCents !== amountCents
    ) {
      pendingKeyRef.current = {
        amountCents,
        key: generateIdempotencyKey("bid"),
      };
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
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
      }>(`/api/auctions/${auction.id}/bids`, {
        method: "POST",
        idempotencyKey: pendingKeyRef.current.key,
        body: { amountCents },
      });

      pendingKeyRef.current = null;
      applyBidResult(res.data, res.serverTime);
      setBidDollarsInput(String(res.data.auction.minNextBidCents / 100));
      setBidSuccess(
        res.data.bid.triggeredExtension
          ? `出价 ${formatCents(res.data.bid.amountCents)} 成功！已触发防狙击保护并自动顺延结拍时间。`
          : `出价 ${formatCents(res.data.bid.amountCents)} 成功，你目前处于领先地位！`,
      );
    } catch (err) {
      // Clear key on deterministic business errors so next corrected bid gets a fresh key
      pendingKeyRef.current = null;
      if (err instanceof ApiClientError) {
        const details = err.details as
          | { minNextBidCents?: number }
          | undefined;
        if (err.code === "BID_TOO_LOW" && details?.minNextBidCents) {
          setBidDollarsInput(String(details.minNextBidCents / 100));
          setBidError(
            `已被其他买家抢先出价，最新最低有效价为 ${formatCents(details.minNextBidCents)}，已为你自动填入。`,
          );
        } else {
          setBidError(`${err.message} (${err.code})`);
        }
      } else {
        setBidError("出价提交失败，请重试");
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="aspect-[4/3] animate-pulse rounded-xl bg-[#EDEAE2] lg:col-span-7" />
          <div className="h-[520px] animate-pulse rounded-xl bg-[#EDEAE2] lg:col-span-5" />
        </div>
      </main>
    );
  }

  if (loadError || !auction) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
          <h1 className="mt-3 text-xl font-bold text-[#141413]">
            无法进入竞拍室
          </h1>
          <p className="mt-2 text-sm text-[#54534E]">
            {loadError ?? "拍品不存在"}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            <ArrowLeft className="h-4 w-4" />
            返回拍品大厅
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-5 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#54534E] transition-colors hover:text-[#141413]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回拍品大厅
        </Link>
        <div className="flex items-center gap-2 text-xs text-[#87857E]">
          <span>拍品编号</span>
          <code className="font-mono-num rounded bg-[#F3F1EC] px-1.5 py-0.5 text-[11px] text-[#54534E]">
            {auction.id.slice(0, 8)}
          </code>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left Column: Studio Media + Specifications */}
        <div className="space-y-6 lg:col-span-7">
          <div className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-[#F3F1EC]">
            <div className="relative aspect-[4/3] w-full">
              {auction.imageUrl ? (
                <img
                  src={auction.imageUrl}
                  alt={auction.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-sm text-[#87857E]">
                  暂无图片
                </div>
              )}
              <div className="absolute left-4 top-4">
                <StatusBadge status={auction.status} />
              </div>
            </div>
          </div>

          <section className="rounded-xl border border-[#E6E3DC] bg-white p-6">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#87857E]">
              <span>
                {CATEGORY_LABELS[auction.category] ?? auction.category}
              </span>
              <span>·</span>
              <span>
                {CONDITION_LABELS[auction.condition] ?? auction.condition}
              </span>
              <span>·</span>
              <span>卖家：{auction.sellerName}</span>
            </div>

            <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#141413] sm:text-3xl">
              {auction.title}
            </h1>

            <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#54534E]">
              {auction.description}
            </p>

            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-[#F0EDE6] pt-5 sm:grid-cols-4">
              <div>
                <dt className="text-[11px] font-medium text-[#87857E]">
                  起拍价
                </dt>
                <dd className="font-mono-num mt-1 text-sm font-semibold text-[#141413]">
                  {formatCents(auction.startPriceCents)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#87857E]">
                  最小加价幅度
                </dt>
                <dd className="font-mono-num mt-1 text-sm font-semibold text-[#141413]">
                  {formatCents(auction.minIncrementCents)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#87857E]">
                  防狙击规则
                </dt>
                <dd className="mt-1 text-xs font-semibold text-[#141413]">
                  最后 {auction.antiSnipeWindowSec}s 出价顺延 +
                  {auction.antiSnipeExtendSec}s
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#87857E]">
                  保留价状态
                </dt>
                <dd className="mt-1 text-xs font-semibold">
                  {auction.hasReserve ? (
                    auction.reserveMet ? (
                      <span className="text-[#0F6B4A]">已达到保留价</span>
                    ) : (
                      <span className="text-[#B45309]">尚未达到保留价</span>
                    )
                  ) : (
                    <span className="text-[#54534E]">无保留价</span>
                  )}
                </dd>
              </div>
            </dl>

            {auction.reservePriceCents !== undefined && (
              <div className="mt-4 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3.5 py-2.5 text-xs text-[#54534E]">
                <span className="font-semibold text-[#141413]">
                  内部保留价（仅归属卖家 / 管理员可见）：
                </span>
                <span className="font-mono-num font-bold text-[#141413]">
                  {auction.reservePriceCents !== null
                    ? formatCents(auction.reservePriceCents)
                    : "未设置"}
                </span>
              </div>
            )}

            {auction.closeReason && (
              <div className="mt-4 rounded-lg border border-[#E6E3DC] bg-[#F3F1EC] px-3.5 py-2.5 text-xs text-[#54534E]">
                <span className="font-semibold text-[#141413]">
                  结拍/终态说明：
                </span>
                {CLOSE_REASON_LABELS[auction.closeReason] ?? auction.closeReason}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Live Trading Deck & Real-Time Bid Ledger */}
        <div className="space-y-5 lg:col-span-5">
          <section className="rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-[0_6px_24px_-16px_rgba(20,20,19,0.16)]">
            {/* SSE Live Bar */}
            <div className="flex items-center justify-between border-b border-[#F0EDE6] pb-3.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold">
                <Radio
                  className={`h-3.5 w-3.5 ${
                    connectionState === "live"
                      ? "text-[#0F6B4A]"
                      : connectionState === "reconnecting"
                        ? "text-[#B45309]"
                        : "text-[#87857E]"
                  }`}
                />
                <span
                  id="sse-connection-status"
                  className={
                    connectionState === "live"
                      ? "text-[#0F6B4A]"
                      : "text-[#54534E]"
                  }
                >
                  {connectionState === "live"
                    ? "SSE 实时通道已连接"
                    : connectionState === "reconnecting"
                      ? "通道重连中..."
                      : "正在建立实时连接..."}
                </span>
              </div>
              <span className="font-mono-num rounded bg-[#F3F1EC] px-2 py-0.5 text-[11px] font-medium text-[#54534E]">
                v{auction.version}
              </span>
            </div>

            {/* Price & Bid Count */}
            <div className="mt-4 flex items-baseline justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#87857E]">
                  {auction.bidCount > 0 ? "当前最高出价" : "当前起拍价"}
                </div>
                <div
                  id="live-current-price"
                  className="font-mono-num mt-1 text-4xl font-bold tracking-tight text-[#141413]"
                >
                  {formatCents(auction.currentPriceCents)}
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono-num text-sm font-semibold text-[#141413]">
                  {auction.bidCount} 次出价
                </div>
                <div className="mt-0.5 text-xs text-[#87857E]">
                  下一口最低 {formatCents(auction.minNextBidCents)}
                </div>
              </div>
            </div>

            {/* Leading callout */}
            {isLeading && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#C6E6D8] bg-[#EBF6F1] px-3.5 py-2.5 text-xs font-semibold text-[#0F6B4A]">
                <UserCheck className="h-4 w-4 shrink-0" />
                {auction.status === "ACTIVE"
                  ? "你目前持有最高出价！系统将实时同步其他买家的出价。"
                  : auction.status === "ENDED"
                    ? "恭喜中标！请前往「买家中心」完成订单支付确认。"
                    : "你已成功竞得并完成该拍品结算。"}
              </div>
            )}

            {/* Anti-sniping extension notification */}
            {extensionNotice && (
              <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-[#F6D7A7] bg-[#FEF5E7] px-3.5 py-2.5 text-xs font-medium text-[#B45309]">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  {extensionNotice}
                </span>
                <button
                  type="button"
                  onClick={clearExtensionNotice}
                  aria-label="关闭顺延提示"
                  className="text-[#B45309] hover:opacity-70"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Server-Calibrated Countdown */}
            <div className="mt-4">
              <LiveCountdown
                endsAt={auction.endsAt}
                status={auction.status}
                serverOffsetMs={serverOffsetMs}
                antiSnipeWindowSec={auction.antiSnipeWindowSec}
                extensionCount={auction.extensionCount}
              />
            </div>

            {/* Bidding Control Area */}
            <div className="mt-5 border-t border-[#F0EDE6] pt-5">
              {!isActive ? (
                <div className="rounded-lg bg-[#F3F1EC] px-4 py-3.5 text-xs text-[#54534E]">
                  当前拍品处于{" "}
                  <strong className="text-[#141413]">{auction.status}</strong>{" "}
                  状态，已关闭竞标通道。
                  {auction.status === "ENDED" && isLeading && (
                    <Link
                      href="/buyer"
                      className="ml-2 font-semibold text-[#0F6B4A] underline"
                    >
                      去买家中心支付 →
                    </Link>
                  )}
                </div>
              ) : !user ? (
                <div className="rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] p-4 text-center">
                  <p className="text-sm font-medium text-[#141413]">
                    登录后即可参与实时出价
                  </p>
                  <p className="mt-1 text-xs text-[#87857E]">
                    登录页支持一键填入 Buyer / Seller / Admin 演示账号
                  </p>
                  <Link
                    href={`/login?next=/auctions/${auction.id}`}
                    id="bid-login-cta"
                    className="mt-3 inline-flex items-center justify-center rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6] hover:bg-[#2B2B29]"
                  >
                    登录参与竞拍
                  </Link>
                </div>
              ) : isOwnerSeller ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] p-3.5 text-xs text-[#54534E]">
                  <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#87857E]" />
                  <span>
                    你是该拍品的发布卖家。为保证多方交易公平，服务端已强制拦截卖家自买自卖（
                    <code>SELF_BID_FORBIDDEN</code>）。
                  </span>
                </div>
              ) : isAdmin ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] p-3.5 text-xs text-[#54534E]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#87857E]" />
                  <span>
                    管理员处于只读监管模式，禁止参与竞标。如需风控治理请前往{" "}
                    <Link
                      href="/admin"
                      className="font-semibold text-[#141413] underline"
                    >
                      审核治理台
                    </Link>
                    。
                  </span>
                </div>
              ) : (
                <form onSubmit={handlePlaceBid} className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-2">
                    {quickSteps.map((step) => (
                      <button
                        key={step.cents}
                        type="button"
                        disabled={isLeading || submitting}
                        onClick={() => {
                          setBidDollarsInput(String(step.cents / 100));
                          setBidError(null);
                        }}
                        className="rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-2 py-2 text-center transition-colors hover:border-[#141413] hover:bg-white disabled:opacity-40"
                      >
                        <div className="text-[10px] text-[#87857E]">
                          {step.label}
                        </div>
                        <div className="font-mono-num mt-0.5 text-xs font-bold text-[#141413]">
                          {formatCents(step.cents)}
                        </div>
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="bid-amount-input"
                      className="block text-xs font-medium text-[#54534E]"
                    >
                      出价金额（USD，自动附带 Idempotency-Key 防重）
                    </label>
                    <div className="relative mt-1.5">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-[#87857E]">
                        $
                      </span>
                      <input
                        id="bid-amount-input"
                        type="number"
                        step="1"
                        min={auction.minNextBidCents / 100}
                        value={bidDollarsInput}
                        disabled={isLeading || submitting}
                        onChange={(e) => setBidDollarsInput(e.target.value)}
                        className="font-mono-num w-full rounded-lg border border-[#D2CEC4] bg-white py-2.5 pl-8 pr-3 text-base font-bold text-[#141413] focus:border-[#141413] focus:outline-none disabled:bg-[#F3F1EC]"
                      />
                    </div>
                  </div>

                  {bidError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{bidError}</span>
                    </div>
                  )}

                  {bidSuccess && (
                    <div className="flex items-start gap-2 rounded-lg border border-[#C6E6D8] bg-[#EBF6F1] px-3 py-2.5 text-xs text-[#0F6B4A]">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{bidSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    id="submit-bid-btn"
                    disabled={!canSubmitBid}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-3 text-sm font-semibold text-[#FAF9F6] transition-colors hover:bg-[#0F6B4A] disabled:cursor-not-allowed disabled:bg-[#87857E]"
                  >
                    <Gavel className="h-4 w-4" />
                    {submitting
                      ? "事务锁定与校验中..."
                      : isLeading
                        ? "你当前已领先"
                        : `确认出价 $${bidDollarsInput || "—"}`}
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* Live Bid Ledger */}
          <section className="rounded-xl border border-[#E6E3DC] bg-white p-5">
            <div className="flex items-center justify-between border-b border-[#F0EDE6] pb-3">
              <h2 className="text-sm font-bold text-[#141413]">
                实时出价账本（Live Ledger）
              </h2>
              <span className="font-mono-num text-xs text-[#87857E]">
                最新 {bids.length} 条
              </span>
            </div>

            {bids.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#87857E]">
                暂无出价记录，成为第一位出价者吧。
              </div>
            ) : (
              <ul className="mt-2 max-h-80 divide-y divide-[#F0EDE6] overflow-y-auto">
                {bids.map((bid, idx) => (
                  <li
                    key={bid.id}
                    className={`flex items-center justify-between gap-3 py-2.5 text-xs ${
                      bid.id === latestBidId ? "animate-bid-flash rounded px-1.5" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-[#141413]">
                          {bid.bidderLabel}
                        </span>
                        {idx === 0 && (
                          <span className="rounded bg-[#EBF6F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F6B4A]">
                            领先
                          </span>
                        )}
                        {bid.isSelf && (
                          <span className="rounded bg-[#141413] px-1.5 py-0.5 text-[10px] font-semibold text-[#FAF9F6]">
                            我
                          </span>
                        )}
                        {bid.triggeredExtension && (
                          <span className="rounded bg-[#FEF5E7] px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                            触发防狙击
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num mt-0.5 text-[11px] text-[#87857E]">
                        {formatDateTime(bid.createdAt)}
                      </div>
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[#141413]">
                      {formatCents(bid.amountCents)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
