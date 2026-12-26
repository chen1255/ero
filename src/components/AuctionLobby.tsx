"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { AUCTION_CATEGORIES } from "@/lib/constants";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { CATEGORY_LABELS } from "@/lib/format";
import type { AuctionDto, PaginationMeta } from "@/lib/types";
import { AuctionCard } from "./AuctionCard";
import { useAuth } from "./AuthProvider";

type PublicStatusTab = "ACTIVE" | "ENDED" | "SETTLED";
type SortOption = "ending_soon" | "newest" | "price_desc" | "price_asc";

export function AuctionLobby() {
  const { user } = useAuth();
  const [status, setStatus] = useState<PublicStatusTab>("ACTIVE");
  const [category, setCategory] = useState<string>("");
  const [sort, setSort] = useState<SortOption>("ending_soon");
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<AuctionDto[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAuctions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status,
        sort,
        page: String(page),
        pageSize: "12",
      });
      if (category) params.set("category", category);
      if (query.trim()) params.set("q", query.trim());

      const res = await apiFetch<{
        items: AuctionDto[];
        pagination: PaginationMeta;
      }>(`/api/auctions?${params.toString()}`);

      if (res.serverTime) {
        const serverMs = Date.parse(res.serverTime);
        if (!Number.isNaN(serverMs)) {
          setServerOffsetMs(serverMs - Date.now());
        }
      }
      setItems(res.data.items);
      setPagination(res.data.pagination);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "加载拍品列表失败",
      );
    } finally {
      setLoading(false);
    }
  }, [status, category, sort, query, page]);

  useEffect(() => {
    void loadAuctions();
  }, [loadAuctions]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQuery(searchInput);
  };

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Editorial Masthead */}
      <section className="flex flex-col justify-between gap-6 border-b border-[#E6E3DC] pb-7 lg:flex-row lg:items-end">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold tracking-tight text-[#141413] sm:text-4xl">
            稀缺藏品实时竞拍大厅
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#54534E] sm:text-[15px]">
            每一笔出价均经由 PostgreSQL 行级锁串行化校验、幂等防重与最后 30 秒防狙击顺延保护，通过 SSE 毫秒级同步至全部在线买家。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!user ? (
            <Link
              href="/login"
              className="rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2A2A28]"
            >
              登录体验多方角色
            </Link>
          ) : user.role === "SELLER" ? (
            <Link
              href="/seller"
              className="rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2A2A28]"
            >
              发布新拍品
            </Link>
          ) : user.role === "ADMIN" ? (
            <Link
              href="/admin"
              className="rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2A2A28]"
            >
              进入审核治理台
            </Link>
          ) : (
            <Link
              href="/buyer"
              className="rounded-lg border border-[#D2CEC4] bg-white px-4 py-2.5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F3F1EC]"
            >
              查看我的出价与订单
            </Link>
          )}
          <button
            type="button"
            id="lobby-refresh-btn"
            onClick={() => void loadAuctions()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2.5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F3F1EC]"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            刷新
          </button>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section className="mt-6 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
          {/* Status tabs */}
          <div
            role="tablist"
            aria-label="拍品状态筛选"
            className="inline-flex w-fit rounded-lg border border-[#E6E3DC] bg-[#F3F1EC] p-1"
          >
            {(
              [
                { value: "ACTIVE", label: "正在热拍" },
                { value: "ENDED", label: "已结拍待结算" },
                { value: "SETTLED", label: "已成交归档" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={status === tab.value}
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  status === tab.value
                    ? "bg-white text-[#141413] shadow-xs"
                    : "text-[#54534E] hover:text-[#141413]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search & Sort */}
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2.5">
            <form
              onSubmit={handleSearchSubmit}
              className="relative flex min-w-[220px] flex-1 items-center md:max-w-xs"
            >
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#87857E]" />
              <input
                id="lobby-search-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索拍品名称或关键词..."
                className="w-full rounded-lg border border-[#E6E3DC] bg-white py-2 pl-9 pr-3 text-sm text-[#141413] placeholder:text-[#87857E] focus:border-[#141413] focus:outline-none"
              />
            </form>

            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E3DC] bg-white px-2.5 py-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#87857E]" />
              <select
                id="lobby-sort-select"
                aria-label="排序方式"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortOption);
                  setPage(1);
                }}
                className="bg-transparent text-xs font-medium text-[#141413] focus:outline-none"
              >
                <option value="ending_soon">即将结拍优先</option>
                <option value="newest">最新上架</option>
                <option value="price_desc">当前价从高到低</option>
                <option value="price_asc">当前价从低到高</option>
              </select>
            </div>
          </div>
        </div>

        {/* Category filter chips */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCategory("");
              setPage(1);
            }}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              category === ""
                ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                : "border-[#E6E3DC] bg-white text-[#54534E] hover:border-[#C7C2B6] hover:text-[#141413]"
            }`}
          >
            全部品类
          </button>
          {AUCTION_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                category === cat
                  ? "border-[#141413] bg-[#141413] text-[#FAF9F6]"
                  : "border-[#E6E3DC] bg-white text-[#54534E] hover:border-[#C7C2B6] hover:text-[#141413]"
              }`}
            >
              {CATEGORY_LABELS[cat] ?? cat}
            </button>
          ))}
        </div>
      </section>

      {/* Catalog Grid */}
      <section className="mt-7">
        {error && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-[#E6E3DC] bg-white"
              >
                <div className="aspect-[4/3] animate-pulse bg-[#EDEAE2]" />
                <div className="space-y-3 p-4">
                  <div className="h-3 w-24 animate-pulse rounded bg-[#EDEAE2]" />
                  <div className="h-5 w-4/5 animate-pulse rounded bg-[#EDEAE2]" />
                  <div className="h-8 w-32 animate-pulse rounded bg-[#EDEAE2]" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D2CEC4] bg-white px-6 py-16 text-center">
            <p className="text-base font-semibold text-[#141413]">
              当前筛选条件下暂无拍品
            </p>
            <p className="mt-1.5 text-sm text-[#87857E]">
              可以切换拍品状态、清空关键词，或使用卖家账号发布新拍品并由管理员审核上架。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((auction) => (
              <AuctionCard
                key={auction.id}
                auction={auction}
                serverOffsetMs={serverOffsetMs}
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="mt-8 flex items-center justify-between border-t border-[#E6E3DC] pt-5 text-sm">
            <span className="text-[#87857E]">
              共 {pagination.total} 件拍品 · 第 {pagination.page} /{" "}
              {pagination.totalPages} 页
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-[#D2CEC4] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() =>
                  setPage((p) => Math.min(pagination.totalPages, p + 1))
                }
                className="rounded-md border border-[#D2CEC4] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
