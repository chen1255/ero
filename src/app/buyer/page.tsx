"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Gavel,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { StatusBadge } from "@/components/StatusBadge";
import {
  apiFetch,
  ApiClientError,
  generateIdempotencyKey,
} from "@/lib/api-client";
import { formatCents, formatDateTime } from "@/lib/format";
import type { BuyerBidDto, OrderDto } from "@/lib/types";

export default function BuyerWorkbenchPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"bids" | "orders">("bids");
  const [bids, setBids] = useState<BuyerBidDto[]>([]);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role === "ADMIN") return;
    setLoading(true);
    setError(null);
    try {
      const [bidsRes, ordersRes] = await Promise.all([
        apiFetch<{ items: BuyerBidDto[] }>("/api/buyer/bids?page=1&pageSize=30"),
        apiFetch<{ items: OrderDto[] }>("/api/orders?page=1&pageSize=30"),
      ]);
      setBids(bidsRes.data.items);
      // Filter to orders where current user is the winning buyer
      setOrders(ordersRes.data.items.filter((o) => o.buyerId === user.id));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "加载买家数据失败",
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading && user && user.role !== "ADMIN") {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user, loadData]);

  const handlePayOrder = async (orderId: string) => {
    setPayingOrderId(orderId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/orders/${orderId}/pay`, {
        method: "POST",
        idempotencyKey: generateIdempotencyKey("pay"),
      });
      setNotice("模拟支付确认成功！订单已标记为 PAID，关联拍品已进入 SETTLED 终态。");
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "支付确认失败",
      );
    } finally {
      setPayingOrderId(null);
    }
  };

  if (authLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10">
        <div className="h-64 animate-pulse rounded-xl bg-[#EDEAE2]" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-xl font-bold">请先登录查看买家中心</h1>
          <Link
            href="/login?next=/buyer"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            前往登录
          </Link>
        </div>
      </main>
    );
  }

  if (user.role === "ADMIN") {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-xl font-bold">管理员账号不参与买家竞标</h1>
          <p className="mt-2 text-sm text-[#54534E]">
            请前往管理员审核治理台管理拍品审核、结拍与审计日志。
          </p>
          <Link
            href="/admin"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            进入审核治理台
          </Link>
        </div>
      </main>
    );
  }

  const leadingAuctionCount = new Set(
    bids.filter((b) => b.isLeadingAuction).map((b) => b.auctionId),
  ).size;
  const pendingOrdersCount = orders.filter(
    (o) => o.status === "PENDING_PAYMENT",
  ).length;
  const paidOrdersCount = orders.filter((o) => o.status === "PAID").length;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141413] sm:text-3xl">
            买家中心
          </h1>
          <p className="mt-1 text-sm text-[#54534E]">
            追踪实时出价领先状态，并对已结拍中标订单完成幂等支付确认。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2 text-xs font-semibold text-[#141413] hover:bg-[#F3F1EC]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          刷新数据
        </button>
      </header>

      {/* Metrics Strip */}
      <section className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { label: "累计出价次数", value: String(bids.length) },
          { label: "当前领先场次", value: String(leadingAuctionCount) },
          { label: "待支付中标单", value: String(pendingOrdersCount) },
          { label: "已结算完成单", value: String(paidOrdersCount) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[#E6E3DC] bg-white p-4"
          >
            <div className="text-xs font-medium text-[#87857E]">{kpi.label}</div>
            <div className="font-mono-num mt-1.5 text-2xl font-bold text-[#141413]">
              {kpi.value}
            </div>
          </div>
        ))}
      </section>

      {error && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#C6E6D8] bg-[#EBF6F1] px-4 py-3 text-xs font-medium text-[#0F6B4A]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="mt-6 flex items-center gap-2 border-b border-[#E6E3DC]">
        <button
          type="button"
          id="buyer-tab-bids"
          onClick={() => setTab("bids")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
            tab === "bids"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E] hover:text-[#141413]"
          }`}
        >
          <Gavel className="h-4 w-4" />
          我的出价记录 ({bids.length})
        </button>
        <button
          type="button"
          id="buyer-tab-orders"
          onClick={() => setTab("orders")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
            tab === "orders"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E] hover:text-[#141413]"
          }`}
        >
          <CreditCard className="h-4 w-4" />
          中标订单 ({orders.length})
          {pendingOrdersCount > 0 && (
            <span className="rounded-full bg-[#FEF5E7] px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
              {pendingOrdersCount} 待付
            </span>
          )}
        </button>
      </div>

      {/* Tab Content */}
      <section className="mt-5">
        {loading ? (
          <div className="h-48 animate-pulse rounded-xl bg-[#EDEAE2]" />
        ) : tab === "bids" ? (
          bids.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white py-14 text-center">
              <p className="text-sm font-semibold text-[#141413]">
                你还没有任何出价记录
              </p>
              <Link
                href="/"
                className="mt-4 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6]"
              >
                去拍品大厅看看
              </Link>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E6E3DC] bg-[#FAF9F6] text-xs font-semibold text-[#54534E]">
                    <tr>
                      <th className="px-4 py-3">拍品</th>
                      <th className="px-4 py-3">拍品状态</th>
                      <th className="px-4 py-3">我的出价</th>
                      <th className="px-4 py-3">当前最高</th>
                      <th className="px-4 py-3">竞价结果</th>
                      <th className="px-4 py-3">时间</th>
                      <th className="px-4 py-3 text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE6] text-xs">
                    {bids.map((b) => (
                      <tr key={b.id} className="hover:bg-[#FAF9F6]">
                        <td className="max-w-xs px-4 py-3 font-semibold text-[#141413]">
                          <div className="truncate">{b.auctionTitle}</div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={b.auctionStatus} />
                        </td>
                        <td className="font-mono-num px-4 py-3 font-bold text-[#141413]">
                          {formatCents(b.amountCents)}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-[#54534E]">
                          {formatCents(b.currentPriceCents)}
                        </td>
                        <td className="px-4 py-3">
                          {b.isHighestBid ? (
                            <span className="rounded bg-[#EBF6F1] px-2 py-0.5 font-semibold text-[#0F6B4A]">
                              最高出价
                            </span>
                          ) : b.isLeadingAuction ? (
                            <span className="rounded bg-[#F3F1EC] px-2 py-0.5 font-medium text-[#54534E]">
                              已由本人后续更高出价领先
                            </span>
                          ) : (
                            <span className="rounded bg-[#FEF2F2] px-2 py-0.5 font-medium text-[#B91C1C]">
                              已被超越
                            </span>
                          )}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-[#87857E]">
                          {formatDateTime(b.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/auctions/${b.auctionId}`}
                            className="inline-flex items-center gap-0.5 font-semibold text-[#141413] hover:text-[#0F6B4A]"
                          >
                            竞拍室
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : orders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white py-14 text-center text-sm text-[#87857E]">
            暂无中标订单。拍品结拍并达标成交后将自动生成订单。
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={order.status} />
                    <span className="font-mono-num text-[11px] text-[#87857E]">
                      订单号 {order.id.slice(0, 8)}
                    </span>
                  </div>
                  <Link
                    href={`/auctions/${order.auctionId}`}
                    className="block text-base font-bold text-[#141413] hover:text-[#0F6B4A]"
                  >
                    {order.auctionTitle}
                  </Link>
                  <p className="text-xs text-[#54534E]">
                    卖家：{order.sellerName} · 支付截止：
                    {formatDateTime(order.paymentDueAt)}
                    {order.paidAt && ` · 实付时间：${formatDateTime(order.paidAt)}`}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-right">
                    <div className="text-[11px] text-[#87857E]">成交总额</div>
                    <div className="font-mono-num text-xl font-bold text-[#141413]">
                      {formatCents(order.finalPriceCents)}
                    </div>
                  </div>
                  {order.status === "PENDING_PAYMENT" && (
                    <button
                      type="button"
                      id={`pay-order-${order.id}`}
                      disabled={payingOrderId === order.id}
                      onClick={() => void handlePayOrder(order.id)}
                      className="rounded-lg bg-[#0F6B4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0B5339] disabled:opacity-50"
                    >
                      {payingOrderId === order.id ? "结算中..." : "模拟支付并结算"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
