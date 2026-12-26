"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { LiveCountdown } from "@/components/LiveCountdown";
import { StatusBadge } from "@/components/StatusBadge";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { AUCTION_CATEGORIES, ITEM_CONDITIONS } from "@/lib/constants";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  formatCents,
  formatDateTime,
  STUDIO_IMAGE_PRESETS,
} from "@/lib/format";
import type { AuctionDto, OrderDto } from "@/lib/types";

interface ListingFormState {
  title: string;
  description: string;
  category: (typeof AUCTION_CATEGORIES)[number];
  condition: (typeof ITEM_CONDITIONS)[number];
  imageUrl: string;
  startPriceDollars: string;
  minIncrementDollars: string;
  reservePriceDollars: string;
  durationMinutes: string;
}

const DEFAULT_FORM: ListingFormState = {
  title: "",
  description: "",
  category: "SNEAKERS",
  condition: "NEW_SEALED",
  imageUrl: STUDIO_IMAGE_PRESETS[0].value,
  startPriceDollars: "500",
  minIncrementDollars: "25",
  reservePriceDollars: "",
  durationMinutes: "60",
};

export default function SellerWorkbenchPage() {
  const { user, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<"listings" | "orders">("listings");
  const [auctions, setAuctions] = useState<AuctionDto[]>([]);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingAuctionId, setEditingAuctionId] = useState<string | null>(null);
  const [form, setForm] = useState<ListingFormState>(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "SELLER") return;
    setLoading(true);
    setError(null);
    try {
      const [auctionsRes, ordersRes] = await Promise.all([
        apiFetch<{ items: AuctionDto[] }>(
          "/api/seller/auctions?page=1&pageSize=50",
        ),
        apiFetch<{ items: OrderDto[] }>("/api/orders?page=1&pageSize=30"),
      ]);
      setAuctions(auctionsRes.data.items);
      setOrders(ordersRes.data.items.filter((o) => o.sellerId === user.id));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "加载卖家工作台数据失败",
      );
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading && user?.role === "SELLER") {
      void loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user, loadData]);

  const openCreateForm = () => {
    setEditingAuctionId(null);
    setForm(DEFAULT_FORM);
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const openEditForm = (auction: AuctionDto) => {
    setEditingAuctionId(auction.id);
    setForm({
      title: auction.title,
      description: auction.description,
      category: (AUCTION_CATEGORIES.includes(
        auction.category as (typeof AUCTION_CATEGORIES)[number],
      )
        ? auction.category
        : "SNEAKERS") as (typeof AUCTION_CATEGORIES)[number],
      condition: (ITEM_CONDITIONS.includes(
        auction.condition as (typeof ITEM_CONDITIONS)[number],
      )
        ? auction.condition
        : "NEW_SEALED") as (typeof ITEM_CONDITIONS)[number],
      imageUrl: auction.imageUrl ?? "",
      startPriceDollars: String(auction.startPriceCents / 100),
      minIncrementDollars: String(auction.minIncrementCents / 100),
      reservePriceDollars:
        auction.reservePriceCents != null
          ? String(auction.reservePriceCents / 100)
          : "",
      durationMinutes: String(auction.durationMinutes),
    });
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const startPriceCents = Math.round(Number(form.startPriceDollars) * 100);
    const minIncrementCents = Math.round(Number(form.minIncrementDollars) * 100);
    const reservePriceCents =
      form.reservePriceDollars.trim() !== ""
        ? Math.round(Number(form.reservePriceDollars) * 100)
        : null;
    const durationMinutes = Number(form.durationMinutes);

    setSaving(true);
    try {
      const payload = {
        title: form.title,
        description: form.description,
        category: form.category,
        condition: form.condition,
        imageUrl: form.imageUrl.trim() || null,
        startPriceCents,
        minIncrementCents,
        reservePriceCents,
        durationMinutes,
      };

      if (editingAuctionId) {
        await apiFetch(`/api/auctions/${editingAuctionId}`, {
          method: "PATCH",
          body: payload,
        });
        setNotice("草稿修改已保存。确认无误后请点击「提交审核」。");
      } else {
        await apiFetch("/api/auctions", {
          method: "POST",
          body: payload,
        });
        setNotice("新拍品草稿已创建！你可以在下方列表提交给管理员审核上架。");
      }

      setShowForm(false);
      setEditingAuctionId(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "保存拍品草稿失败",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitForReview = async (auctionId: string) => {
    setActionId(auctionId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/auctions/${auctionId}/submit`, { method: "POST" });
      setNotice("拍品已提交审核（PENDING_REVIEW），等待管理员审批开拍。");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "提交审核失败");
    } finally {
      setActionId(null);
    }
  };

  const handleCancelAuction = async (auctionId: string) => {
    setActionId(auctionId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/auctions/${auctionId}/cancel`, {
        method: "POST",
        body: { reason: "Seller cancelled from workbench" },
      });
      setNotice("拍品已撤销（CANCELLED）。");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "撤销拍品失败");
    } finally {
      setActionId(null);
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
          <h1 className="text-xl font-bold">请先以卖家身份登录</h1>
          <Link
            href="/login?next=/seller"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            前往登录
          </Link>
        </div>
      </main>
    );
  }

  if (user.role !== "SELLER") {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-8">
          <h1 className="text-xl font-bold">仅限卖家角色访问卖家工作台</h1>
          <p className="mt-2 text-sm text-[#54534E]">
            当前登录账号为 {user.role}，如需发布拍品请切换至卖家演示账号（如{" "}
            <code>seller1@ero.local</code>）。
          </p>
          <Link
            href="/login"
            className="mt-5 inline-flex rounded-lg bg-[#141413] px-4 py-2 text-sm font-medium text-[#FAF9F6]"
          >
            切换账号
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#141413] sm:text-3xl">
            卖家工作台
          </h1>
          <p className="mt-1 text-sm text-[#54534E]">
            发布稀缺藏品草稿、提交平台审核上架、追踪实时出价与成交佣金结算。
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2 text-xs font-semibold text-[#141413] hover:bg-[#F3F1EC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
          <button
            type="button"
            id="seller-new-auction-btn"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6] hover:bg-[#2B2B29]"
          >
            <Plus className="h-4 w-4" />
            发布新拍品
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

      {/* Create / Edit Draft Form */}
      {showForm && (
        <section className="mt-6 rounded-xl border border-[#D2CEC4] bg-white p-6">
          <div className="flex items-center justify-between border-b border-[#F0EDE6] pb-3.5">
            <h2 className="text-base font-bold text-[#141413]">
              {editingAuctionId ? "编辑拍品草稿" : "创建新拍品（DRAFT）"}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs font-medium text-[#87857E] hover:text-[#141413]"
            >
              收起表单
            </button>
          </div>

          <form
            onSubmit={handleSaveDraft}
            className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <label
                htmlFor="seller-title"
                className="block text-xs font-semibold text-[#54534E]"
              >
                拍品标题
              </label>
              <input
                id="seller-title"
                type="text"
                required
                minLength={4}
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="例如：Nike SB Dunk Low Grateful Dead Green Bear (US 10)"
                className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-sm focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="seller-category"
                className="block text-xs font-semibold text-[#54534E]"
              >
                品类
              </label>
              <select
                id="seller-category"
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value as ListingFormState["category"],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
              >
                {AUCTION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat] ?? cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="seller-condition"
                className="block text-xs font-semibold text-[#54534E]"
              >
                成色
              </label>
              <select
                id="seller-condition"
                value={form.condition}
                onChange={(e) =>
                  setForm({
                    ...form,
                    condition: e.target.value as ListingFormState["condition"],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
              >
                {ITEM_CONDITIONS.map((cond) => (
                  <option key={cond} value={cond}>
                    {CONDITION_LABELS[cond] ?? cond}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="seller-start-price"
                className="block text-xs font-semibold text-[#54534E]"
              >
                起拍价（USD）
              </label>
              <input
                id="seller-start-price"
                type="number"
                required
                min={1}
                step="1"
                value={form.startPriceDollars}
                onChange={(e) =>
                  setForm({ ...form, startPriceDollars: e.target.value })
                }
                className="font-mono-num mt-1.5 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-sm focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="seller-min-inc"
                className="block text-xs font-semibold text-[#54534E]"
              >
                最小加价幅度（USD）
              </label>
              <input
                id="seller-min-inc"
                type="number"
                required
                min={1}
                step="1"
                value={form.minIncrementDollars}
                onChange={(e) =>
                  setForm({ ...form, minIncrementDollars: e.target.value })
                }
                className="font-mono-num mt-1.5 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-sm focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="seller-reserve"
                className="block text-xs font-semibold text-[#54534E]"
              >
                可选保留价（USD，对买家严格保密）
              </label>
              <input
                id="seller-reserve"
                type="number"
                min={1}
                step="1"
                value={form.reservePriceDollars}
                onChange={(e) =>
                  setForm({ ...form, reservePriceDollars: e.target.value })
                }
                placeholder="留空表示无保留价"
                className="font-mono-num mt-1.5 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-sm focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="seller-duration"
                className="block text-xs font-semibold text-[#54534E]"
              >
                竞拍时长（分钟，支持 2 分钟演示防狙击）
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="seller-duration"
                  type="number"
                  required
                  min={1}
                  max={43200}
                  value={form.durationMinutes}
                  onChange={(e) =>
                    setForm({ ...form, durationMinutes: e.target.value })
                  }
                  className="font-mono-num w-28 rounded-lg border border-[#D2CEC4] px-3 py-2 text-sm focus:border-[#141413] focus:outline-none"
                />
                <div className="flex flex-wrap gap-1">
                  {[2, 15, 60, 360].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() =>
                        setForm({ ...form, durationMinutes: String(mins) })
                      }
                      className="rounded border border-[#E6E3DC] bg-[#FAF9F6] px-2 py-1 text-[11px] font-medium text-[#54534E] hover:border-[#141413]"
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="seller-image"
                className="block text-xs font-semibold text-[#54534E]"
              >
                拍品主图（支持选用内置棚拍图或自定义 URL）
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {STUDIO_IMAGE_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setForm({ ...form, imageUrl: preset.value })}
                    className={`rounded border px-2.5 py-1 text-[11px] font-medium ${
                      form.imageUrl === preset.value
                        ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                        : "border-[#E6E3DC] bg-[#FAF9F6] text-[#54534E]"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                id="seller-image"
                type="text"
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                placeholder="/images/auctions/sneaker.jpg 或 https://..."
                className="mt-2 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-xs text-[#54534E] focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="seller-description"
                className="block text-xs font-semibold text-[#54534E]"
              >
                藏品详述与附件说明
              </label>
              <textarea
                id="seller-description"
                required
                minLength={10}
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="请说明成色细节、原盒附件、鉴定凭证或序列号信息..."
                className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] px-3.5 py-2 text-sm focus:border-[#141413] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 sm:col-span-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-[#D2CEC4] bg-white px-4 py-2 text-xs font-semibold text-[#54534E]"
              >
                取消
              </button>
              <button
                type="submit"
                id="seller-save-draft-btn"
                disabled={saving}
                className="rounded-lg bg-[#141413] px-5 py-2 text-xs font-semibold text-[#FAF9F6] hover:bg-[#0F6B4A] disabled:opacity-50"
              >
                {saving
                  ? "保存中..."
                  : editingAuctionId
                    ? "保存草稿修改"
                    : "创建为草稿 (DRAFT)"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Tabs */}
      <div className="mt-6 flex items-center gap-2 border-b border-[#E6E3DC]">
        <button
          type="button"
          onClick={() => setTab("listings")}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === "listings"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E]"
          }`}
        >
          我的拍品 ({auctions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("orders")}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === "orders"
              ? "border-[#141413] text-[#141413]"
              : "border-transparent text-[#87857E]"
          }`}
        >
          已售出订单 ({orders.length})
        </button>
      </div>

      {/* Content */}
      <section className="mt-5">
        {loading ? (
          <div className="h-48 animate-pulse rounded-xl bg-[#EDEAE2]" />
        ) : tab === "listings" ? (
          auctions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white py-14 text-center">
              <p className="text-sm font-semibold text-[#141413]">
                尚未发布任何拍品
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="mt-4 rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6]"
              >
                发布第一件拍品
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {auctions.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 lg:flex-row lg:items-center"
                >
                  <div className="flex min-w-0 items-start gap-4">
                    <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#F3F1EC]">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={item.status} />
                        <span className="text-xs text-[#87857E]">
                          {CATEGORY_LABELS[item.category] ?? item.category} ·{" "}
                          {item.durationMinutes} 分钟
                        </span>
                      </div>
                      <h3 className="truncate text-base font-bold text-[#141413]">
                        {item.title}
                      </h3>
                      <div className="font-mono-num flex flex-wrap items-center gap-3 text-xs text-[#54534E]">
                        <span>当前：{formatCents(item.currentPriceCents)}</span>
                        <span>起拍：{formatCents(item.startPriceCents)}</span>
                        <span>
                          保留价：
                          {item.reservePriceCents != null
                            ? formatCents(item.reservePriceCents)
                            : "无"}
                        </span>
                        <span>{item.bidCount} 次出价</span>
                        {item.status === "ACTIVE" && (
                          <LiveCountdown
                            endsAt={item.endsAt}
                            status={item.status}
                            compact
                          />
                        )}
                      </div>
                      {item.reviewNote && (
                        <div className="mt-1.5 rounded bg-[#FEF5E7] px-2.5 py-1 text-xs text-[#B45309]">
                          管理员审核备注：{item.reviewNote}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    {item.status === "DRAFT" && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D2CEC4] bg-white px-3 py-1.5 text-xs font-semibold text-[#141413] hover:bg-[#F3F1EC]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          编辑
                        </button>
                        <button
                          type="button"
                          disabled={actionId === item.id}
                          onClick={() => void handleSubmitForReview(item.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0F6B4A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B5339] disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          提交审核
                        </button>
                      </>
                    )}

                    {(item.status === "DRAFT" ||
                      item.status === "PENDING_REVIEW" ||
                      (item.status === "ACTIVE" && item.bidCount === 0)) && (
                      <button
                        type="button"
                        disabled={actionId === item.id}
                        onClick={() => void handleCancelAuction(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        撤销
                      </button>
                    )}

                    <Link
                      href={`/auctions/${item.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold text-[#141413] hover:bg-white"
                    >
                      查看详情
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : orders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white py-14 text-center text-sm text-[#87857E]">
            暂无售出成交订单。
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => (
              <div
                key={order.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E3DC] bg-white p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={order.status} />
                    <span className="font-mono-num text-[11px] text-[#87857E]">
                      {formatDateTime(order.createdAt)}
                    </span>
                  </div>
                  <div className="text-base font-bold text-[#141413]">
                    {order.auctionTitle}
                  </div>
                  <div className="text-xs text-[#54534E]">
                    中标买家：{order.buyerName}
                  </div>
                </div>
                <div className="font-mono-num grid grid-cols-3 gap-4 text-right text-xs">
                  <div>
                    <div className="text-[#87857E]">落槌成交价</div>
                    <div className="mt-0.5 font-bold text-[#141413]">
                      {formatCents(order.finalPriceCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#87857E]">平台佣金 (5%)</div>
                    <div className="mt-0.5 font-semibold text-[#B45309]">
                      -{formatCents(order.platformFeeCents)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#87857E]">预计净入账</div>
                    <div className="mt-0.5 font-bold text-[#0F6B4A]">
                      {formatCents(order.sellerPayoutCents)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
