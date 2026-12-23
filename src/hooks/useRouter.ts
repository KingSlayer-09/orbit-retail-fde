import { useCallback, useEffect, useState } from "react";

export type AppRoute =
  | { name: "AUTH" }
  | { name: "SUBMIT" }
  | { name: "MY_TICKETS" }
  | { name: "CUSTOMER_DETAIL"; id: string }
  | { name: "ADMIN_QUEUE" }
  | { name: "ADMIN_DETAIL"; id: string }
  | { name: "NOT_FOUND"; path: string };

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, "") || "/";

  if (clean === "/auth") {
    return { name: "AUTH" };
  }
  if (clean === "/") {
    return { name: "SUBMIT" };
  }
  if (clean === "/tickets") {
    return { name: "MY_TICKETS" };
  }
  const customerMatch = clean.match(/^\/tickets\/([^/]+)$/);
  if (customerMatch) {
    return { name: "CUSTOMER_DETAIL", id: decodeURIComponent(customerMatch[1]) };
  }
  if (clean === "/admin") {
    return { name: "ADMIN_QUEUE" };
  }
  const adminMatch = clean.match(/^\/admin\/tickets\/([^/]+)$/);
  if (adminMatch) {
    return { name: "ADMIN_DETAIL", id: decodeURIComponent(adminMatch[1]) };
  }
  return { name: "NOT_FOUND", path: clean };
}

export function useRouter() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/"
  );

  useEffect(() => {
    const handlePop = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", handlePop);
    return () => window.removeEventListener("popstate", handlePop);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    if (typeof window === "undefined") return;
    if (window.location.pathname === to) return;
    if (options?.replace) {
      window.history.replaceState({}, "", to);
    } else {
      window.history.pushState({}, "", to);
    }
    setPathname(to);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  return {
    pathname,
    route: parseRoute(pathname),
    navigate,
  };
}
