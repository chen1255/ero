import { STATUS_LABELS } from "@/lib/format";

const BADGE_STYLES: Record<string, string> = {
  ACTIVE: "bg-[#EBF6F1] text-[#0F6B4A] border-[#C6E6D8]",
  SETTLED: "bg-[#141413] text-[#FAF9F6] border-[#141413]",
  PAID: "bg-[#EBF6F1] text-[#0F6B4A] border-[#C6E6D8]",
  PENDING_REVIEW: "bg-[#FEF5E7] text-[#B45309] border-[#F6D7A7]",
  PENDING_PAYMENT: "bg-[#FEF5E7] text-[#B45309] border-[#F6D7A7]",
  ENDED: "bg-[#F3F1EC] text-[#141413] border-[#D2CEC4]",
  DRAFT: "bg-[#F3F1EC] text-[#54534E] border-[#E6E3DC]",
  CANCELLED: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
};

export function StatusBadge({ status }: { status: string }) {
  const style =
    BADGE_STYLES[status] ?? "bg-[#F3F1EC] text-[#54534E] border-[#E6E3DC]";
  const label = STATUS_LABELS[status] ?? status;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${style}`}
    >
      {status === "ACTIVE" && (
        <span className="h-1.5 w-1.5 rounded-full bg-[#0F6B4A]" />
      )}
      {label}
    </span>
  );
}
