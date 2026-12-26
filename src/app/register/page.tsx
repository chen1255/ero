"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import type { UserDto } from "@/lib/types";

export default function RegisterPage() {
  const router = useRouter();
  const { setUserDirect } = useAuth();

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"BUYER" | "SELLER">("BUYER");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: UserDto }>("/api/auth/register", {
        method: "POST",
        body: { displayName, email, password, role },
      });
      setUserDirect(res.data.user);
      router.push(res.data.user.role === "SELLER" ? "/seller" : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "注册失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-[#E6E3DC] bg-white p-6 shadow-[0_8px_28px_-18px_rgba(20,20,19,0.16)] sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-[#141413]">
          创建交易账号
        </h1>
        <p className="mt-1.5 text-sm text-[#54534E]">
          选择买家或卖家角色加入市场。平台管理员账号仅限内部配置，服务端严禁自助提权。
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <span className="block text-xs font-semibold text-[#54534E]">
              账号角色
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2.5">
              {(
                [
                  {
                    value: "BUYER",
                    title: "买家 Buyer",
                    desc: "参与实时竞拍与订单结算",
                  },
                  {
                    value: "SELLER",
                    title: "卖家 Seller",
                    desc: "发布拍品并可竞拍他人商品",
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRole(opt.value)}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    role === opt.value
                      ? "border-[#141413] bg-[#FAF9F6]"
                      : "border-[#E6E3DC] bg-white hover:border-[#C7C2B6]"
                  }`}
                >
                  <div className="text-xs font-bold text-[#141413]">
                    {opt.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#87857E]">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="register-name"
              className="block text-xs font-semibold text-[#54534E]"
            >
              展示昵称
            </label>
            <input
              id="register-name"
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例如：Jordan Collector"
              className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2.5 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-xs font-semibold text-[#54534E]"
            >
              邮箱地址
            </label>
            <input
              id="register-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-lg border border-[#D2CEC4] bg-white px-3.5 py-2.5 text-sm text-[#141413] focus:border-[#141413] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="register-password"
              className="block text-xs font-semibold text-[#54534E]"
            >
              密码（至少 8 位）
            </label>
            <input
              id="register-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 8 位字符"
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
            id="register-submit-btn"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#141413] px-4 py-2.5 text-sm font-semibold text-[#FAF9F6] transition-colors hover:bg-[#2B2B29] disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? "正在创建..." : "完成注册并登录"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[#54534E]">
          已有账号？{" "}
          <Link
            href="/login"
            className="font-semibold text-[#141413] underline"
          >
            直接登录
          </Link>
        </p>
      </div>
    </main>
  );
}
