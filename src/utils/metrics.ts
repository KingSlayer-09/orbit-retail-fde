import type { Ticket } from "../storage/types";

export type MetricsRange = "ALL" | "7D" | "30D";

export interface DerivedMetrics {
  totalInRange: number;
  openBacklog: number;
  unansweredCount: number;
  medianFrtMs: number | null;
  respondedCount: number;
  resolvedWithoutResponseCount: number;
  medianResolutionMs: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeMetrics(
  allTickets: Ticket[],
  range: MetricsRange = "ALL",
  nowMs: number = Date.now()
): DerivedMetrics {
  const cutoffMs =
    range === "7D"
      ? nowMs - 7 * 24 * 60 * 60 * 1000
      : range === "30D"
      ? nowMs - 30 * 24 * 60 * 60 * 1000
      : null;

  const scoped =
    cutoffMs === null
      ? allTickets
      : allTickets.filter((t) => new Date(t.createdAt).getTime() >= cutoffMs);

  const openBacklog = allTickets.filter((t) => t.status !== "RESOLVED").length;
  const unansweredCount = allTickets.filter(
    (t) => t.status !== "RESOLVED" && t.firstResponseAt === null
  ).length;

  const frtValues: number[] = [];
  const resolutionValues: number[] = [];
  let resolvedWithoutResponseCount = 0;

  for (const t of scoped) {
    const createdMs = new Date(t.createdAt).getTime();
    if (Number.isNaN(createdMs)) continue;

    if (t.firstResponseAt !== null) {
      const firstRespMs = new Date(t.firstResponseAt).getTime();
      if (!Number.isNaN(firstRespMs) && firstRespMs >= createdMs) {
        frtValues.push(firstRespMs - createdMs);
      }
    } else if (t.status === "RESOLVED") {
      resolvedWithoutResponseCount += 1;
    }

    if (t.resolvedAt !== null) {
      const resolvedMs = new Date(t.resolvedAt).getTime();
      if (!Number.isNaN(resolvedMs) && resolvedMs >= createdMs) {
        resolutionValues.push(resolvedMs - createdMs);
      }
    }
  }

  return {
    totalInRange: scoped.length,
    openBacklog,
    unansweredCount,
    medianFrtMs: median(frtValues),
    respondedCount: frtValues.length,
    resolvedWithoutResponseCount,
    medianResolutionMs: median(resolutionValues),
  };
}
