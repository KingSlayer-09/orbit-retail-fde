import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Check, Copy } from "lucide-react";
import { MessageThread } from "../components/MessageThread";
import { StatusText } from "../components/StatusText";
import { UpdateNoticeBanner } from "../components/UpdateNoticeBanner";
import { useAuth } from "../context/AuthContext";
import { ticketRepository } from "../storage/supabaseTicketRepository";
import { RepositoryError, type Ticket } from "../storage/types";
import {
  formatCategory,
  formatLocalDateTime,
  formatRelativeAge,
} from "../utils/format";
import { LIMITS, charLength, validateMessageBody } from "../utils/validation";

interface CustomerTicketDetailPageProps {
  ticketId: string;
  revision: number;
  onUpdated: () => Promise<void>;
  navigate: (to: string) => void;
}

export function CustomerTicketDetailPage({
  ticketId,
  revision,
  onUpdated,
  navigate,
}: CustomerTicketDetailPageProps) {
  const { user, isAdmin } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasExternalUpdate, setHasExternalUpdate] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const savingLockRef = useRef(false);

  const loadTicket = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const fetched = await ticketRepository.get(ticketId);
      // Enforce ownership client-side in addition to RLS (admins can also view their own tickets here)
      if (!fetched || (fetched.userId !== user?.id && !isAdmin)) {
        setTicket(null);
      } else {
        setTicket(fetched);
      }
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
  }, [ticketId, user?.id, isAdmin]);

  useEffect(() => {
    setReplyBody("");
    setReplyError(null);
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

  const handleSendMessage = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ticket || savingLockRef.current || isSaving) return;

    const validationErr = validateMessageBody(replyBody);
    if (validationErr) {
      setReplyError(validationErr);
      return;
    }

    savingLockRef.current = true;
    setIsSaving(true);
    setReplyError(null);

    try {
      const updated = await ticketRepository.addMessage(ticket.id, {
        author: "CUSTOMER",
        body: replyBody,
      });
      setTicket(updated);
      setHasExternalUpdate(false);
      setReplyBody("");
      await onUpdated();
    } catch (err) {
      if (err instanceof RepositoryError) {
        setReplyError(err.message);
      } else {
        setReplyError("Unable to send message. Please try again.");
      }
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const handleReopenOnly = async () => {
    if (!ticket || savingLockRef.current || isSaving) return;
    savingLockRef.current = true;
    setIsSaving(true);
    setReplyError(null);
    try {
      const updated = await ticketRepository.setStatus(ticket.id, "OPEN");
      setTicket(updated);
      setHasExternalUpdate(false);
      await onUpdated();
    } catch (err) {
      if (err instanceof RepositoryError) {
        setReplyError(err.message);
      } else {
        setReplyError("Unable to reopen ticket.");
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

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto space-y-6" aria-busy="true" aria-label="Loading ticket">
        <div className="h-4 w-32 bg-subtle rounded" />
        <div className="space-y-3 pb-5 border-b border-line">
          <div className="h-4 w-48 bg-subtle rounded" />
          <div className="h-8 w-96 max-w-full bg-subtle rounded" />
        </div>
        <div className="h-28 bg-surface border border-line rounded-xl" />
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
            onClick={() => navigate("/tickets")}
            className="px-4 py-2 text-sm font-medium text-ink-secondary bg-surface border border-line-strong rounded-lg hover:bg-subtle cursor-pointer"
          >
            Back to My tickets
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
        <p className="mt-2 text-sm text-ink-secondary leading-relaxed">
          This ticket does not exist or belongs to another account.
        </p>
        <button
          type="button"
          onClick={() => navigate("/tickets")}
          className="mt-6 px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Back to My tickets
        </button>
      </section>
    );
  }

  const isResolved = ticket.status === "RESOLVED";
  const replyLen = charLength(replyBody);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <button
        type="button"
        onClick={() => navigate("/tickets")}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        Back to My tickets
      </button>

      {hasExternalUpdate && (
        <UpdateNoticeBanner onReload={() => void loadTicket()} />
      )}

      <header className="pb-5 border-b border-line space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-ink-muted">
            <span className="font-mono font-semibold text-sm text-ink tabular-nums">
              {ticket.id}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyId()}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink transition-colors cursor-pointer"
              aria-label="Copy ticket ID"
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
            {ticket.orderId && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Order {ticket.orderId}
                </span>
              </>
            )}
          </div>
          <StatusText status={ticket.status} className="text-sm" />
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
          {ticket.subject}
        </h1>

        <p className="text-xs text-ink-muted font-mono tabular-nums">
          Opened {formatLocalDateTime(ticket.createdAt)} (
          {formatRelativeAge(ticket.createdAt)})
          {" · "}
          Updated {formatLocalDateTime(ticket.updatedAt)} (
          {formatRelativeAge(ticket.updatedAt)})
        </p>
      </header>

      <MessageThread
        messages={ticket.messages}
        customerName={ticket.customerName}
        viewerRole="CUSTOMER"
      />

      <section className="pt-2">
        <form
          onSubmit={(e) => void handleSendMessage(e)}
          noValidate
          className="bg-surface border border-line rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label
              htmlFor="customer-reply"
              className="text-sm font-semibold text-ink"
            >
              {isResolved
                ? "Reopen this ticket with a message"
                : "Add a follow-up"}
            </label>
            <span
              className={`text-xs font-mono tabular-nums ${
                replyLen > LIMITS.MESSAGE_MAX ? "text-red-700" : "text-ink-muted"
              }`}
            >
              {replyLen.toLocaleString()}/{LIMITS.MESSAGE_MAX.toLocaleString()}
            </span>
          </div>

          {replyError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
                aria-hidden="true"
              />
              <span>{replyError}</span>
            </div>
          )}

          <textarea
            id="customer-reply"
            rows={4}
            value={replyBody}
            onChange={(e) => {
              setReplyBody(e.target.value);
              if (replyError) setReplyError(null);
            }}
            placeholder={
              isResolved
                ? "Let us know what still needs attention. Sending this message will reopen your ticket."
                : "Share any updates or extra details for our team."
            }
            className="w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            {isResolved ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleReopenOnly()}
                className="px-4 py-2 text-sm font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-subtle transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reopen without message
              </button>
            ) : (
              <span className="text-xs text-ink-muted">
                Sent messages appear in this thread immediately.
              </span>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSaving
                ? "Sending..."
                : isResolved
                ? "Send & reopen"
                : "Send message"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
