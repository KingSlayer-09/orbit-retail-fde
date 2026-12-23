import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { ticketRepository } from "../storage/supabaseTicketRepository";
import { RepositoryError, type Ticket } from "../storage/types";

interface UseTicketStoreOptions {
  userId: string | null;
  isAdmin: boolean;
  enabled: boolean;
}

/**
 * Loads tickets scoped to the signed-in user (or all tickets for admin),
 * and keeps views fresh via Supabase Realtime subscriptions.
 */
export function useTicketStore({ userId, isAdmin, enabled }: UseTicketStoreOptions) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [myTickets, setMyTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const refresh = useCallback(async () => {
    if (!enabled || !userId) {
      setTickets([]);
      setMyTickets([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const own = await ticketRepository.listForUser(userId);
      setMyTickets(own);

      if (isAdmin) {
        const all = await ticketRepository.list();
        setTickets(all);
      } else {
        setTickets([]);
      }
      setRevision((r) => r + 1);
    } catch (err) {
      if (err instanceof RepositoryError) {
        setError(err.message);
      } else {
        setError("Unable to load tickets from Supabase.");
      }
    } finally {
      setIsLoading(false);
    }
  }, [enabled, userId, isAdmin]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Live updates via Supabase Realtime (gracefully ignored if publication isn't enabled)
  useEffect(() => {
    const client = supabase;
    if (!enabled || !userId || !client) return;

    const channel = client
      .channel(`orbit-tickets-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tickets" },
        () => {
          void refresh();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages" },
        () => {
          void refresh();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [enabled, userId, refresh]);

  return {
    tickets,
    myTickets,
    isLoading,
    error,
    revision,
    refresh,
  };
}
