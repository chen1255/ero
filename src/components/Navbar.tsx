"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Gavel,
  LogOut,
  ShieldCheck,
  ShoppingBag,
  Store,
  UserCircle2,
} from "lucide-react";
import { ROLE_LABELS } from "@/lib/format";
import { useAuth } from "./AuthProvider";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.push("/");
    router.refresh();
  };

  const navLinkClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
      active
        ? "bg-[#141413] text-[#FAF9F6]"
        : "text-[#54534E] hover:bg-[#F3F1EC] hover:text-[#141413]"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-[#E6E3DC] bg-[#FAF9F6]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            id="nav-brand"
            className="flex items-center gap-2.5 text-[#141413] transition-opacity hover:opacity-80"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[#141413] text-[#FAF9F6]">
              <Gavel className="h-4 w-4" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-sm font-bold tracking-[0.14em] uppercase">
                ERO EXCHANGE
              </span>
              <span className="mt-0.5 text-[10px] tracking-[0.06em] text-[#87857E]">
                LIVE COLLECTOR AUCTION
              </span>
            </span>
          </Link>

          <nav
            aria-label="主导航"
            className="hidden items-center gap-1 md:flex"
          >
            <Link
              href="/"
              id="nav-lobby"
              className={navLinkClass(
                pathname === "/" || pathname.startsWith("/auctions"),
              )}
            >
              拍品大厅
            </Link>

            {user && (user.role === "BUYER" || user.role === "SELLER") && (
              <Link
                href="/buyer"
                id="nav-buyer"
                className={navLinkClass(pathname.startsWith("/buyer"))}
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                买家中心
              </Link>
            )}

            {user && user.role === "SELLER" && (
              <Link
                href="/seller"
                id="nav-seller"
                className={navLinkClass(pathname.startsWith("/seller"))}
              >
                <Store className="h-3.5 w-3.5" />
                卖家工作台
              </Link>
            )}

            {user && user.role === "ADMIN" && (
              <Link
                href="/admin"
                id="nav-admin"
                className={navLinkClass(pathname.startsWith("/admin"))}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                审核治理台
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {loading ? (
            <div className="h-8 w-28 animate-pulse rounded-md bg-[#EDEAE2]" />
          ) : user ? (
            <>
              <div className="hidden items-center gap-2 rounded-md border border-[#E6E3DC] bg-white px-3 py-1.5 sm:flex">
                <UserCircle2 className="h-4 w-4 text-[#54534E]" />
                <span className="text-xs font-semibold text-[#141413]">
                  {user.displayName}
                </span>
                <span className="rounded bg-[#F3F1EC] px-1.5 py-0.5 text-[11px] font-medium text-[#54534E]">
                  {ROLE_LABELS[user.role] ?? user.role}
                </span>
              </div>
              <button
                type="button"
                id="nav-logout-btn"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#D2CEC4] bg-white px-3 py-1.5 text-xs font-medium text-[#141413] transition-colors hover:bg-[#F3F1EC]"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                id="nav-login-link"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-[#54534E] transition-colors hover:bg-[#F3F1EC] hover:text-[#141413]"
              >
                登录
              </Link>
              <Link
                href="/register"
                id="nav-register-link"
                className="rounded-md bg-[#141413] px-3.5 py-1.5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2B2B29]"
              >
                注册账号
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Mobile secondary navigation */}
      <nav
        aria-label="移动端导航"
        className="flex items-center gap-1 overflow-x-auto border-t border-[#E6E3DC] px-4 py-2 md:hidden"
      >
        <Link
          href="/"
          className={navLinkClass(
            pathname === "/" || pathname.startsWith("/auctions"),
          )}
        >
          拍品大厅
        </Link>
        {user && (user.role === "BUYER" || user.role === "SELLER") && (
          <Link
            href="/buyer"
            className={navLinkClass(pathname.startsWith("/buyer"))}
          >
            买家中心
          </Link>
        )}
        {user && user.role === "SELLER" && (
          <Link
            href="/seller"
            className={navLinkClass(pathname.startsWith("/seller"))}
          >
            卖家工作台
          </Link>
        )}
        {user && user.role === "ADMIN" && (
          <Link
            href="/admin"
            className={navLinkClass(pathname.startsWith("/admin"))}
          >
            审核治理台
          </Link>
        )}
      </nav>
    </header>
  );
}
