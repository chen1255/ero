"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ClipboardList,
  Gavel,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { LiveCountdown } from "@/components/LiveCountdown";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { AUCTION_STATUSES } from "@/lib/constants";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  formatCents,
  formatDateTime,
  STATUS_LABELS,
} from "@/lib/format";
import type { AuctionDto, AuditLogDto } from "@/lib/types";

type AdminTab = "pending" | "all" | "audit";

export default function AdminConsolePage() {
  const { user, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<AdminTab>("pending");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [pendingAuctions, setPendingAuctions] = useState<AuctionDto[]>([]);
  const [allAuctions, setAllAuctions] = useState<AuctionDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "ADMIN") return;
    setLoading(true);
    setError(null);
    try {
      const allParams = new URLSearchParams({ page: "1", pageSize: "50" });
      if (statusFilter) allParams.set("status", statusFilter);

      const [pendingRes, allRes, auditRes] = await Promise.all([
        apiFetch<{ items: AuctionDto[] }>(
          "/api/admin/auctions?status=PENDING_REVIEW&page=1&pageSize=50",
        ),
        apiFetch<{ items: AuctionDto[] }>(
          `/api/admin/auctions?${allParams.toString()}`,
        ),
        apiFetch<{ items: AuditLogDto[] }>(
          "/api/admin/audit-logs?page=1&pageSize=40",
        ),
      ]);

      setPendingAuctions(pendingRes.data.items);
      setAllAuctions(allRes.data.items);
      setAuditLogs(auditRes.data.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "加载管理台数据失败",
      );
    } finally {
      setLoading(false);
    }
  }, [user, statusFilter]);

  useEffect(() => {
    if (!authLoading && user?.role === "ADMIN") {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user, loadData]);

  const handleApprove = async (auctionId: string) => {
    setBusyId(auctionId);
    setError(null);
    setNotice(null);
    try {
      const note = notesById[auctionId]?.trim() || "Approved by admin";
      await apiFetch(`/api/admin/auctions/${auctionId}/approve`, {
        method: "POST",
        body: { note },
      });
      setNotice("审核通过！拍品已立即进入 ACTIVE 状态并开始倒计时。");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "审核通过失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (
    auctionId: string,
    mode: "RETURN_TO_DRAFT" | "CANCEL",
  ) => {
    const reason = notesById[auctionId]?.trim() ?? "";
    if (reason.length < 3) {
      setError("驳回或拒审时必须填写至少 3 个字符的审核理由。");
      return;
    }

    setBusyId(auctionId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/admin/auctions/${auctionId}/reject`, {
        method: "POST",
        body: { mode, reason },
      });
      setNotice(
        mode === "RETURN_TO_DRAFT"
          ? "已退回卖家草稿（DRAFT），卖家可根据备注修改后重新提审。"
          : "已拒审并终止拍品（CANCELLED），审计日志已入账。",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "驳回操作失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminCancel = async (auctionId: string) => {
    const reason = notesById[auctionId]?.trim() ?? "";
    if (reason.length < 3) {
      setError("平台管理员紧急撤拍必须填写至少 3 个字符的风控理由。");
      return;
    }

    setBusyId(auctionId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/auctions/${auctionId}/cancel`, {
        method: "POST",
        body: { reason },
      });
      setNotice("已强制撤拍并同步广播至在线竞拍室，审计日志已记录。");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "强制撤拍失败");
    } finally {
      setBusyId(null);
    }
  };

  const handleSettleExpired = async () => {
    setSettling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        processedCount: number;
        soldCount: number;
        unsoldCount: number;
      }>("/api/admin/auctions/settle-expired", {
        method: "POST",
        body: { limit: 50 },
      });
      const { processedCount, soldCount, unsoldCount } = res.data;
      setNotice(
        processedCount === 0
          ? "扫描完成：当前没有已到期且未结拍的 ACTIVE 拍品。"
          : `结拍扫描完成：共处理 ${processedCount} 件（成交生成订单 ${soldCount} 件，流拍归档 ${unsoldCount} 件）。`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "触发结拍扫描失败");
    } finally {
      setSettling(false);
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
          <h1 className="text-xl font-bold">请先以管理员身份登录</h1>
          <Link
            href="/login?next=/admin"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            前往登录
          </Link>
        </div>
      </main>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-xl font-bold">权限不足（403 RBAC 拦截）</h1>
          <p className="mt-2 text-sm text-[#54534E]">
            仅限平台管理员（ADMIN）访问审核治理台。你可以切换至{" "}
            <code>admin@ero.local</code> 体验审核与审计流程。
          </p>
          <Link
            href="/login"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            切换为管理员
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141413] sm:text-3xl">
            平台审核与风控治理台
          </h1>
          <p className="mt-1 text-sm text-[#54534E]">
            按 FIFO 审核待上架拍品、触发幂等结拍扫描（FOR UPDATE SKIP LOCKED）并回溯全站审计流水。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            id="admin-settle-btn"
            disabled={settling}
            onClick={() => void handleSettleExpired()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6] hover:bg-[#0F6B4A] disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5" />
            {settling ? "扫描结拍中..." : "一键扫描到期结拍"}
          </button>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2 text-xs font-semibold text-[#141413] hover:bg-[#F3F1EC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>
      </header>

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
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-[#E6E3DC]">
        <button
          type="button"
          id="admin-tab-pending"
          onClick={() => setTab("pending")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === "pending"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E]"
          }`}
        >
          <ShieldCheck className="h-4 w-4" />
          待审核队列 ({pendingAuctions.length})
        </button>
        <button
          type="button"
          id="admin-tab-all"
          onClick={() => setTab("all")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === "all"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E]"
          }`}
        >
          <Gavel className="h-4 w-4" />
          全站拍品监控 ({allAuctions.length})
        </button>
        <button
          type="button"
          id="admin-tab-audit"
          onClick={() => setTab("audit")}
          className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === "audit"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E]"
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          审计日志 ({auditLogs.length})
        </button>
      </div>

      {/* Tab Panel */}
      <section className="mt-5">
        {loading ? (
          <div className="h-48 animate-pulse rounded-xl bg-[#EDEAE2]" />
        ) : tab === "pending" ? (
          pendingAuctions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white py-14 text-center text-sm text-[#87857E]">
              当前没有待审核的拍品，队列已清空。
            </div>
          ) : (
            <div className="space-y-4">
              {pendingAuctions.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-[#E6E3DC] bg-white p-5"
                >
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex min-w-0 items-start gap-4">
                      <div className="h-24 w-32 shrink-0 overflow-hidden rounded-lg bg-[#F3F1EC]">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#87857E]">
                          <StatusBadge status={item.status} />
                          <span>卖家：{item.sellerName}</span>
                          <span>·</span>
                          <span>
                            {CATEGORY_LABELS[item.category] ?? item.category} /{" "}
                            {CONDITION_LABELS[item.condition] ?? item.condition}
                          </span>
                        </div>
                        <h2 className="text-base font-bold text-[#141413]">
                          {item.title}
                        </h2>
                        <p className="line-clamp-2 text-xs leading-relaxed text-[#54534E]">
                          {item.description}
                        </p>
                        <div className="font-mono-num flex flex-wrap gap-4 pt-1 text-xs font-medium text-[#141413]">
                          <span>起拍：{formatCents(item.startPriceCents)}</span>
                          <span>加价：{formatCents(item.minIncrementCents)}</span>
                          <span>
                            保留价：
                            {item.reservePriceCents != null
                              ? formatCents(item.reservePriceCents)
                              : "无"}
                          </span>
                          <span>时长：{item.durationMinutes} 分钟</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full flex-col gap-2.5 lg:w-80 lg:shrink-0">
                      <input
                        type="text"
                        placeholder="填写审核备注或驳回原因..."
                        value={notesById[item.id] ?? ""}
                        onChange={(e) =>
                          setNotesById({
                            ...notesById,
                            [item.id]: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[#D2CEC4] px-3 py-2 text-xs focus:border-[#141413] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          id={`approve-btn-${item.id}`}
                          disabled={busyId === item.id}
                          onClick={() => void handleApprove(item.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#0F6B4A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0B5339] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          通过并开拍
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() =>
                            void handleReject(item.id, "RETURN_TO_DRAFT")
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#F6D7A7] bg-[#FEF5E7] px-2.5 py-2 text-xs font-semibold text-[#B45309] hover:bg-[#FDEBD0] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          退回修改
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleReject(item.id, "CANCEL")}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          拒审
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : tab === "all" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStatusFilter("")}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  statusFilter === ""
                    ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                    : "border-[#E6E3DC] bg-white text-[#54534E]"
                }`}
              >
                全部状态
              </button>
              {AUCTION_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    statusFilter === st
                      ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                      : "border-[#E6E3DC] bg-white text-[#54534E]"
                  }`}
                >
                  {STATUS_LABELS[st] ?? st}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {allAuctions.map((item) => {
                const canForceCancel =
                  item.status !== "SETTLED" && item.status !== "CANCELLED";
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white p-4 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={item.status} />
                        <span className="text-xs text-[#87857E]">
                          卖家：{item.sellerName}
                        </span>
                        <span className="font-mono-num text-xs text-[#54534E]">
                          当前 {formatCents(item.currentPriceCents)} ·{" "}
                          {item.bidCount} 次出价
                        </span>
                        {item.status === "ACTIVE" && (
                          <LiveCountdown
                            endsAt={item.endsAt}
                            status={item.status}
                            compact
                          />
                        )}
                      </div>
                      <div className="truncate text-sm font-bold text-[#141413]">
                        {item.title}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                      {canForceCancel && (
                        <>
                          <input
                            type="text"
                            placeholder="撤拍理由（必填）"
                            value={notesById[item.id] ?? ""}
                            onChange={(e) =>
                              setNotesById({
                                ...notesById,
                                [item.id]: e.target.value,
                              })
                            }
                            className="w-44 rounded-lg border border-[#D2CEC4] px-2.5 py-1.5 text-xs focus:border-[#141413] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleAdminCancel(item.id)}
                            className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50"
                          >
                            风控撤拍
                          </button>
                        </>
                      )}
                      <Link
                        href={`/auctions/${item.id}`}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold text-[#141413]"
                      >
                        详情
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E3DC] bg-[#FAF9F6] font-semibold text-[#54534E]">
                  <tr>
                    <th className="px-4 py-3">时间</th>
                    <th className="px-4 py-3">操作人</th>
                    <th className="px-4 py-3">动作</th>
                    <th className="px-4 py-3">状态流转</th>
                    <th className="px-4 py-3">目标实体</th>
                    <th className="px-4 py-3">上下文备注</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE6]">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAF9F6]">
                      <td className="font-mono-num whitespace-nowrap px-4 py-3 text-[#87857E]">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-[#141413]">
                          {log.actorName}
                        </span>
                        <span className="ml-1.5 rounded bg-[#F3F1EC] px-1.5 py-0.5 text-[10px] text-[#54534E]">
                          {log.actorRole}
                        </span>
                      </td>
                      <td className="font-mono-num px-4 py-3 font-semibold text-[#141413]">
                        {log.action}
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-4 py-3 text-[#54534E]">
                        {log.fromState ?? "—"} → {log.toState ?? "—"}
                      </td>
                      <td className="font-mono-num px-4 py-3 text-[#54534E]">
                        {log.entityType}:{log.entityId.slice(0, 8)}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-[#54534E]">
                        {String(
                          log.metadata.reason ??
                            log.metadata.note ??
                            log.metadata.closeReason ??
                            "—",
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
