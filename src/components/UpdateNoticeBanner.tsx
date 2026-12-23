import { RefreshCw } from "lucide-react";

interface UpdateNoticeBannerProps {
  onReload: () => void;
}

export function UpdateNoticeBanner({ onReload }: UpdateNoticeBannerProps) {
  return (
    <div
      role="status"
      className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900"
    >
      <span>This ticket was updated with new activity. Reload to see the latest changes?</span>
      <button
        type="button"
        onClick={onReload}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-md hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        Reload
      </button>
    </div>
  );
}
