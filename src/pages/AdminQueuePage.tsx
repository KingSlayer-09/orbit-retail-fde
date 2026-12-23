import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Copy, RefreshCw, Search } from "lucide-react";
import { AgentNamePrompt } from "../components/AgentNamePrompt";
import { StatusText } from "../components/StatusText";
import { useAuth } from "../context/AuthContext";
import {
  AI_PRIORITIES,
  type AiPriority,
  type TicketClassification,
  classifyTicketsWithApi,
  priorityColorClass,
  priorityLabel,
  priorityRank,
} from "../lib/classification";
import { ticketRepository } from "../storage/supabaseTicketRepository";
import type { Category, Ticket, TicketStatus } from "../storage/types";
import {
  formatCategory,
  formatDuration,
  formatLocalDateTime,
  formatRelativeAge,
} from "../utils/format";
import { type MetricsRange, computeMetrics } from "../utils/metrics";
import { CATEGORIES } from "../utils/validation";

interface AdminQueuePageProps {
  tickets: Ticket[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  navigate: (to: string) => void;
}

type StatusFilter = "ACTIVE" | "ALL" | TicketStatus;
type PriorityFilter = "ALL" | "UNCLASSIFIED" | AiPriority;

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: "ACTIVE", label: "Active" },
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "ALL", label: "All" },
];

