import type { Metadata } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import { Navbar } from "@/components/Navbar";
import { getServerSessionUser } from "@/server/auth/session";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "ERO Exchange — 实时藏品竞拍与多方撮合平台",
  description:
    "生产级实时竞拍与多方撮合交易平台：支持行级锁高并发竞标、防狙击顺延、SSE 毫秒级推送与多方权限治理。",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const sessionUser = await getServerSessionUser();
  const initialUser = sessionUser
    ? {
        id: sessionUser.id,
        email: sessionUser.email,
        displayName: sessionUser.displayName,
        role: sessionUser.role,
      }
    : null;

  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-[#FAF9F6] text-[#141413] antialiased">
        <AuthProvider initialUser={initialUser}>
          <Navbar />
          <div className="min-h-[calc(100vh-4rem)]">{children}</div>
        </AuthProvider>
      </body>
    </html>
  );
}
