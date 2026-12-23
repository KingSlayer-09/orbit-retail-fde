import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import type { AppRoute } from "../hooks/useRouter";

interface LayoutProps {
  route: AppRoute;
  navigate: (to: string, options?: { replace?: boolean }) => void;
  children: ReactNode;
}

export function Layout({ route, navigate, children }: LayoutProps) {
  const { user, profile, isAdmin, signOut } = useAuth();

  const isSubmit = route.name === "SUBMIT";
  const isMyTickets =
    route.name === "MY_TICKETS" || route.name === "CUSTOMER_DETAIL";
  const isAdminRoute =
    route.name === "ADMIN_QUEUE" || route.name === "ADMIN_DETAIL";

  const handleLink = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    navigate(path);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth", { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-line">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single text element brand wordmark */}
          <a
            href={user ? (isAdmin ? "/admin" : "/") : "/auth"}
            onClick={(e) => handleLink(e, user ? (isAdmin ? "/admin" : "/") : "/auth")}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0 hover:opacity-80 transition-opacity"
          >
            Orbit Support
          </a>

          {/* Zone 2: Concise single-line nav links (only when signed in) */}
          {user && (
            <nav
              aria-label="Primary navigation"
              className="flex items-center gap-4 sm:gap-7 text-sm font-medium"
            >
              <a
                href="/"
                onClick={(e) => handleLink(e, "/")}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  isSubmit
                    ? "border-accent text-ink"
                    : "border-transparent text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                Submit
              </a>
              <a
                href="/tickets"
                onClick={(e) => handleLink(e, "/tickets")}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  isMyTickets
                    ? "border-accent text-ink"
                    : "border-transparent text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                My tickets
              </a>
              {isAdmin && (
                <a
                  href="/admin"
                  onClick={(e) => handleLink(e, "/admin")}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    isAdminRoute
                      ? "border-accent text-ink"
                      : "border-transparent text-ink-secondary hover:text-ink hover:border-line-strong"
                  }`}
                >
                  Admin queue
                </a>
              )}
            </nav>
          )}

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={profile?.email ?? user.email ?? undefined}
                className="px-4 py-2 text-sm font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-subtle transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate("/auth")}
                className="px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 py-8 sm:py-10">
        {children}
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-ink-muted">
          <p>
            Orbit Retail Support
            {profile ? ` · Signed in as ${profile.email}` : ""}
          </p>
          <p>Timestamps displayed in your local time zone.</p>
        </div>
      </footer>
    </div>
  );
}
