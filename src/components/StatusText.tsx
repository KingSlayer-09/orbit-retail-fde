import type { TicketStatus } from "../storage/types";
import { formatStatus, statusColorClass } from "../utils/format";

interface StatusTextProps {
  status: TicketStatus;
  className?: string;
}

/**
 * Unboxed semantic status text label (zero-pill discipline, text + color for accessibility).
 */
export function StatusText({ status, className = "" }: StatusTextProps) {
  return (
    <span
      className={`text-xs font-semibold whitespace-nowrap shrink-0 ${statusColorClass(
        status
      )} ${className}`}
    >
      {formatStatus(status)}
    </span>
  );
}
