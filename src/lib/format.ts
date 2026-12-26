/**
 * Masks a user's display name for public bid feeds while preserving readability.
 * Example: "Alex Chen" -> "Al***en", "Bo" -> "B***"
 */
export function maskDisplayName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length <= 2) {
    return `${trimmed.charAt(0) || "*"}***`;
  }
  if (trimmed.length <= 4) {
    return `${trimmed.slice(0, 1)}***${trimmed.slice(-1)}`;
  }
  return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
}

export function formatCents(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export const CATEGORY_LABELS: Record<string, string> = {
  SNEAKERS: "限量球鞋",
  COLLECTIBLES: "潮玩手办",
  ELECTRONICS: "稀缺数码",
  WATCHES: "机械腕表",
  TRADING_CARDS: "收藏卡牌",
};

export const CONDITION_LABELS: Record<string, string> = {
  NEW_SEALED: "全新未拆封",
  MINT: "近全新 Mint",
  LIKE_NEW: "99新全套",
  USED: "二手精选",
};

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "草稿",
  PENDING_REVIEW: "待审核",
  ACTIVE: "热拍中",
  ENDED: "已结拍",
  SETTLED: "已成交结算",
  CANCELLED: "已取消/流拍",
  PENDING_PAYMENT: "待支付",
  PAID: "已支付",
};

export const CLOSE_REASON_LABELS: Record<string, string> = {
  SOLD: "达标成交",
  UNSOLD: "无人出价流拍",
  RESERVE_NOT_MET: "未达保留价流拍",
  SELLER_CANCELLED: "卖家撤拍",
  ADMIN_CANCELLED: "平台风控撤拍",
  ADMIN_REJECTED: "审核拒审",
  PAYMENT_TIMEOUT: "支付超时取消",
};

export const ROLE_LABELS: Record<string, string> = {
  BUYER: "买家 Buyer",
  SELLER: "卖家 Seller",
  ADMIN: "管理员 Admin",
};

export const STUDIO_IMAGE_PRESETS = [
  { label: "限量球鞋棚拍图", value: "/images/auctions/sneaker.jpg" },
  { label: "复古旁轴相机图", value: "/images/auctions/camera.jpg" },
  { label: "几何潮玩雕塑图", value: "/images/auctions/collectible.jpg" },
  { label: "机械计时腕表图", value: "/images/auctions/watch.jpg" },
] as const;
