"use client";

import { useEffect, useState } from "react";
import { Clock, ShieldAlert } from "lucide-react";

interface LiveCountdownProps {
  endsAt: string | null;
  status: string;
  serverOffsetMs?: number;
  antiSnipeWindowSec?: number;
  extensionCount?: number;
  compact?: boolean;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "00:00:00";
  const totalSeconds = Math.ceil(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) {
    return `${days}天 ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

export function LiveCountdown({
  endsAt,
  status,
  serverOffsetMs = 0,
  antiSnipeWindowSec = 30,
  extensionCount = 0,
  compact = false,
}: LiveCountdownProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (status !== "ACTIVE" || !endsAt) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => clearInterval(timer);
  }, [status, endsAt]);

  if (status !== "ACTIVE") {
    return (
      <span className="font-mono-num text-xs text-[#87857E]">
        {status === "SETTLED"
          ? "已完成结算"
          : status === "ENDED"
            ? "等待结算"
            : status === "CANCELLED"
              ? "已终止"
              : "尚未开拍"}
      </span>
    );
  }

  if (!endsAt) {
    return <span className="font-mono-num text-xs text-[#87857E]">—</span>;
  }

  const endMs = Date.parse(endsAt);
  const calibratedNow = nowMs + serverOffsetMs;
  const remainingMs = endMs - calibratedNow;
  const isExpired = remainingMs <= 0;
  const isSnipeZone =
    !isExpired && remainingMs <= antiSnipeWindowSec * 1000;

  if (compact) {
    return (
      <span
        className={`font-mono-num inline-flex items-center gap-1 text-xs font-semibold ${
          isExpired
            ? "text-[#87857E]"
            : isSnipeZone
              ? "text-[#B45309]"
              : "text-[#141413]"
        }`}
      >
        <Clock className="h-3.5 w-3.5" />
        {isExpired ? "已截止" : formatDuration(remainingMs)}
      </span>
    );
  }

  return (
    <div
      className={`rounded-lg border px-4 py-3 transition-colors ${
        isExpired
          ? "border-[#E6E3DC] bg-[#F3F1EC]"
          : isSnipeZone
            ? "border-[#F6D7A7] bg-[#FEF5E7]"
            : "border-[#E6E3DC] bg-[#FAF9F6]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#54534E]">
          {isSnipeZone ? (
            <ShieldAlert className="h-3.5 w-3.5 text-[#B45309]" />
          ) : (
            <Clock className="h-3.5 w-3.5 text-[#54534E]" />
          )}
          {isExpired
            ? "竞拍窗口已截止"
            : isSnipeZone
              ? `防狙击敏感期（出价自动顺延）`
              : "距结拍剩余"}
        </span>
        {extensionCount > 0 && (
          <span className="rounded bg-white/80 px-1.5 py-0.5 text-[11px] font-medium text-[#B45309]">
            已顺延 {extensionCount} 次
          </span>
        )}
      </div>
      <div
        className={`font-mono-num mt-1 text-2xl font-bold tracking-tight ${
          isExpired
            ? "text-[#87857E]"
            : isSnipeZone
              ? "text-[#B45309]"
              : "text-[#141413]"
        }`}
      >
        {isExpired ? "00:00:00" : formatDuration(remainingMs)}
      </div>
    </div>
  );
}
