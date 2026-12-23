import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { LIMITS, charLength } from "../utils/validation";

interface AgentNamePromptProps {
  initialName?: string;
  onSave: (name: string) => Promise<{ error: string | null }>;
  onCancel?: () => void;
}

export function AgentNamePrompt({
  initialName = "",
  onSave,
  onCancel,
}: AgentNamePromptProps) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a display name to continue.");
      return;
    }
    if (charLength(trimmed) > LIMITS.AGENT_NAME_MAX) {
      setError(
        `Display name must be ${LIMITS.AGENT_NAME_MAX} characters or fewer.`
      );
      return;
    }
    setSaving(true);
    setError(null);
    const result = await onSave(trimmed);
    setSaving(false);
    if (result.error) {
      setError(result.error);
    }
  };

  return (
    <section className="max-w-md mx-auto py-10 sm:py-16">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-5"
      >
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Change reply name
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            This display name appears on support replies sent from your admin account.
          </p>
        </div>

        <div>
          <label
            htmlFor="agent-display-name"
            className="block text-sm font-medium text-ink"
          >
            Display name
          </label>
          <input
            id="agent-display-name"
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Ravi"
            className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
          />
          {error && (
            <p
              role="alert"
              className="mt-1.5 flex items-center gap-1.5 text-xs text-red-700"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-ink-secondary bg-surface border border-line rounded-lg hover:bg-subtle hover:text-ink transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {saving ? "Saving..." : "Save name"}
          </button>
        </div>
      </form>
    </section>
  );
}
