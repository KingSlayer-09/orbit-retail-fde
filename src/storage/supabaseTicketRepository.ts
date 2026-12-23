import {
  type AiCategory,
  type AiPriority,
  type TicketClassification,
  priorityRank,
} from "../lib/classification";
import { supabase } from "../lib/supabase";
import {
  type Author,
  type Category,
  type Message,
  type NewTicketInput,
  RepositoryError,
  type Ticket,
  type TicketFilter,
  type TicketRepository,
  type TicketStatus,
} from "./types";

interface MessageRow {
  id: string;
  ticket_id: string;
  sender_id: string;
  author: Author;
  agent_name: string | null;
  body: string;
  created_at: string;
}

interface TicketRow {
  id: string;
  user_id: string;
  customer_name: string;
  customer_email: string;
  order_id: string | null;
  category: Category;
  subject: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  first_response_at: string | null;
  resolved_at: string | null;
  ai_category?: AiCategory | null;
  ai_priority?: AiPriority | null;
  messages?: MessageRow[];
}

function mapMessage(row: MessageRow): Message {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderId: row.sender_id,
    author: row.author,
    ...(row.agent_name ? { agentName: row.agent_name } : {}),
    body: row.body,
    createdAt: row.created_at,
  };
}

const sessionClassifications = new Map<string, TicketClassification>();

function mapTicket(row: TicketRow): Ticket {
  const messages = [...(row.messages ?? [])]
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    .map(mapMessage);

  const sessionOverlay = sessionClassifications.get(row.id);

  return {
    id: row.id,
    userId: row.user_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    ...(row.order_id ? { orderId: row.order_id } : {}),
    category: row.category,
    subject: row.subject,
    status: row.status,
    messages,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    firstResponseAt: row.first_response_at,
    resolvedAt: row.resolved_at,
    aiCategory: row.ai_category ?? sessionOverlay?.category ?? null,
    aiPriority: row.ai_priority ?? sessionOverlay?.priority ?? null,
  };
}

interface SupabaseLikeError {
  code?: string;
  message?: string;
  status?: number;
}

function mapSupabaseError(err: unknown, fallback: string): RepositoryError {
  if (err instanceof RepositoryError) return err;
  const e = err as SupabaseLikeError | null;
  const code = e?.code ?? "";
  const msg = (e?.message ?? "").toLowerCase();

  if (code === "42P01" || code === "PGRST205" || code === "PGRST202") {
    return new RepositoryError(
      "SCHEMA_MISSING",
      "Database tables are missing. Run supabase/schema.sql in your Supabase SQL Editor first.",
      { cause: err }
    );
  }
  if (code === "42501" || e?.status === 403 || msg.includes("row-level security")) {
    return new RepositoryError(
      "FORBIDDEN",
      "You do not have permission to perform this action.",
      { cause: err }
    );
  }
  if (e?.status === 401 || code === "PGRST301" || msg.includes("jwt")) {
    return new RepositoryError(
      "UNAUTHENTICATED",
      "Your session has expired. Please sign in again.",
      { cause: err }
    );
  }
  if (code === "23514") {
    return new RepositoryError(
      "VALIDATION",
      "One or more fields failed database validation. Please review your input.",
      { cause: err }
    );
  }
  if (msg.includes("failed to fetch") || msg.includes("network")) {
    return new RepositoryError(
      "NETWORK",
      "Unable to reach Supabase. Check your connection and try again.",
      { cause: err }
    );
  }
  return new RepositoryError("UNKNOWN", fallback, { cause: err });
}

const TICKET_SELECT_BASE = `
  id,
  user_id,
  customer_name,
  customer_email,
  order_id,
  category,
  subject,
  status,
  created_at,
  updated_at,
  first_response_at,
  resolved_at,
  messages (
    id,
    ticket_id,
    sender_id,
    author,
    agent_name,
    body,
    created_at
  )
`;

const TICKET_SELECT_WITH_AI = `
  id,
  user_id,
  customer_name,
  customer_email,
  order_id,
  category,
  subject,
  status,
  created_at,
  updated_at,
  first_response_at,
  resolved_at,
  ai_category,
  ai_priority,
  messages (
    id,
    ticket_id,
    sender_id,
    author,
    agent_name,
    body,
    created_at
  )
`;

function isMissingColumnError(err: unknown): boolean {
  const e = err as SupabaseLikeError | null;
  const code = e?.code ?? "";
  const msg = (e?.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("ai_category") ||
    msg.includes("ai_priority")
  );
}

export class SupabaseTicketRepository implements TicketRepository {
  private aiColumnsSupported = true;

  private getSelect(): string {
    return this.aiColumnsSupported ? TICKET_SELECT_WITH_AI : TICKET_SELECT_BASE;
  }

  hasAiColumnsSupport(): boolean {
    return this.aiColumnsSupported;
  }

  private getClient() {
    if (!supabase) {
      throw new RepositoryError(
        "NOT_CONFIGURED",
        "Supabase is not configured. Add VITE_SUPABASE_ANON_KEY in Settings -> Secrets."
      );
    }
    return supabase;
  }

