import { AlertCircle, ArrowRight, RefreshCw } from "lucide-react";
import { StatusText } from "../components/StatusText";
import type { Ticket } from "../storage/types";
import {
  formatCategory,
  formatLocalDateTime,
  formatRelativeAge,
} from "../utils/format";

interface MyTicketsPageProps {
  myTickets: Ticket[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  navigate: (to: string) => void;
}

export function MyTicketsPage({
  myTickets,
  isLoading,
  error,
  onRefresh,
  navigate,
}: MyTicketsPageProps) {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            My tickets
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Only tickets linked to your account are shown here.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-ink-secondary bg-surface border border-line-strong rounded-lg hover:bg-subtle hover:text-ink transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate("/")}
            className="px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Submit a ticket
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-700" aria-hidden="true" />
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

      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        {isLoading && myTickets.length === 0 ? (
          <div className="divide-y divide-line" aria-busy="true" aria-label="Loading tickets">
            {[0, 1, 2].map((i) => (
              <div key={i} className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4">
                <div className="space-y-2 flex-1">
                  <div className="h-3 w-36 bg-subtle rounded" />
                  <div className="h-4 w-64 max-w-full bg-subtle rounded" />
                </div>
                <div className="h-4 w-20 bg-subtle rounded" />
              </div>
            ))}
          </div>
        ) : myTickets.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <h2 className="text-base font-semibold text-ink">
              You haven&apos;t raised any tickets.
            </h2>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Submit a request and track support replies here.
            </p>
            <button
              type="button"
              onClick={() => navigate("/")}
              className="mt-5 px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Raise a ticket
            </button>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {myTickets.map((ticket) => {
              const lastMsg = ticket.messages[ticket.messages.length - 1];
              const hasNewReply =
                lastMsg?.author === "AGENT" && ticket.status !== "RESOLVED";

              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => navigate(`/tickets/${ticket.id}`)}
                  className="w-full text-left px-5 sm:px-6 py-4 hover:bg-subtle/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {ticket.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatCategory(ticket.category)}</span>
                      {hasNewReply && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-accent">
                            New reply
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[15px] font-medium text-ink truncate">
                      {ticket.subject}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                    <StatusText status={ticket.status} />
                    <time
                      dateTime={ticket.updatedAt}
                      title={formatLocalDateTime(ticket.updatedAt)}
                      className="text-xs text-ink-muted font-mono tabular-nums whitespace-nowrap"
                    >
                      {formatRelativeAge(ticket.updatedAt)}
                    </time>
                    <ArrowRight
                      className="w-4 h-4 text-ink-muted hidden sm:block"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
