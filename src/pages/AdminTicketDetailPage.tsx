import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Check, Copy } from "lucide-react";
import { AgentNamePrompt } from "../components/AgentNamePrompt";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MessageThread } from "../components/MessageThread";
import { StatusText } from "../components/StatusText";
import { UpdateNoticeBanner } from "../components/UpdateNoticeBanner";
import { useAuth } from "../context/AuthContext";
import {
  classifyTicketsWithApi,
  priorityColorClass,
  priorityLabel,
} from "../lib/classification";
import { ticketRepository } from "../storage/supabaseTicketRepository";
import { RepositoryError, type Ticket } from "../storage/types";
import {
  formatCategory,
  formatDuration,
  formatLocalDateTime,
  formatRelativeAge,
} from "../utils/format";
import { LIMITS, charLength, validateMessageBody } from "../utils/validation";

interface AdminTicketDetailPageProps {
  ticketId: string;
  revision: number;
  onUpdated: () => Promise<void>;
  navigate: (to: string) => void;
}

export function AdminTicketDetailPage({
  ticketId,
  revision,
  onUpdated,
  navigate,
}: AdminTicketDetailPageProps) {
  const { profile, updateDisplayName } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasExternalUpdate, setHasExternalUpdate] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showResolveConfirm, setShowResolveConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [isClassifying, setIsClassifying] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [classifyNote, setClassifyNote] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const savingLockRef = useRef(false);

  const agentName = profile?.fullName || "Support Admin";

  const loadTicket = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const fetched = await ticketRepository.get(ticketId);
      setTicket(fetched);
      setHasExternalUpdate(false);
    } catch (err) {
      if (err instanceof RepositoryError) {
        setLoadError(err.message);
      } else {
        setLoadError("Unable to load ticket.");
      }
      setTicket(null);
    } finally {
      setIsLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    setReplyBody("");
    setActionError(null);
    setShowResolveConfirm(false);
    void loadTicket();
  }, [loadTicket]);

  // Detect live updates from Supabase Realtime
  useEffect(() => {
    if (!ticket || isLoading || revision === 0) return;
    let active = true;
    ticketRepository
      .get(ticketId)
      .then((latest) => {
        if (!active || !latest) return;
        if (latest.updatedAt !== ticket.updatedAt) {
          setHasExternalUpdate(true);
        }
      })
      .catch(() => {
        // Non-fatal background check
      });
    return () => {
      active = false;
    };
  }, [revision, ticketId, ticket, isLoading]);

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

  const handleSendReply = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ticket || savingLockRef.current || isSaving) return;

    const validationErr = validateMessageBody(replyBody);
    if (validationErr) {
      setActionError(validationErr);
      return;
    }

    savingLockRef.current = true;
    setIsSaving(true);
    setActionError(null);

    try {
      const updated = await ticketRepository.addMessage(ticket.id, {
        author: "AGENT",
        agentName,
        body: replyBody,
      });
      setTicket(updated);
      setHasExternalUpdate(false);
      setReplyBody("");
      await onUpdated();
    } catch (err) {
      if (err instanceof RepositoryError) {
        setActionError(err.message);
      } else {
        setActionError("Unable to send reply. Please try again.");
      }
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const executeResolve = async () => {
    if (!ticket || savingLockRef.current || isSaving) return;
    savingLockRef.current = true;
    setIsSaving(true);
    setActionError(null);
    try {
      const updated = await ticketRepository.setStatus(ticket.id, "RESOLVED");
      setTicket(updated);
      setHasExternalUpdate(false);
      setShowResolveConfirm(false);
      await onUpdated();
    } catch (err) {
      if (err instanceof RepositoryError) {
        setActionError(err.message);
      } else {
        setActionError("Unable to resolve ticket.");
      }
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const handleResolveClick = () => {
    if (!ticket) return;
    if (ticket.firstResponseAt === null) {
      setShowResolveConfirm(true);
      return;
    }
    void executeResolve();
  };

  const handleReopen = async () => {
    if (!ticket || savingLockRef.current || isSaving) return;
    savingLockRef.current = true;
    setIsSaving(true);
    setActionError(null);
    try {
      const updated = await ticketRepository.setStatus(ticket.id, "OPEN");
      setTicket(updated);
      setHasExternalUpdate(false);
      await onUpdated();
    } catch (err) {
      if (err instanceof RepositoryError) {
        setActionError(err.message);
      } else {
        setActionError("Unable to reopen ticket.");
      }
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const handleCopyId = async () => {
    if (!ticket) return;
    try {
      await navigator.clipboard.writeText(ticket.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleClassifyTicket = async () => {
    if (!ticket || isClassifying) return;
    setIsClassifying(true);
    setClassifyError(null);
    setClassifyNote(null);

    try {
      const results = await classifyTicketsWithApi([
        {
          ticket_id: ticket.id,
          subject: ticket.subject,
          description: ticket.messages[0]?.body ?? "",
        },
      ]);
      const match = results.find((r) => r.ticket_id === ticket.id) ?? results[0];
      if (!match) {
        setClassifyError("No classification returned for this ticket.");
        return;
      }

      setTicket((prev) =>
        prev
          ? {
              ...prev,
              aiCategory: match.category,
              aiPriority: match.priority,
            }
          : prev
      );

      const saved = await ticketRepository.saveClassifications([match]);
      if (saved.persisted) {
        await onUpdated();
      } else if (saved.missingColumns) {
        setClassifyNote(
          "Re-run supabase/schema.sql to save AI labels permanently."
        );
      }
    } catch (err) {
      setClassifyError(
        err instanceof Error ? err.message : "Unable to classify this ticket."
      );
    } finally {
      setIsClassifying(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading ticket">
        <div className="h-4 w-32 bg-subtle rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-4">
            <div className="h-8 w-80 max-w-full bg-subtle rounded" />
            <div className="h-32 bg-surface border border-line rounded-xl" />
          </div>
          <div className="lg:col-span-4 h-64 bg-surface border border-line rounded-xl" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <section className="max-w-lg mx-auto py-12 text-center space-y-4">
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          Unable to load ticket
        </h1>
        <p className="text-sm text-ink-secondary">{loadError}</p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void loadTicket()}
            className="px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => navigate("/admin")}
            className="px-4 py-2 text-sm font-medium text-ink-secondary bg-surface border border-line-strong rounded-lg hover:bg-subtle cursor-pointer"
          >
            Back to queue
          </button>
        </div>
      </section>
    );
  }

  if (!ticket) {
    return (
      <section className="max-w-lg mx-auto py-12 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          Ticket not found
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          No ticket with that ID was found.
        </p>
        <button
          type="button"
          onClick={() => navigate("/admin")}
          className="mt-6 px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Back to queue
        </button>
      </section>
    );
  }

  const isResolved = ticket.status === "RESOLVED";
  const replyLen = charLength(replyBody);
  const frtMs =
    ticket.firstResponseAt !== null
      ? new Date(ticket.firstResponseAt).getTime() -
        new Date(ticket.createdAt).getTime()
      : null;
  const resolutionMs =
    ticket.resolvedAt !== null
      ? new Date(ticket.resolvedAt).getTime() -
        new Date(ticket.createdAt).getTime()
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate("/admin")}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to queue
        </button>

        <div className="flex items-center gap-3">
          {isResolved ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleReopen()}
              className="px-4 py-2 text-sm font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-subtle transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reopen
            </button>
          ) : (
            <button
              type="button"
              disabled={isSaving}
              onClick={handleResolveClick}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Resolve
            </button>
          )}
        </div>
      </div>

      {hasExternalUpdate && (
        <UpdateNoticeBanner onReload={() => void loadTicket()} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          <header className="pb-5 border-b border-line space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-sm text-ink tabular-nums">
                {ticket.id}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                aria-label="Copy ticket ID"
                className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check
                      className="w-3.5 h-3.5 text-emerald-700"
                      aria-hidden="true"
                    />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              <span aria-hidden="true">·</span>
              <span>{formatCategory(ticket.category)}</span>
              <span aria-hidden="true">·</span>
              <StatusText status={ticket.status} />
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              {ticket.subject}
            </h1>
          </header>

          <MessageThread
            messages={ticket.messages}
            customerName={ticket.customerName}
            viewerRole="AGENT"
          />

          <form
            onSubmit={(e) => void handleSendReply(e)}
            noValidate
            className="bg-surface border border-line rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label
                htmlFor="agent-reply"
                className="text-sm font-semibold text-ink"
              >
                {isResolved
                  ? "Reply (reopens ticket to In progress)"
                  : "Reply to customer"}
              </label>
              <span
                className={`text-xs font-mono tabular-nums ${
                  replyLen > LIMITS.MESSAGE_MAX
                    ? "text-red-700"
                    : "text-ink-muted"
                }`}
              >
                {replyLen.toLocaleString()}/
                {LIMITS.MESSAGE_MAX.toLocaleString()}
              </span>
            </div>

            {actionError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
              >
                <AlertCircle
                  className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
                  aria-hidden="true"
                />
                <span>{actionError}</span>
              </div>
            )}

            <textarea
              id="agent-reply"
              rows={5}
              value={replyBody}
              onChange={(e) => {
                setReplyBody(e.target.value);
                if (actionError) setActionError(null);
              }}
              placeholder={`Write a helpful reply to ${ticket.customerName}...`}
              className="w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-ink-secondary">
                Replying as{" "}
                <strong className="font-semibold text-ink">{agentName}</strong>{" "}
                <span className="text-ink-muted" aria-hidden="true">
                  ·
                </span>{" "}
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  className="text-accent hover:underline cursor-pointer"
                >
                  Change
                </button>
              </p>

              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSaving ? "Sending..." : "Send reply"}
              </button>
            </div>
          </form>
        </div>

        <aside className="lg:col-span-4 bg-surface border border-line rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-ink">Customer</h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">Name</dt>
                <dd className="text-ink font-medium">{ticket.customerName}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Email</dt>
                <dd className="text-ink break-all">{ticket.customerEmail}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Order ID</dt>
                <dd className="font-mono text-ink tabular-nums">
                  {ticket.orderId || "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Category</dt>
                <dd className="text-ink">{formatCategory(ticket.category)}</dd>
              </div>
            </dl>
          </div>

          <div className="pt-4 border-t border-line">
            <h2 className="text-sm font-semibold text-ink">Timestamps & FRT</h2>
            <dl className="mt-3 space-y-3 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">Created</dt>
                <dd className="font-mono text-xs text-ink tabular-nums mt-0.5">
                  {formatLocalDateTime(ticket.createdAt)} (
                  {formatRelativeAge(ticket.createdAt)})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Last updated</dt>
                <dd className="font-mono text-xs text-ink tabular-nums mt-0.5">
                  {formatLocalDateTime(ticket.updatedAt)} (
                  {formatRelativeAge(ticket.updatedAt)})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">First response</dt>
                <dd className="mt-0.5">
                  {ticket.firstResponseAt ? (
                    <span className="font-mono text-xs text-ink tabular-nums block">
                      {formatLocalDateTime(ticket.firstResponseAt)} ·{" "}
                      <span
                        className={
                          frtMs !== null && frtMs < 4 * 60 * 60 * 1000
                            ? "text-emerald-700 font-semibold"
                            : "text-ink-secondary font-semibold"
                        }
                      >
                        FRT {frtMs !== null ? formatDuration(frtMs) : "—"}
                      </span>
                    </span>
                  ) : isResolved ? (
                    <span className="text-xs text-ink-muted">
                      Resolved without response
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-amber-700">
                      Not yet answered
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Resolved</dt>
                <dd className="mt-0.5">
                  {ticket.resolvedAt ? (
                    <span className="font-mono text-xs text-ink tabular-nums block">
                      {formatLocalDateTime(ticket.resolvedAt)} ·{" "}
                      {resolutionMs !== null
                        ? formatDuration(resolutionMs)
                        : "—"}
                    </span>
                  ) : (
                    <span className="text-xs text-ink-muted">—</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <div className="pt-4 border-t border-line space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">AI triage</h2>
              <button
                type="button"
                disabled={isClassifying}
                onClick={() => void handleClassifyTicket()}
                className="text-xs font-medium text-accent hover:underline disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {isClassifying
                  ? "Classifying..."
                  : ticket.aiPriority
                  ? "Re-classify"
                  : "Classify"}
              </button>
            </div>

            {classifyError && (
              <p role="alert" className="text-xs text-red-700 leading-relaxed">
                {classifyError}
              </p>
            )}

            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">AI category</dt>
                <dd className="text-ink font-medium">
                  {ticket.aiCategory || "Not classified"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Priority</dt>
                <dd className="mt-0.5">
                  {ticket.aiPriority ? (
                    <span
                      className={`font-mono text-xs tabular-nums ${priorityColorClass(
                        ticket.aiPriority
                      )}`}
                    >
                      {ticket.aiPriority} · {priorityLabel(ticket.aiPriority)}
                    </span>
                  ) : (
                    <span className="text-xs text-ink-muted">
                      Not classified
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            {classifyNote && (
              <p className="text-xs text-ink-muted leading-relaxed">
                {classifyNote}
              </p>
            )}

            {ticket.aiCategory && ticket.aiPriority && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowJson((v) => !v)}
                  className="text-xs font-medium text-ink-secondary hover:text-ink underline cursor-pointer"
                >
                  {showJson ? "Hide JSON" : "View JSON"}
                </button>
                {showJson && (
                  <pre className="mt-2 p-3 rounded-lg bg-subtle border border-line text-[11px] font-mono text-ink overflow-x-auto leading-relaxed">
                    {JSON.stringify(
                      {
                        tickets: [
                          {
                            ticket_id: ticket.id,
                            category: ticket.aiCategory,
                            priority: ticket.aiPriority,
                          },
                        ],
                      },
                      null,
                      2
                    )}
                  </pre>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={showResolveConfirm}
        title="Resolve without replying?"
        description="No agent reply has been sent yet. If you resolve now, firstResponseAt will remain empty and this ticket will be reported as resolved without response."
        confirmLabel="Resolve anyway"
        cancelLabel="Go back"
        busy={isSaving}
        onConfirm={() => void executeResolve()}
        onCancel={() => setShowResolveConfirm(false)}
      />
    </div>
  );
}
