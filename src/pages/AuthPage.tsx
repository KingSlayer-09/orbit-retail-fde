import { useRef, useState } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { LIMITS, charLength, isValidEmail } from "../utils/validation";

type AuthMode = "signin" | "signup" | "forgot" | "recovery";

interface AuthPageProps {
  onAuthenticated: () => void;
  initialMode?: AuthMode;
}

export function AuthPage({ onAuthenticated, initialMode = "signin" }: AuthPageProps) {
  const {
    signIn,
    signUp,
    requestPasswordReset,
    updatePassword,
    clearPasswordRecovery,
  } = useAuth();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const lockRef = useRef(false);

  const effectiveMode: AuthMode = initialMode === "recovery" ? "recovery" : mode;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setResetSentTo(null);
    if (next === "forgot" || next === "recovery") {
      setPassword("");
      setConfirmPassword("");
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (lockRef.current || submitting) return;

    setError(null);

    if (effectiveMode === "recovery") {
      if (password.length < 6) {
        setError("New password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }

      lockRef.current = true;
      setSubmitting(true);
      try {
        const result = await updatePassword(password);
        if (result.error) {
          setError(result.error);
          return;
        }
        onAuthenticated();
      } finally {
        lockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !isValidEmail(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    if (effectiveMode === "forgot") {
      lockRef.current = true;
      setSubmitting(true);
      setResetSentTo(null);
      try {
        const result = await requestPasswordReset(trimmedEmail);
        if (result.error) {
          setError(result.error);
          return;
        }
        setResetSentTo(trimmedEmail.toLowerCase());
      } finally {
        lockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (effectiveMode === "signup") {
      const trimmedName = fullName.trim();
      if (!trimmedName) {
        setError("Enter your full name.");
        return;
      }
      if (charLength(trimmedName) > LIMITS.NAME_MAX) {
        setError(`Name must be ${LIMITS.NAME_MAX} characters or fewer.`);
        return;
      }
    }

    lockRef.current = true;
    setSubmitting(true);

    try {
      if (effectiveMode === "signin") {
        const result = await signIn(trimmedEmail, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        onAuthenticated();
      } else {
        const result = await signUp(fullName, trimmedEmail, password);
        if (result.error) {
          setError(result.error);
          return;
        }
        onAuthenticated();
      }
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="max-w-md mx-auto py-8 sm:py-14">
      <div className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight text-ink">
          {effectiveMode === "recovery"
            ? "Set a new password"
            : effectiveMode === "forgot"
            ? "Reset password"
            : "Orbit Retail Support"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
          {effectiveMode === "recovery"
            ? "Enter a new password for your account to continue."
            : effectiveMode === "forgot"
            ? "Enter your account email and we will send you a password reset link."
            : "Sign in to submit a support ticket and view updates on your requests."}
        </p>
      </div>

      <div className="bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-5">
        {(effectiveMode === "signin" || effectiveMode === "signup") && (
          <div
            role="tablist"
            aria-label="Account access"
            className="grid grid-cols-2 gap-1 p-1 bg-subtle rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === "signin"}
              onClick={() => switchMode("signin")}
              className={`px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                effectiveMode === "signin"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveMode === "signup"}
              onClick={() => switchMode("signup")}
              className={`px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                effectiveMode === "signup"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-secondary hover:text-ink"
              }`}
            >
              Create account
            </button>
          </div>
        )}

        {(effectiveMode === "forgot" || effectiveMode === "recovery") && (
          <button
            type="button"
            onClick={() => {
              if (effectiveMode === "recovery") {
                clearPasswordRecovery();
                onAuthenticated();
              } else {
                switchMode("signin");
              }
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-ink transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>{effectiveMode === "recovery" ? "Skip for now" : "Back to sign in"}</span>
          </button>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-900"
          >
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        {resetSentTo && effectiveMode === "forgot" && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-950"
          >
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-medium">
                Reset link requested for {resetSentTo}.
              </p>
              <p className="text-emerald-900/90 leading-relaxed">
                Check your inbox and open the link to set a new password. Make sure this app URL is listed under Supabase Authentication &rarr; URL Configuration &rarr; Redirect URLs.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {effectiveMode === "signup" && (
            <div>
              <label
                htmlFor="auth-full-name"
                className="block text-sm font-medium text-ink"
              >
                Full name
              </label>
              <input
                id="auth-full-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Priya Shah"
                className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>
          )}

          {effectiveMode !== "recovery" && (
            <div>
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-ink"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                  if (resetSentTo) setResetSentTo(null);
                }}
                placeholder="name@example.com"
                className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>
          )}

          {effectiveMode !== "forgot" && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-medium text-ink"
                >
                  {effectiveMode === "recovery" ? "New password" : "Password"}
                </label>
                {effectiveMode === "signin" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-xs font-medium text-accent hover:text-accent-hover transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                autoComplete={
                  effectiveMode === "signin" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="At least 6 characters"
                className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>
          )}

          {effectiveMode === "recovery" && (
            <div>
              <label
                htmlFor="auth-confirm-password"
                className="block text-sm font-medium text-ink"
              >
                Confirm new password
              </label>
              <input
                id="auth-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Re-enter your new password"
                className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full px-5 py-2.5 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? effectiveMode === "signin"
                ? "Signing in..."
                : effectiveMode === "signup"
                ? "Creating account..."
                : effectiveMode === "forgot"
                ? "Sending reset link..."
                : "Updating password..."
              : effectiveMode === "signin"
              ? "Sign in"
              : effectiveMode === "signup"
              ? "Create account"
              : effectiveMode === "forgot"
              ? "Send reset link"
              : "Update password"}
          </button>
        </form>

        {effectiveMode === "forgot" && (
          <p className="text-xs leading-relaxed text-ink-muted border-t border-line pt-4">
            Using a test email (like <span className="font-mono text-ink-secondary">admin@gmail.com</span>) or hit an email limit? Reset the password directly in Supabase Dashboard &rarr; Authentication &rarr; Users.
          </p>
        )}
      </div>
    </section>
  );
}