export function AdminQueuePage({
  tickets,
  isLoading,
  error,
  onRefresh,
  navigate,
}: AdminQueuePageProps) {
  const { profile, updateDisplayName } = useAuth();
  const [editingName, setEditingName] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
  const [categoryFilter, setCategoryFilter] = useState<Category | "ALL">("ALL");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [metricsRange, setMetricsRange] = useState<MetricsRange>("ALL");

  const [localClassifications, setLocalClassifications] = useState<
    Record<string, TicketClassification>
  >({});
  const [isClassifying, setIsClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [classifyNote, setClassifyNote] = useState<string | null>(null);
  const [lastJson, setLastJson] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const autoAttemptedRef = useRef<Set<string>>(new Set());

  const enrichedTickets = useMemo(() => {
    return tickets.map((t) => {
      const overlay = localClassifications[t.id];
      if (!overlay) return t;
      return {
        ...t,
        aiCategory: overlay.category,
        aiPriority: overlay.priority,
      };
    });
  }, [tickets, localClassifications]);

  const metrics = useMemo(
    () => computeMetrics(enrichedTickets, metricsRange),
    [enrichedTickets, metricsRange]
  );

  const criticalCount = useMemo(
    () =>
      enrichedTickets.filter(
        (t) =>
          t.status !== "RESOLVED" &&
          (t.aiPriority === "P0" || t.aiPriority === "P1")
      ).length,
    [enrichedTickets]
  );

  const filteredTickets = useMemo(() => {
    let items = [...enrichedTickets];

    if (statusFilter === "ACTIVE") {
      items = items.filter((t) => t.status !== "RESOLVED");
    } else if (statusFilter !== "ALL") {
      items = items.filter((t) => t.status === statusFilter);
    }

    if (categoryFilter !== "ALL") {
      items = items.filter((t) => t.category === categoryFilter);
    }

    if (priorityFilter === "UNCLASSIFIED") {
      items = items.filter((t) => !t.aiPriority);
    } else if (priorityFilter !== "ALL") {
      items = items.filter((t) => t.aiPriority === priorityFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      items = items.filter(
        (t) =>
          t.id.toLowerCase().includes(q) ||
          t.customerEmail.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.customerName.toLowerCase().includes(q) ||
          (t.aiCategory ?? "").toLowerCase().includes(q)
      );
    }

    items.sort((a, b) => {
      const aUnanswered =
        a.status !== "RESOLVED" && a.firstResponseAt === null ? 0 : 1;
      const bUnanswered =
        b.status !== "RESOLVED" && b.firstResponseAt === null ? 0 : 1;
      if (aUnanswered !== bUnanswered) return aUnanswered - bUnanswered;
      const prioDiff = priorityRank(a.aiPriority) - priorityRank(b.aiPriority);
      if (prioDiff !== 0) return prioDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    return items;
  }, [
    enrichedTickets,
    statusFilter,
    categoryFilter,
    priorityFilter,
    searchQuery,
  ]);

  const classifyBatch = useCallback(
    async (batch: Ticket[], isAuto: boolean) => {
      if (batch.length === 0) return;
      setIsClassifying(true);
      setClassifyError(null);
      if (!isAuto) setClassifyNote(null);

      try {
        const classified = await classifyTicketsWithApi(
          batch.map((t) => ({
            ticket_id: t.id,
            subject: t.subject,
            description: t.messages[0]?.body ?? "",
          }))
        );

        setLocalClassifications((prev) => {
          const next = { ...prev };
          for (const item of classified) {
            next[item.ticket_id] = item;
          }
          return next;
        });
        setLastJson(JSON.stringify({ tickets: classified }, null, 2));

        const saveResult = await ticketRepository.saveClassifications(
          classified
        );
        if (saveResult.persisted) {
          await onRefresh();
          setClassifyNote(
            `Classified and saved ${classified.length} ticket${
              classified.length === 1 ? "" : "s"
            }.`
          );
        } else if (saveResult.missingColumns) {
          setClassifyNote(
            `Classified ${classified.length} ticket${
              classified.length === 1 ? "" : "s"
            } for this session. Re-run supabase/schema.sql to save AI category and priority permanently.`
          );
        } else {
          setClassifyNote(
            `Classified ${classified.length} ticket${
              classified.length === 1 ? "" : "s"
            }. Could not persist to database.`
          );
        }
      } catch (err) {
        setClassifyError(
          err instanceof Error
            ? err.message
            : "Unable to classify tickets right now."
        );
      } finally {
        setIsClassifying(false);
      }
    },
    [onRefresh]
  );

  // Automatically classify unclassified tickets once when the admin queue loads
  useEffect(() => {
    if (isLoading || isClassifying || enrichedTickets.length === 0) return;
    const pending = enrichedTickets
      .filter(
        (t) =>
          (!t.aiPriority || !t.aiCategory) &&
          !autoAttemptedRef.current.has(t.id)
      )
      .slice(0, 50);

    if (pending.length === 0) return;
    for (const t of pending) {
      autoAttemptedRef.current.add(t.id);
    }
    void classifyBatch(pending, true);
  }, [isLoading, isClassifying, enrichedTickets, classifyBatch]);

  const handleClassifyQueue = async (reclassifyAll = false) => {
    if (isClassifying || filteredTickets.length === 0) return;

    const candidates = reclassifyAll
      ? filteredTickets
      : filteredTickets.filter((t) => !t.aiPriority || !t.aiCategory);
    const batch = (candidates.length > 0 ? candidates : filteredTickets).slice(
      0,
      50
    );

    for (const t of batch) {
      autoAttemptedRef.current.add(t.id);
    }
    await classifyBatch(batch, false);
  };

  const handleCopyJson = async () => {
    if (!lastJson) return;
    try {
      await navigator.clipboard.writeText(lastJson);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  if (editingName) {
    return (
      <AgentNamePrompt
        initialName={profile?.fullName ?? ""}
        onSave={async (name) => {
          const res = await updateDisplayName(name);
          if (!res.error) setEditingName(false);
          return res;
        }}
        onCancel={() => setEditingName(false)}
      />
    );
  }

  const hasActiveSearchOrFilter =
    categoryFilter !== "ALL" ||
    priorityFilter !== "ALL" ||
    searchQuery.trim().length > 0;
  const isDefaultActiveEmpty =
    !isLoading &&
    statusFilter === "ACTIVE" &&
    !hasActiveSearchOrFilter &&
    filteredTickets.length === 0;
  const resolvedCount = enrichedTickets.filter(
    (t) => t.status === "RESOLVED"
  ).length;
  const unclassifiedVisibleCount = filteredTickets.filter(
    (t) => !t.aiPriority || !t.aiCategory
  ).length;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Admin queue
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            All customer tickets, sorted unanswered first, then by AI priority (P0 to P3), then oldest created.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm text-ink-secondary">
          <button
            type="button"
            onClick={() => void handleClassifyQueue(false)}
            disabled={isClassifying || filteredTickets.length === 0}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isClassifying
              ? "Classifying..."
              : unclassifiedVisibleCount > 0
              ? `Classify ${unclassifiedVisibleCount} ticket${
                  unclassifiedVisibleCount === 1 ? "" : "s"
                }`
              : "Re-classify queue"}
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-secondary bg-surface border border-line-strong rounded-lg hover:bg-subtle hover:text-ink transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh
          </button>
          <span className="text-line-strong" aria-hidden="true">
            ·
          </span>
          <span>
            Replying as{" "}
            <strong className="font-semibold text-ink">
              {profile?.fullName ?? "Admin"}
            </strong>
          </span>
          <button
            type="button"
            onClick={() => setEditingName(true)}
            className="text-accent font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Change name
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle
              className="w-4 h-4 shrink-0 text-red-700"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="text-xs font-semibold text-red-800 underline hover:text-red-950 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {classifyError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle
              className="w-4 h-4 shrink-0 text-red-700"
              aria-hidden="true"
            />
            <span>{classifyError}</span>
          </div>
          <button
            type="button"
            onClick={() => setClassifyError(null)}
            className="text-xs font-semibold text-red-800 underline hover:text-red-950 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {classifyNote && (
        <div
          role="status"
          className="rounded-lg border border-line bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-ink-secondary"
        >
          <span>{classifyNote}</span>
          <div className="flex items-center gap-3">
            {lastJson && (
              <button
                type="button"
                onClick={() => setShowJson((v) => !v)}
                className="text-xs font-semibold text-accent hover:underline whitespace-nowrap cursor-pointer"
              >
                {showJson ? "Hide JSON" : "View JSON"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setClassifyNote(null)}
              className="text-xs text-ink-muted hover:text-ink whitespace-nowrap cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {showJson && lastJson && (
        <section className="bg-surface border border-line rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-line flex items-center justify-between gap-3 bg-canvas/70">
            <span className="text-xs font-semibold text-ink">
              Classification JSON output
            </span>
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
            >
              {copiedJson ? (
                <>
                  <Check
                    className="w-3.5 h-3.5 text-emerald-700"
                    aria-hidden="true"
                  />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy JSON
                </>
              )}
            </button>
          </div>
          <pre className="p-4 text-xs font-mono text-ink overflow-x-auto max-h-72 leading-relaxed">
            {lastJson}
          </pre>
        </section>
      )}

      {/* Derived metrics strip */}
      <section
        aria-label="Queue metrics"
        className="bg-surface border border-line rounded-xl overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-line flex flex-wrap items-center justify-between gap-3 bg-canvas/50">
          <span className="text-xs font-medium text-ink-secondary">
            First response target: under 4h (baseline 19h)
            {criticalCount > 0 ? (
              <>
                {" · "}
                <span className="text-red-700 font-semibold tabular-nums">
                  {criticalCount} active P0/P1
                </span>
              </>
            ) : null}
          </span>
          <div className="flex items-center gap-1 p-0.5 bg-subtle rounded-lg">
            {(
              [
                { value: "ALL", label: "All time" },
                { value: "7D", label: "7 days" },
                { value: "30D", label: "30 days" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMetricsRange(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  metricsRange === opt.value
                    ? "bg-surface text-ink shadow-xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line">
          <div className="bg-surface p-5">
            <p className="text-xs font-medium text-ink-muted">Open backlog</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-ink">
              {metrics.openBacklog}
            </p>
            <p className="mt-1 text-xs text-ink-muted">Open or in progress</p>
          </div>

          <div className="bg-surface p-5">
            <p className="text-xs font-medium text-ink-muted">Unanswered</p>
            <p
              className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                metrics.unansweredCount > 0 ? "text-amber-700" : "text-ink"
              }`}
            >
              {metrics.unansweredCount}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Awaiting first agent reply
            </p>
          </div>

          <div className="bg-surface p-5">
            <p className="text-xs font-medium text-ink-muted">Median FRT</p>
            <p
              className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                metrics.medianFrtMs !== null &&
                metrics.medianFrtMs < 4 * 60 * 60 * 1000
                  ? "text-emerald-700"
                  : "text-ink"
              }`}
            >
              {metrics.medianFrtMs !== null
                ? formatDuration(metrics.medianFrtMs)
                : "—"}
            </p>
            <p className="mt-1 text-xs text-ink-muted tabular-nums">
              {metrics.respondedCount} of {metrics.totalInRange} replied
            </p>
          </div>

          <div className="bg-surface p-5">
            <p className="text-xs font-medium text-ink-muted">
              Median resolution
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-ink">
              {metrics.medianResolutionMs !== null
                ? formatDuration(metrics.medianResolutionMs)
                : "—"}
            </p>
            <p className="mt-1 text-xs text-ink-muted tabular-nums">
              {metrics.resolvedWithoutResponseCount} resolved without reply
            </p>
          </div>
        </div>
      </section>

      {/* Filter & search bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter by status"
          className="flex items-center gap-1 p-1 bg-subtle rounded-lg overflow-x-auto w-fit max-w-full"
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.value}
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab.value
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <select
            aria-label="Filter by AI priority"
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as PriorityFilter)
            }
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          >
            <option value="ALL">All priorities</option>
            {AI_PRIORITIES.map((prio) => (
              <option key={prio} value={prio}>
                {prio} · {priorityLabel(prio)}
              </option>
            ))}
            <option value="UNCLASSIFIED">Unclassified</option>
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as Category | "ALL")
            }
            className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          >
            <option value="ALL">All categories</option>
            {CATEGORIES.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </select>

          <div className="relative sm:w-60">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, email, subject"
              aria-label="Search tickets by ID, email, or subject"
              className="w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
            />
          </div>
        </div>
      </div>

      {/* Queue table */}
      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        {isLoading && enrichedTickets.length === 0 ? (
          <div
            className="divide-y divide-line"
            aria-busy="true"
            aria-label="Loading queue"
          >
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="px-4 py-3.5 flex items-center justify-between gap-6"
              >
                <div className="h-4 w-24 bg-subtle rounded" />
                <div className="h-4 flex-1 max-w-sm bg-subtle rounded" />
                <div className="h-4 w-36 bg-subtle rounded hidden sm:block" />
                <div className="h-4 w-16 bg-subtle rounded" />
              </div>
            ))}
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="px-6 py-16 text-center">
            {isDefaultActiveEmpty ? (
              <>
                <h2 className="text-lg font-semibold text-ink">
                  All caught up 🎉
                </h2>
                <p className="mt-1.5 text-sm text-ink-secondary">
                  There are no open or in-progress tickets right now.
                </p>
                {resolvedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter("RESOLVED")}
                    className="mt-5 px-4 py-2 text-sm font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    View {resolvedCount} resolved
                  </button>
                )}
              </>
            ) : (
              <>
                <h2 className="text-base font-semibold text-ink">
                  No matching tickets
                </h2>
                <p className="mt-1.5 text-sm text-ink-secondary">
                  Try adjusting your search or filter settings.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("ACTIVE");
                    setCategoryFilter("ALL");
                    setPriorityFilter("ALL");
                    setSearchQuery("");
                  }}
                  className="mt-5 px-4 py-2 text-sm font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear filters
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-canvas/70 text-xs font-medium text-ink-muted">
                  <th className="px-4 py-3 whitespace-nowrap">ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Priority</th>
                  <th className="px-4 py-3 min-w-[210px]">Subject</th>
                  <th className="px-4 py-3 whitespace-nowrap">Customer</th>
                  <th className="px-4 py-3 whitespace-nowrap">Category</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Age</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">FRT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-sm">
                {filteredTickets.map((ticket) => {
                  const isUnanswered =
                    ticket.status !== "RESOLVED" &&
                    ticket.firstResponseAt === null;
                  const frtMs =
                    ticket.firstResponseAt !== null
                      ? new Date(ticket.firstResponseAt).getTime() -
                        new Date(ticket.createdAt).getTime()
                      : null;

                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => navigate(`/admin/tickets/${ticket.id}`)}
                      className="hover:bg-subtle/70 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-ink tabular-nums whitespace-nowrap">
                        <a
                          href={`/admin/tickets/${ticket.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            navigate(`/admin/tickets/${ticket.id}`);
                          }}
                          className="hover:text-accent hover:underline"
                        >
                          {ticket.id}
                        </a>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {ticket.aiPriority ? (
                          <span
                            className={priorityColorClass(ticket.aiPriority)}
                            title={priorityLabel(ticket.aiPriority)}
                          >
                            {ticket.aiPriority}
                          </span>
                        ) : isClassifying ? (
                          <span className="font-sans text-ink-muted">...</span>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-[300px]">
                        <span className="font-medium text-ink block truncate">
                          {ticket.subject}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary whitespace-nowrap max-w-[190px] truncate">
                        {ticket.customerEmail}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary whitespace-nowrap text-xs">
                        {ticket.aiCategory ?? formatCategory(ticket.category)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusText status={ticket.status} />
                      </td>
                      <td
                        title={formatLocalDateTime(ticket.createdAt)}
                        className="px-4 py-3 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap"
                      >
                        {formatRelativeAge(ticket.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {frtMs !== null ? (
                          <span
                            className={
                              frtMs < 4 * 60 * 60 * 1000
                                ? "text-emerald-700"
                                : "text-ink-secondary"
                            }
                          >
                            {formatDuration(frtMs)}
                          </span>
                        ) : isUnanswered ? (
                          <span className="font-sans font-medium text-amber-700">
                            Unanswered
                          </span>
                        ) : (
                          <span className="font-sans text-ink-muted">
                            No reply
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
