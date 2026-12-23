import { supabase } from "./supabase";

export const AI_CATEGORIES = [
  "Account Security",
  "Product Safety",
  "Payment",
  "Refund",
  "Delivery",
  "Product Support",
  "Warranty",
  "Positive Feedback",
  "General Enquiry",
] as const;

export type AiCategory = (typeof AI_CATEGORIES)[number];

export const AI_PRIORITIES = ["P0", "P1", "P2", "P3"] as const;

export type AiPriority = (typeof AI_PRIORITIES)[number];

export interface TicketClassification {
  ticket_id: string;
  category: AiCategory;
  priority: AiPriority;
}

export interface ClassificationResponse {
  tickets: TicketClassification[];
}

export interface ClassifiableTicketInput {
  ticket_id: string;
  subject: string;
  description: string;
}

export function priorityLabel(priority: AiPriority): string {
  switch (priority) {
    case "P0":
      return "Critical";
    case "P1":
      return "High";
    case "P2":
      return "Medium";
    case "P3":
      return "Low";
  }
}

export function priorityColorClass(priority: AiPriority): string {
  switch (priority) {
    case "P0":
      return "text-red-700 font-bold";
    case "P1":
      return "text-orange-700 font-semibold";
    case "P2":
      return "text-blue-700 font-medium";
    case "P3":
      return "text-ink-secondary font-medium";
  }
}

export function priorityRank(priority?: AiPriority | null): number {
  switch (priority) {
    case "P0":
      return 0;
    case "P1":
      return 1;
    case "P2":
      return 2;
    case "P3":
      return 3;
    default:
      return 4;
  }
}

export async function classifyTicketsWithApi(
  tickets: ClassifiableTicketInput[]
): Promise<TicketClassification[]> {
  if (tickets.length === 0) return [];

  let accessToken = "";
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    accessToken = data.session?.access_token ?? "";
  }

  if (!accessToken) {
    throw new Error("Please sign in to run AI classification.");
  }

  const response = await fetch("/api/classify-tickets", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ tickets }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    tickets?: TicketClassification[];
    error?: string;
  };

  if (!response.ok) {
    if (response.status === 404 && !payload.error) {
      throw new Error(
        "AI classification endpoint (/api/classify-tickets) was not found (HTTP 404). Make sure api/classify-tickets.ts and vercel.json are pushed and redeployed."
      );
    }
    throw new Error(
      payload.error || `Unable to classify tickets (HTTP ${response.status}).`
    );
  }

  if (!Array.isArray(payload.tickets)) {
    throw new Error("Received an unexpected classification response.");
  }

  return payload.tickets;
}
