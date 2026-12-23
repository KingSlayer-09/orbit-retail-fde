import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import type { UserProfile } from "../storage/types";

interface AuthResult {
  error: string | null;
  needsEmailConfirmation?: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isLoading: boolean;
  isPasswordRecovery: boolean;
  profileError: string | null;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (
    fullName: string,
    email: string,
    password: string
  ) => Promise<AuthResult>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  updatePassword: (newPassword: string) => Promise<AuthResult>;
  clearPasswordRecovery: () => void;
  signOut: () => Promise<void>;
  updateDisplayName: (fullName: string) => Promise<{ error: string | null }>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface ProfileRow {
  id: string;
  email: string;
  full_name: string;
  role: "user" | "admin";
  created_at: string;
}

function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name || row.email.split("@")[0],
    role: row.role === "admin" ? "admin" : "user",
    createdAt: row.created_at,
  };
}

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Your Supabase project still has email confirmation turned on. Disable 'Confirm email' in Supabase Dashboard -> Authentication -> Sign In / Providers -> Email, and confirm existing users in SQL Editor.";
  }
  if (lower.includes("user already registered")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (lower.includes("password should be at least")) {
    return "Password must be at least 6 characters.";
  }
  if (lower.includes("rate limit")) {
    return "Supabase temporarily rate-limited this request. Wait a minute and try again—if you're signing up, turn off 'Confirm email' in Supabase Authentication -> Sign In / Providers -> Email to avoid the free-tier email limit.";
  }
  if (lower.includes("failed to fetch") || lower.includes("network")) {
    return "Unable to reach Supabase. Check your connection and try again.";
  }
  return message;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return (
      window.location.hash.includes("type=recovery") ||
      new URLSearchParams(window.location.search).get("type") === "recovery"
    );
  });
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (activeUser: User | null) => {
    if (!supabase || !activeUser) {
      setProfile(null);
      setProfileError(null);
      return;
    }

    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, email, full_name, role, created_at")
        .eq("id", activeUser.id)
        .maybeSingle();

      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") {
          setProfileError(
            "Database tables are not set up yet. Run supabase/schema.sql in your Supabase SQL Editor."
          );
        } else {
          setProfileError("Unable to load your account profile.");
        }
        setProfile(null);
        return;
      }

      if (!data) {
        setProfileError(
          "Your account profile was not found. Make sure supabase/schema.sql has been executed in your Supabase SQL Editor."
        );
        setProfile(null);
        return;
      }

      setProfile(mapProfile(data as ProfileRow));
      setProfileError(null);
    } catch {
      setProfileError("Unable to connect to your account profile.");
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!mounted) return;
        setSession(data.session);
        await loadProfile(data.session?.user ?? null);
        if (mounted) setIsLoading(false);
      })
      .catch(() => {
        if (mounted) setIsLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        if (!mounted) return;
        if (event === "PASSWORD_RECOVERY") {
          setIsPasswordRecovery(true);
        } else if (event === "SIGNED_OUT") {
          setIsPasswordRecovery(false);
        }
        setSession(nextSession);
        // Defer profile lookup to avoid blocking Supabase auth state callback
        window.setTimeout(() => {
          if (!mounted) return;
          void loadProfile(nextSession?.user ?? null).finally(() => {
            if (mounted) setIsLoading(false);
          });
        }, 0);
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!supabase) {
        return { error: "Supabase is not configured yet." };
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        return { error: friendlyAuthError(error.message) };
      }
      setSession(data.session);
      await loadProfile(data.user);
      return { error: null };
    },
    [loadProfile]
  );

  const signUp = useCallback(
    async (
      fullName: string,
      email: string,
      password: string
    ): Promise<AuthResult> => {
      if (!supabase) {
        return { error: "Supabase is not configured yet." };
      }
      const trimmedName = fullName.trim();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: { full_name: trimmedName },
        },
      });
      if (error) {
        return { error: friendlyAuthError(error.message) };
      }
      if (!data.session) {
        return {
          error:
            "Account created, but Supabase did not start a session because 'Confirm email' is still enabled. Disable it in Supabase Dashboard -> Authentication -> Sign In / Providers -> Email, then sign in.",
        };
      }
      setSession(data.session);
      await loadProfile(data.user);
      return { error: null, needsEmailConfirmation: false };
    },
    [loadProfile]
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<AuthResult> => {
      if (!supabase) {
        return { error: "Supabase is not configured yet." };
      }
      const redirectTo =
        typeof window !== "undefined"
          ? `${window.location.origin}/auth`
          : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        redirectTo ? { redirectTo } : undefined
      );
      if (error) {
        if (error.message.toLowerCase().includes("rate limit")) {
          return {
            error:
              "Too many reset emails sent recently. Wait a minute and try again, or reset the password directly in Supabase Dashboard -> Authentication -> Users.",
          };
        }
        return { error: friendlyAuthError(error.message) };
      }
      return { error: null };
    },
    []
  );

  const updatePassword = useCallback(
    async (newPassword: string): Promise<AuthResult> => {
      if (!supabase) {
        return { error: "Supabase is not configured yet." };
      }
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) {
        return { error: friendlyAuthError(error.message) };
      }
      setIsPasswordRecovery(false);
      if (typeof window !== "undefined" && window.location.hash.includes("type=recovery")) {
        window.history.replaceState({}, "", window.location.pathname);
      }
      return { error: null };
    },
    []
  );

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
    if (typeof window !== "undefined" && window.location.hash.includes("type=recovery")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setProfileError(null);
    setIsPasswordRecovery(false);
  }, []);

  const updateDisplayName = useCallback(
    async (fullName: string): Promise<{ error: string | null }> => {
      if (!supabase || !session?.user) {
        return { error: "You must be signed in to update your name." };
      }
      const trimmed = fullName.trim();
      if (!trimmed) {
        return { error: "Enter a display name." };
      }
      const { data, error } = await supabase
        .from("profiles")
        .update({ full_name: trimmed })
        .eq("id", session.user.id)
        .select("id, email, full_name, role, created_at")
        .single();

      if (error) {
        return { error: "Unable to save display name. Please try again." };
      }
      setProfile(mapProfile(data as ProfileRow));
      return { error: null };
    },
    [session]
  );

  const refreshProfile = useCallback(async () => {
    await loadProfile(session?.user ?? null);
  }, [loadProfile, session]);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        isAdmin: profile?.role === "admin",
        isLoading,
        isPasswordRecovery,
        profileError,
        configured: isSupabaseConfigured,
        signIn,
        signUp,
        requestPasswordReset,
        updatePassword,
        clearPasswordRecovery,
        signOut,
        updateDisplayName,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
