"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, KeyRound, LogIn } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import type { UserDto } from "@/lib/types";

const DEMO_ACCOUNTS = [
  { label: "买家 Alex", role: "BUYER", email: "buyer1@ero.local" },
  { label: "买家 Maya", role: "BUYER", email: "buyer2@ero.local" },
  { label: "卖家 KicksVault", role: "SELLER", email: "seller1@ero.local" },
  { label: "卖家 RetroLab", role: "SELLER", email: "seller2@ero.local" },
  { label: "平台管理员", role: "ADMIN", email: "admin@ero.local" },
] as const;

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setUserDirect } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeNextPath = (() => {
    const raw = searchParams.get("next");
    if (raw && raw.startsWith("/") && !raw.startsWith("//")) {
      return raw;
    }
    return null;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: UserDto }>("/api/auth/login", {
        method: "POST",
        body: { email, password },
      });
      setUserDirect(res.data.user);

      if (safeNextPath) {
        router.push(safeNextPath);
      } else if (res.data.user.role === "ADMIN") {
        router.push("/admin");
      } else if (res.data.user.role === "SELLER") {
        router.push("/seller");
      } else {
        router.push("/");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "登录失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-[0_8px_28px_-18px_rgba(20,20,19,0.16)] sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-[#87857E]">
          <KeyRound className="h-3.5 w-3.5" />
          Account Access
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#141413]">
          登录 ERO Exchange
        </h1>
        <p className="mt-1.5 text-sm text-[#54534E]">
          使用买家、卖家或管理员身份登录，服务端采用有状态 DB Session + HttpOnly Cookie 校验。
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-xs font-semibold text-[#54534E]"
            >
              邮箱地址
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer1@ero.local"
              className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2.5 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-[#54534E]"
            >
              密码
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2.5 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            id="login-submit-btn"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-semibold text-[#FAF9F6] transition-colors hover:bg-[#2B2B29] disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? "验证身份中..." : "立即登录"}
          </button>
        </form>

        {/* Demo quick-fill panel */}
        <div className="mt-6 border-t border-[#F0EDE6] pt-5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#141413]">
              演示账号一键填充
            </span>
            <span className="font-mono-num text-[11px] text-[#87857E]">
              密码统一 Password123!
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                id={`demo-fill-${acc.email.split("@")[0]}`}
                onClick={() => {
                  setEmail(acc.email);
                  setPassword("Password123!");
                  setError(null);
                }}
                className="flex flex-col items-start rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] px-3 py-2 text-left transition-colors hover:border-[#141413] hover:bg-white"
              >
                <span className="text-xs font-semibold text-[#141413]">
                  {acc.label}
                </span>
                <span className="font-mono-num text-[10px] text-[#87857E]">
                  {acc.role}
                </span>
              </button>
            ))}
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-[#54534E]">
          还没有账号？{" "}
          <Link
            href="/register"
            className="font-semibold text-[#141413] underline"
          >
            注册买家或卖家账号
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-12">
          <div className="h-96 animate-pulse rounded-xl bg-[#EDEAE2]" />
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
