import type { Message } from "../storage/types";
import { formatLocalDateTime, formatRelativeAge } from "../utils/format";

interface MessageThreadProps {
  messages: Message[];
  customerName: string;
  viewerRole: "CUSTOMER" | "AGENT";
  nowMs?: number;
}

/**
 * Renders conversation oldest -> newest strictly as plain text (V4 XSS safe).
 */
export function MessageThread({
  messages,
  customerName,
  viewerRole,
  nowMs = Date.now(),
}: MessageThreadProps) {
  return (
    <ol className="space-y-4" aria-label="Conversation thread">
      {messages.map((message, index) => {
        const isAgent = message.author === "AGENT";
        const isOriginal = index === 0;
        const senderLabel = isAgent
          ? message.agentName
            ? `${message.agentName} · Orbit Support`
            : "Orbit Support"
          : viewerRole === "CUSTOMER"
          ? `${customerName} (you)`
          : customerName;

        return (
          <li
            key={message.id}
            className={`rounded-xl border p-5 ${
              isAgent
                ? "bg-blue-50/45 border-blue-200/80"
                : "bg-surface border-line"
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="font-semibold text-ink">{senderLabel}</span>
                {isOriginal && (
                  <>
                    <span className="text-ink-muted" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-ink-muted">
                      Original message
                    </span>
                  </>
                )}
              </div>
              <time
                dateTime={message.createdAt}
                title={formatLocalDateTime(message.createdAt)}
                className="text-xs text-ink-muted font-mono tabular-nums whitespace-nowrap shrink-0"
              >
                {formatLocalDateTime(message.createdAt)} ({formatRelativeAge(message.createdAt, nowMs)})
              </time>
            </div>
            <p className="mt-3 text-[15px] leading-relaxed text-ink whitespace-pre-wrap break-words">
              {message.body}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
