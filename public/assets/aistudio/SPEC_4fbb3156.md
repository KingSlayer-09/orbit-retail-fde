# SPEC — Orbit Retail Support Ticketing (v1)

| Field | Value |
|---|---|
| Owner | Ravi (Orbit Retail) |
| Version | v1 (prototype) |
| Status | Draft |
| Last updated | 2026-12-19 |

---

## 0. Context & Goals

**Problem:** Orbit Retail gets ~4,000 support tickets a week. 11 agents handle them manually, and the median first response time (FRT) is **19 hours**.

**v1 goal:** Give the team one simple web app where customers raise tickets and agents work through them from a single queue. Every ticket gets timestamps, so FRT can be measured and brought down.

**Success metrics**
| Metric | Baseline | v1 target |
|---|---|---|
| Median first response time | 19 h | < 4 h (assumption; confirm with Ravi) |
| Tickets with a recorded `firstResponseAt` | 0% | 100% |
| Tickets lost or unaccounted | unknown | 0 |

**In scope:** ticket submission, the customer's own ticket list, an admin queue, agent replies, resolving tickets.
**Out of scope (v1):** auth/roles, email notifications, attachments, SLA timers, assignment rules, analytics dashboards, a backend or database.

### ⚠️ Constraint conflicts (read this first)
These are facts about how browsers work. They limit what v1 can be.

1. **localStorage belongs to one browser on one device.** A ticket a customer submits on their phone is saved **only in that browser**. An agent opening `/admin` on another machine **will not see it**. With *no backend*, the end-to-end flow (customer → agent) works only when both use the **same browser profile on the same origin**. So v1 is a **single-device prototype or demo**. It is not a production system for 4,000 tickets a week.
2. **Capacity.** localStorage usually allows about 5 MB per origin. At roughly 1–2 KB per ticket (with a couple of messages), that is about 2,500–5,000 tickets, which is **about one week of Orbit's volume**.
3. **`/admin` has no protection.** Without auth, anyone who knows the URL can read, reply to and resolve any ticket stored in that browser.

**Recommendation for v2:** add a small backend (an API plus a database such as Postgres or DynamoDB) and agent auth. Write the v1 storage layer behind a `TicketRepository` interface, so swapping localStorage for an API needs no UI rewrite.

---

## 1. Users

| Persona | Who | Goals | Access in v1 |
|---|---|---|---|
| **Customer** | Shopper with an order, payment or delivery issue | Raise an issue quickly with no account; check its status; read agent replies | `/` (submit), `/tickets` (my tickets), `/tickets/:id` (detail) |
| **Support Agent** (11) | Orbit support staff | See every ticket in one queue; work through the oldest or unanswered first; reply; resolve | `/admin`, `/admin/tickets/:id` |
| **Owner (Ravi)** | Business owner | See volume and FRT improving | Uses `/admin` (no separate view in v1) |

**Identity without auth**
- **Customer:** identified by **email** (required on the form). "My tickets" shows tickets created in this browser (their IDs are kept in localStorage) **plus** an optional lookup by email + ticket ID.
- **Agent:** on first visit to `/admin`, the agent types a **display name** (e.g. "Neha"). It is saved in localStorage as `orbit.agentName` and stamped on replies. This is *not* security; it only gives attribution.

---

## 2. Flows

### 2.1 Customer — submit a ticket
```
[/] Submit form
  → fill: name*, email*, order ID (optional), category*, subject*, description*
  → client-side validation
      ✗ show field errors inline, keep entered values
      ✓ generate ticket ID (ORB-XXXXXX), status = OPEN, createdAt = now
  → save to localStorage (orbit.tickets.v1)
      ✗ storage error → show error, keep form data, do NOT show success
      ✓ add ID to orbit.myTicketIds
  → confirmation screen: "Ticket ORB-7K2P9Q created", with a link to view it
```
**Acceptance criteria**
- The submit button is disabled while saving, so a double-click cannot create two tickets.
- The ticket ID is shown and can be copied.
- After a refresh, the ticket appears under "My tickets".

### 2.2 Customer — view my tickets
```
[/tickets]
  → load tickets whose id ∈ orbit.myTicketIds
  → list: ID, subject, status badge, last updated, "New reply" indicator
  → optional: "Find a ticket" by email + ticket ID (both must match)
  → click → [/tickets/:id] detail: original message + conversation thread (oldest → newest)
  → customer can add a follow-up message while status ≠ RESOLVED
  → on a RESOLVED ticket: "Reopen" button (adds a message, status → OPEN)
```

### 2.3 Agent — work the queue
```
[/admin]
  → no agentName? → prompt for display name → save
  → queue table: ID, subject, customer email, category, status, age, last activity
  → default filter: status ≠ RESOLVED; sort: unanswered first, then oldest createdAt
  → filters: status, category; search: ID / email / subject
  → click → [/admin/tickets/:id]
```

