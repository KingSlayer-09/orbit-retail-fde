/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from "react";
import { Layout } from "./components/Layout";
import { SetupNotice } from "./components/SetupNotice";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { useRouter } from "./hooks/useRouter";
import { useTicketStore } from "./hooks/useTicketStore";
import { AdminQueuePage } from "./pages/AdminQueuePage";
import { AdminTicketDetailPage } from "./pages/AdminTicketDetailPage";
import { AuthPage } from "./pages/AuthPage";
import { CustomerTicketDetailPage } from "./pages/CustomerTicketDetailPage";
import { MyTicketsPage } from "./pages/MyTicketsPage";
import { SubmitTicketPage } from "./pages/SubmitTicketPage";

function AppShell() {
  const { route, pathname, navigate } = useRouter();
  const {
    user,
    profile,
    isAdmin,
    isLoading: authLoading,
    isPasswordRecovery,
    profileError,
    configured,
    refreshProfile,
  } = useAuth();

  const returnPathRef = useRef<string | null>(null);

  const {
    tickets,
    myTickets,
    isLoading: ticketsLoading,
    error: ticketsError,
    revision,
    refresh,
  } = useTicketStore({
    userId: user?.id ?? null,
    isAdmin,
    enabled: Boolean(configured && user && profile),
  });

  // Redirect signed-out visitors attempting protected pages to /auth
  useEffect(() => {
    if (!configured || authLoading || isPasswordRecovery) return;
    if (!user && route.name !== "AUTH") {
      returnPathRef.current = pathname;
      navigate("/auth", { replace: true });
    } else if (user && route.name === "AUTH") {
      const target =
        returnPathRef.current && returnPathRef.current !== "/auth"
          ? returnPathRef.current
          : isAdmin
          ? "/admin"
          : "/";
      returnPathRef.current = null;
      navigate(target, { replace: true });
    }
  }, [configured, authLoading, isPasswordRecovery, user, route.name, pathname, isAdmin, navigate]);

  const handleAuthenticated = () => {
    const target =
      returnPathRef.current && returnPathRef.current !== "/auth"
        ? returnPathRef.current
        : "/";
    returnPathRef.current = null;
    navigate(target, { replace: true });
  };

  if (!configured) {
    return (
      <Layout route={route} navigate={navigate}>
        <SetupNotice />
      </Layout>
    );
  }

  if (authLoading) {
    return (
      <Layout route={route} navigate={navigate}>
        <div className="max-w-md mx-auto py-16 space-y-4" aria-busy="true" aria-label="Loading session">
          <div className="h-6 w-44 bg-subtle rounded mx-auto" />
          <div className="h-32 bg-surface border border-line rounded-xl" />
        </div>
      </Layout>
    );
  }

  if (!user || isPasswordRecovery) {
    return (
      <Layout route={route} navigate={navigate}>
        <AuthPage
          initialMode={isPasswordRecovery ? "recovery" : "signin"}
          onAuthenticated={handleAuthenticated}
        />
      </Layout>
    );
  }

  if (profileError || !profile) {
    return (
      <Layout route={route} navigate={navigate}>
        <section className="max-w-lg mx-auto py-12 text-center space-y-4">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Account setup needed
          </h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            {profileError ??
              "Your account profile could not be loaded. Make sure supabase/schema.sql has been run in your Supabase SQL Editor."}
          </p>
          <button
            type="button"
            onClick={() => void refreshProfile()}
            className="px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors cursor-pointer"
          >
            Retry
          </button>
        </section>
      </Layout>
    );
  }

  const isAdminRoute =
    route.name === "ADMIN_QUEUE" || route.name === "ADMIN_DETAIL";

  if (isAdminRoute && !isAdmin) {
    return (
      <Layout route={route} navigate={navigate}>
        <section className="max-w-lg mx-auto py-14 text-center space-y-4">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Admin access required
          </h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            Only the support admin account (<span className="font-mono text-ink">admin@gmail.com</span>) can open the admin queue and view other customers&apos; tickets.
          </p>
          <button
            type="button"
            onClick={() => navigate("/tickets")}
            className="px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Go to My tickets
          </button>
        </section>
      </Layout>
    );
  }

  return (
    <Layout route={route} navigate={navigate}>
      {route.name === "SUBMIT" && (
        <SubmitTicketPage onCreated={refresh} navigate={navigate} />
      )}

      {route.name === "MY_TICKETS" && (
        <MyTicketsPage
          myTickets={myTickets}
          isLoading={ticketsLoading}
          error={ticketsError}
          onRefresh={refresh}
          navigate={navigate}
        />
      )}

      {route.name === "CUSTOMER_DETAIL" && (
        <CustomerTicketDetailPage
          ticketId={route.id}
          revision={revision}
          onUpdated={refresh}
          navigate={navigate}
        />
      )}

      {route.name === "ADMIN_QUEUE" && (
        <AdminQueuePage
          tickets={tickets}
          isLoading={ticketsLoading}
          error={ticketsError}
          onRefresh={refresh}
          navigate={navigate}
        />
      )}

      {route.name === "ADMIN_DETAIL" && (
        <AdminTicketDetailPage
          ticketId={route.id}
          revision={revision}
          onUpdated={refresh}
          navigate={navigate}
        />
      )}

      {route.name === "NOT_FOUND" && (
        <section className="max-w-lg mx-auto py-14 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Page not found
          </h1>
          <p className="mt-2 text-sm text-ink-secondary">
            The page you requested doesn&apos;t exist.
          </p>
          <button
            type="button"
            onClick={() => navigate(isAdmin ? "/admin" : "/")}
            className="mt-6 px-4 py-2 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAdmin ? "Open admin queue" : "Submit a ticket"}
          </button>
        </section>
      )}
    </Layout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
