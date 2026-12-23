import type { Category, TicketStatus } from "../storage/types";

export function formatCategory(category: Category): string {
  switch (category) {
    case "ORDER":
      return "Order";
    case "DELIVERY":
      return "Delivery";
    case "PAYMENT":
      return "Payment";
    case "RETURN_REFUND":
      return "Return & refund";
    case "PRODUCT":
      return "Product";
    case "OTHER":
      return "Other";
  }
}

export function formatStatus(status: TicketStatus): string {
  switch (status) {
    case "OPEN":
      return "Open";
    case "IN_PROGRESS":
      return "In progress";
    case "RESOLVED":
      return "Resolved";
  }
}

export function statusColorClass(status: TicketStatus): string {
  switch (status) {
    case "OPEN":
      return "text-amber-700";
    case "IN_PROGRESS":
      return "text-blue-700";
    case "RESOLVED":
      return "text-emerald-700";
  }
}

export function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatRelativeAge(iso: string, nowMs: number = Date.now()): string {
  const dateMs = new Date(iso).getTime();
  if (Number.isNaN(dateMs)) return "";
  const diffSec = Math.floor((nowMs - dateMs) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears}y ago`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 1) return "< 1m";
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) {
    return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours === 0 ? `${days}d` : `${days}d ${remHours}h`;
}