### 2.4 Agent — reply and resolve
```
[/admin/tickets/:id]
  → see full thread + customer details
  → type reply → Send
      → append message {author: AGENT, agentName}
      → if firstResponseAt is null → set firstResponseAt = now
      → status: OPEN → IN_PROGRESS
  → "Resolve" → status = RESOLVED, resolvedAt = now
      (allowed without a reply, but show a confirm dialog: "Resolve without replying?")
  → "Reopen" on a RESOLVED ticket → status = OPEN, resolvedAt = null
```

### 2.5 Status lifecycle
```
        agent replies              agent resolves
OPEN ─────────────────▶ IN_PROGRESS ─────────────▶ RESOLVED
  │                         ▲   │                      │
  │   customer follow-up    │   │                      │
  │   (stays IN_PROGRESS) ──┘   │                      │
  └──────────── agent resolves ─┴──────────────────────┤
                                                       │
            customer or agent reopens ◀────────────────┘  → OPEN
```
| From | To | Trigger |
|---|---|---|
| OPEN | IN_PROGRESS | First agent reply |
| OPEN / IN_PROGRESS | RESOLVED | Agent clicks Resolve |
| RESOLVED | OPEN | Customer or agent reopens; a customer message on a resolved ticket also reopens it |

---

## 3. Edge Cases

### 3.1 Storage
| # | Case | Expected behaviour |
|---|---|---|
| S1 | localStorage unavailable (Safari private mode, disabled by policy, iframe sandbox) | Detect at startup with a write/read/remove test. Show a blocking banner: "Your browser is blocking storage; tickets can't be saved." Disable submit. |
| S2 | Quota exceeded (`QuotaExceededError`) on save | Catch it, keep the user's input, and show "Storage full." Never leave a half-written state (write the whole serialized array in one `setItem`). |
| S3 | Corrupt or unparseable JSON under `orbit.tickets.v1` | Do not crash. Back up the raw string to `orbit.tickets.corrupt.<timestamp>`, start with an empty list, and show a warning on `/admin`. |
| S4 | Old schema version | Run a migration on load using `schemaVersion`. Unknown future version → read-only mode plus a warning. |
| S5 | Same browser, two tabs (e.g. a customer tab and an admin tab) | Listen to the `storage` event and re-render. Before every write, **re-read the latest data, apply the change, then write** (read-modify-write), so one tab doesn't overwrite the other's changes. |
| S6 | Two agents resolve or reply to the same ticket in two tabs | Last write wins per field, but messages are appended (never replaced). Each ticket carries `updatedAt`; if the record changed since it was opened, show "This ticket was updated. Reload?" |
| S7 | Customer clears browser data | Their "My tickets" list is gone, and so are the tickets themselves (same storage). Note this in the UI: "Tickets are stored in this browser only." |

### 3.2 Input & validation
| # | Case | Expected behaviour |
|---|---|---|
| V1 | Empty or whitespace-only required fields | Trim, then reject with an inline error. |
| V2 | Invalid email | Basic pattern check (`x@y.z`); lowercase and trim before storing. |
| V3 | Very long input | Subject ≤ 120 chars; description and messages ≤ 5,000 chars, with a live counter. |
| V4 | HTML/script in any field (`<script>`, `<img onerror>`) | **Always render as text** (`textContent`, never `innerHTML`). This is stored XSS, and `/admin` is the target. |
| V5 | Emoji, Hindi or other Unicode text | Fully supported; count length by characters, not bytes. |
| V6 | Double-click or Enter spam on submit or reply | Disable the button while saving; make the action idempotent per click. |
| V7 | Order ID with a wrong format | Optional field; accept alphanumerics and `-` only and warn on anything else, without blocking. |

### 3.3 Navigation & state
| # | Case | Expected behaviour |
|---|---|---|
| N1 | `/tickets/:id` with an unknown ID | "Ticket not found" page with a link back. |
| N2 | `/tickets/:id` for a ticket not in this browser's `myTicketIds` | v1: show it only if the lookup (email + ID) matches; otherwise "Not found" (don't confirm it exists). |
| N3 | Empty states | No tickets: "You haven't raised any tickets." Empty queue: "All caught up 🎉". |
| N4 | Agent without a display name | Name prompt before the queue; the name can be changed from the header. |
| N5 | Replying to a RESOLVED ticket | Agent: allowed, and the ticket reopens to IN_PROGRESS. Customer: the message reopens it to OPEN. |
| N6 | Resolving with no agent reply | Allowed after confirmation; `firstResponseAt` stays null, so it is reported as "resolved without response". |
| N7 | Device clock is wrong | Accepted limitation in v1 (timestamps come from the client). Document it; v2 server timestamps fix it. |
| N8 | Timezones | Store ISO-8601 UTC; display in the viewer's local time plus relative age ("3h ago"). |
| N9 | Ticket ID collision | Generate the ID, check it against existing IDs, regenerate on a clash (crypto-random, 6 chars from an unambiguous alphabet = ~1 billion combinations). |

