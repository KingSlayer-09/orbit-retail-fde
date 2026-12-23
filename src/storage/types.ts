import type { AiCategory, AiPriority } from "../lib/classification";

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";

export type Category =
  | "ORDER"
  | "DELIVERY"
  | "PAYMENT"
  | "RETURN_REFUND"
  | "PRODUCT"
  | "OTHER";

export type Author = "CUSTOMER" | "AGENT";

export type UserRole = "user" | "admin";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  createdAt: string;
}

export interface Message {
  id: string;
  ticketId: string;
  senderId: string;
  author: Author;
  agentName?: string;
  body: string;
  createdAt: string; // ISO-8601 UTC
}

export interface Ticket {
  id: string; // "ORB-7K2P9Q", unique
  userId: string;
  customerName: string; // 1-80 chars, trimmed
  customerEmail: string; // lowercased, trimmed
  orderId?: string; // optional
  category: Category;
  subject: string; // 1-120 chars
  status: TicketStatus;
  messages: Message[]; // messages[0] = original description (author CUSTOMER)
  createdAt: string; // ISO-8601 UTC
  updatedAt: string; // bumped on every change
  firstResponseAt: string | null; // first AGENT message time; never overwritten
  resolvedAt: string | null; // set on RESOLVED, cleared on reopen
  aiCategory?: AiCategory | null;
  aiPriority?: AiPriority | null;
}

export interface NewTicketInput {
  customerName: string;
  orderId?: string;
  category: Category;
  subject: string;
  description: string;
}

export interface TicketFilter {
  status?: TicketStatus | "ACTIVE" | "ALL";
  category?: Category;
  q?: string;
}

export interface TicketRepository {
  list(filter?: TicketFilter): Promise<Ticket[]>;
  get(id: string): Promise<Ticket | null>;
  create(input: NewTicketInput): Promise<Ticket>;
  addMessage(
    id: string,
    msg: { author: Author; body: string; agentName?: string }
  ): Promise<Ticket>;
  setStatus(id: string, status: TicketStatus): Promise<Ticket>;
}

export type RepositoryErrorCode =
  | "NOT_CONFIGURED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "SCHEMA_MISSING"
  | "NETWORK"
  | "UNKNOWN";

export class RepositoryError extends Error {
  code: RepositoryErrorCode;

  constructor(code: RepositoryErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "RepositoryError";
    this.code = code;
  }
}