  private async getCurrentUserId(): Promise<string> {
    const client = this.getClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      throw new RepositoryError(
        "UNAUTHENTICATED",
        "Please sign in to continue."
      );
    }
    return data.user.id;
  }

  async list(filter?: TicketFilter): Promise<Ticket[]> {
    const client = this.getClient();

    const runQuery = async (select: string) => {
      let query = client.from("tickets").select(select);
      if (filter?.status === "ACTIVE") {
        query = query.neq("status", "RESOLVED");
      } else if (filter?.status && filter.status !== "ALL") {
        query = query.eq("status", filter.status);
      }
      if (filter?.category) {
        query = query.eq("category", filter.category);
      }
      return query;
    };

    let data: unknown = null;
    let error: SupabaseLikeError | null = null;

    {
      const res = await runQuery(this.getSelect());
      data = res.data;
      error = res.error;
    }
    if (error && this.aiColumnsSupported && isMissingColumnError(error)) {
      this.aiColumnsSupported = false;
      const res = await runQuery(TICKET_SELECT_BASE);
      data = res.data;
      error = res.error;
    }

    if (error) {
      throw mapSupabaseError(error, "Unable to load tickets.");
    }

    let tickets = ((data ?? []) as TicketRow[]).map(mapTicket);

    if (filter?.q && filter.q.trim().length > 0) {
      const q = filter.q.trim().toLowerCase();
      tickets = tickets.filter(
        (t) =>
          t.id.toLowerCase().includes(q) ||
          t.customerEmail.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          t.customerName.toLowerCase().includes(q) ||
          (t.aiCategory ?? "").toLowerCase().includes(q)
      );
    }

    // Default queue order: unanswered first, then highest AI priority (P0->P3), then oldest createdAt
    tickets.sort((a, b) => {
      const aUnanswered =
        a.status !== "RESOLVED" && a.firstResponseAt === null ? 0 : 1;
      const bUnanswered =
        b.status !== "RESOLVED" && b.firstResponseAt === null ? 0 : 1;
      if (aUnanswered !== bUnanswered) return aUnanswered - bUnanswered;
      const prioDiff = priorityRank(a.aiPriority) - priorityRank(b.aiPriority);
      if (prioDiff !== 0) return prioDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    return tickets;
  }

  async listForUser(userId: string): Promise<Ticket[]> {
    const client = this.getClient();

    let data: unknown = null;
    let error: SupabaseLikeError | null = null;

    {
      const res = await client
        .from("tickets")
        .select(this.getSelect())
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      data = res.data;
      error = res.error;
    }

    if (error && this.aiColumnsSupported && isMissingColumnError(error)) {
      this.aiColumnsSupported = false;
      const res = await client
        .from("tickets")
        .select(TICKET_SELECT_BASE)
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      data = res.data;
      error = res.error;
    }

    if (error) {
      throw mapSupabaseError(error, "Unable to load your tickets.");
    }
    return ((data ?? []) as TicketRow[]).map(mapTicket);
  }

  async get(id: string): Promise<Ticket | null> {
    const client = this.getClient();
    const normalized = id.trim().toUpperCase();

    let data: unknown = null;
    let error: SupabaseLikeError | null = null;

    {
      const res = await client
        .from("tickets")
        .select(this.getSelect())
        .eq("id", normalized)
        .maybeSingle();
      data = res.data;
      error = res.error;
    }

    if (error && this.aiColumnsSupported && isMissingColumnError(error)) {
      this.aiColumnsSupported = false;
      const res = await client
        .from("tickets")
        .select(TICKET_SELECT_BASE)
        .eq("id", normalized)
        .maybeSingle();
      data = res.data;
      error = res.error;
    }

    if (error) {
      throw mapSupabaseError(error, "Unable to load ticket.");
    }
    if (!data) return null;
    return mapTicket(data as TicketRow);
  }

  private generateTicketId(): string {
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const bytes = new Uint8Array(6);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 6; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    let suffix = "";
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
    return `ORB-${suffix}`;
  }

  async create(input: NewTicketInput): Promise<Ticket> {
    const client = this.getClient();
    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData.user) {
      throw new RepositoryError("UNAUTHENTICATED", "Please sign in to continue.");
    }
    const userId = userData.user.id;
    const userEmail = (userData.user.email ?? "").trim().toLowerCase();

    const { data: ticketId, error } = await client.rpc(
      "create_ticket_with_message",
      {
        p_customer_name: input.customerName.trim(),
        p_order_id: input.orderId?.trim() || null,
        p_category: input.category,
        p_subject: input.subject.trim(),
        p_description: input.description.trim(),
      }
    );

    let createdId: string | null = typeof ticketId === "string" ? ticketId : null;

    if (error || !createdId) {
      const rpcErr = error as SupabaseLikeError | null;
      const rpcMsg = (rpcErr?.message ?? "").toLowerCase();
      const isMissingFunctionError =
        rpcErr?.code === "42883" ||
        rpcErr?.code === "PGRST202" ||
        rpcMsg.includes("gen_random_bytes");

      if (!isMissingFunctionError) {
        console.error("Supabase create_ticket_with_message failed:", error);
        throw mapSupabaseError(
          error,
          rpcErr?.code
            ? `Unable to create ticket (error ${rpcErr.code}).`
            : "Unable to create ticket."
        );
      }

      // Fallback using RLS-protected direct inserts (handles older schema.sql before gen_random_bytes fix)
      let insertedId: string | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidateId = this.generateTicketId();
        const { error: ticketInsertErr } = await client.from("tickets").insert({
          id: candidateId,
          user_id: userId,
          customer_name: input.customerName.trim(),
          customer_email: userEmail,
          order_id: input.orderId?.trim() || null,
          category: input.category,
          subject: input.subject.trim(),
          status: "OPEN",
        });

        if (!ticketInsertErr) {
          insertedId = candidateId;
          break;
        }
        if (ticketInsertErr.code !== "23505") {
          console.error("Supabase ticket insert failed:", ticketInsertErr);
          throw mapSupabaseError(ticketInsertErr, "Unable to create ticket.");
        }
      }

      if (!insertedId) {
        throw new RepositoryError(
          "UNKNOWN",
          "Unable to generate a unique ticket ID. Please try again."
        );
      }

      const { error: messageInsertErr } = await client.from("messages").insert({
        ticket_id: insertedId,
        sender_id: userId,
        author: "CUSTOMER",
        body: input.description.trim(),
      });

      if (messageInsertErr) {
        console.error("Supabase initial message insert failed:", messageInsertErr);
        throw mapSupabaseError(
          messageInsertErr,
          "Ticket header was created, but the message could not be saved."
        );
      }

      createdId = insertedId;
    }

    const created = await this.get(createdId);
    if (!created) {
      throw new RepositoryError(
        "UNKNOWN",
        "Ticket was created, but could not be reloaded. Check My tickets."
      );
    }
    return created;
  }

  async addMessage(
    id: string,
    msg: { author: Author; body: string; agentName?: string }
  ): Promise<Ticket> {
    const client = this.getClient();
    const userId = await this.getCurrentUserId();
    const trimmed = msg.body.trim();
    if (!trimmed) {
      throw new RepositoryError("VALIDATION", "Message cannot be empty.");
    }

    const normalizedId = id.trim().toUpperCase();
    const { error } = await client.from("messages").insert({
      ticket_id: normalizedId,
      sender_id: userId,
      author: msg.author,
      agent_name: msg.author === "AGENT" ? msg.agentName?.trim() || null : null,
      body: trimmed,
    });

    if (error) {
      throw mapSupabaseError(error, "Unable to send message.");
    }

    const updated = await this.get(normalizedId);
    if (!updated) {
      throw new RepositoryError("NOT_FOUND", "Ticket not found.");
    }
    return updated;
  }

  async setStatus(id: string, status: TicketStatus): Promise<Ticket> {
    const client = this.getClient();
    await this.getCurrentUserId();
    const normalizedId = id.trim().toUpperCase();

    const { error } = await client
      .from("tickets")
      .update({ status })
      .eq("id", normalizedId);

    if (error) {
      throw mapSupabaseError(error, "Unable to update ticket status.");
    }

    const updated = await this.get(normalizedId);
    if (!updated) {
      throw new RepositoryError("NOT_FOUND", "Ticket not found.");
    }
    return updated;
  }

  async saveClassifications(
    items: TicketClassification[]
  ): Promise<{ persisted: boolean; missingColumns: boolean }> {
    if (items.length === 0) return { persisted: true, missingColumns: false };

    // Always keep session overlay in sync so queue & detail stay consistent
    for (const item of items) {
      sessionClassifications.set(item.ticket_id.trim().toUpperCase(), item);
    }

    const client = this.getClient();
    let missingColumns = !this.aiColumnsSupported;

    if (missingColumns) {
      return { persisted: false, missingColumns: true };
    }

    for (const item of items) {
      const { error: rpcError } = await client.rpc(
        "save_ticket_classification",
        {
          p_ticket_id: item.ticket_id,
          p_category: item.category,
          p_priority: item.priority,
        }
      );

      if (!rpcError) continue;

      if (isMissingColumnError(rpcError)) {
        this.aiColumnsSupported = false;
        missingColumns = true;
        return { persisted: false, missingColumns: true };
      }

      // Fallback to direct update if RPC isn't deployed yet
      if (rpcError.code === "42883" || rpcError.code === "PGRST202") {
        const { error: updateError } = await client
          .from("tickets")
          .update({
            ai_category: item.category,
            ai_priority: item.priority,
          })
          .eq("id", item.ticket_id.trim().toUpperCase());

        if (updateError) {
          if (isMissingColumnError(updateError)) {
            this.aiColumnsSupported = false;
            return { persisted: false, missingColumns: true };
          }
          console.error("Failed to persist ticket classification:", updateError);
          return { persisted: false, missingColumns: false };
        }
        continue;
      }

      console.error("save_ticket_classification failed:", rpcError);
      return { persisted: false, missingColumns: false };
    }

    return { persisted: true, missingColumns: false };
  }
}

export const ticketRepository = new SupabaseTicketRepository();