---

## 4. Data

### 4.1 Storage keys
| Key | Type | Purpose |
|---|---|---|
| `orbit.tickets.v1` | JSON `TicketStore` | All tickets (single source of truth) |
| `orbit.myTicketIds` | JSON `string[]` | Ticket IDs created in this browser (customer view) |
| `orbit.agentName` | `string` | Agent display name for attribution |

### 4.2 Schema (TypeScript)
```ts
type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";
type Category = "ORDER" | "DELIVERY" | "PAYMENT" | "RETURN_REFUND" | "PRODUCT" | "OTHER";
type Author = "CUSTOMER" | "AGENT";

interface TicketStore {
  schemaVersion: 1;
  tickets: Ticket[];
}

interface Ticket {
  id: string;               // "ORB-7K2P9Q", unique
  customerName: string;     // 1–80 chars, trimmed
  customerEmail: string;    // lowercased, trimmed
  orderId?: string;         // optional
  category: Category;
  subject: string;          // 1–120 chars
  status: TicketStatus;
  messages: Message[];      // messages[0] = original description (author CUSTOMER)
  createdAt: string;        // ISO-8601 UTC
  updatedAt: string;        // bumped on every change
  firstResponseAt: string | null; // first AGENT message time; never overwritten
  resolvedAt: string | null;      // set on RESOLVED, cleared on reopen
}

interface Message {
  id: string;               // crypto.randomUUID()
  author: Author;
  agentName?: string;       // set when author = AGENT
  body: string;             // 1–5000 chars, stored as plain text
  createdAt: string;        // ISO-8601 UTC
}
```

### 4.3 Example record
```json
{
  "schemaVersion": 1,
  "tickets": [
    {
      "id": "ORB-7K2P9Q",
      "customerName": "Priya Shah",
      "customerEmail": "priya@example.com",
      "orderId": "OR-100245",
      "category": "DELIVERY",
      "subject": "Order not delivered yet",
      "status": "IN_PROGRESS",
      "messages": [
        { "id": "b1f…", "author": "CUSTOMER", "body": "Expected delivery was 15 Dec, still not received.", "createdAt": "2026-12-18T04:10:00Z" },
        { "id": "c9a…", "author": "AGENT", "agentName": "Neha", "body": "Checking with the courier, will update within 2 hours.", "createdAt": "2026-12-18T06:02:00Z" }
      ],
      "createdAt": "2026-12-18T04:10:00Z",
      "updatedAt": "2026-12-18T06:02:00Z",
      "firstResponseAt": "2026-12-18T06:02:00Z",
      "resolvedAt": null
    }
  ]
}
```

### 4.4 Derived metrics (computed on `/admin`, not stored)
| Metric | Formula |
|---|---|
| First response time (per ticket) | `firstResponseAt − createdAt` |
| Median FRT | Median over tickets where `firstResponseAt != null` (selected date range) |
| Unanswered count | `status != RESOLVED && firstResponseAt == null` |
| Resolution time | `resolvedAt − createdAt` |
| Open backlog | Count where `status != RESOLVED` |

### 4.5 Storage-layer contract (so v2 can swap in an API)
```ts
interface TicketRepository {
  list(filter?: { status?: TicketStatus; category?: Category; q?: string }): Ticket[];
  get(id: string): Ticket | null;
  create(input: NewTicketInput): Ticket;
  addMessage(id: string, msg: { author: Author; body: string; agentName?: string }): Ticket;
  setStatus(id: string, status: TicketStatus): Ticket;
}
// v1: LocalStorageTicketRepository   v2: HttpTicketRepository (same interface)
```

---

## 5. Assumptions & Open Questions
| # | Item | Type |
|---|---|---|
| A1 | v1 is a single-browser prototype or demo, not production (see Section 0 conflicts) | Assumption, **needs Ravi's sign-off** |
| A2 | FRT target < 4 h | Assumption |
| A3 | Ticket categories as listed in 4.2 | Assumption |
| Q1 | Should customers get an email confirmation? (Needs a backend; v2.) | Open |
| Q2 | Should agents be able to assign or claim tickets to avoid duplicate replies across 11 people? | Open (recommended for v2) |
| Q3 | Data retention: archive or delete resolved tickets after N days to stay under the storage quota? | Open |
