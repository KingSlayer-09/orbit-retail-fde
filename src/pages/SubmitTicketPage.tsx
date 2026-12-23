import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check, Copy } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { classifyTicketsWithApi } from "../lib/classification";
import { ticketRepository } from "../storage/supabaseTicketRepository";
import {
  type Category,
  RepositoryError,
  type Ticket,
} from "../storage/types";
import {
  CATEGORIES,
  LIMITS,
  type SubmitFormErrors,
  type SubmitFormValues,
  charLength,
  getOrderIdWarning,
  validateSubmitForm,
} from "../utils/validation";

interface SubmitTicketPageProps {
  onCreated: () => Promise<void>;
  navigate: (to: string) => void;
}

export function SubmitTicketPage({
  onCreated,
  navigate,
}: SubmitTicketPageProps) {
  const { profile, isAdmin } = useAuth();
  const [values, setValues] = useState<SubmitFormValues>({
    customerName: profile?.fullName ?? "",
    customerEmail: profile?.email ?? "",
    orderId: "",
    category: "ORDER",
    subject: "",
    description: "",
  });
  const [errors, setErrors] = useState<SubmitFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [createdTicket, setCreatedTicket] = useState<Ticket | null>(null);
  const [copied, setCopied] = useState(false);
  const savingLockRef = useRef(false);

  // Sync profile name & email once loaded
  useEffect(() => {
    if (!profile) return;
    setValues((prev) => ({
      ...prev,
      customerName: prev.customerName || profile.fullName,
      customerEmail: profile.email,
    }));
  }, [profile]);

  const orderIdWarning = getOrderIdWarning(values.orderId);
  const subjectLen = charLength(values.subject);
  const descriptionLen = charLength(values.description);

  const updateField = <K extends keyof SubmitFormValues>(
    field: K,
    value: SubmitFormValues[K]
  ) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (submitError) setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingLockRef.current || isSaving) return;

    const validationErrors = validateSubmitForm({
      ...values,
      customerEmail: profile?.email ?? values.customerEmail,
    });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    savingLockRef.current = true;
    setIsSaving(true);
    setSubmitError(null);

    try {
      const ticket = await ticketRepository.create({
        customerName: values.customerName,
        orderId: values.orderId,
        category: values.category,
        subject: values.subject,
        description: values.description,
      });

      // Classify newly created ticket automatically in the background (non-blocking)
      void classifyTicketsWithApi([
        {
          ticket_id: ticket.id,
          subject: ticket.subject,
          description: values.description.trim(),
        },
      ])
        .then(async (classified) => {
          if (classified.length > 0) {
            await ticketRepository.saveClassifications(classified);
            await onCreated();
          }
        })
        .catch(() => {
          // Ticket creation succeeded; admin can classify later from the queue
        });

      await onCreated();
      setCreatedTicket(ticket);
      setValues({
        customerName: profile?.fullName ?? "",
        customerEmail: profile?.email ?? "",
        orderId: "",
        category: "ORDER",
        subject: "",
        description: "",
      });
      setErrors({});
    } catch (err) {
      if (err instanceof RepositoryError) {
        setSubmitError(err.message);
      } else {
        setSubmitError("Unable to save your ticket. Please try again.");
      }
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  if (createdTicket) {
    return (
      <section className="max-w-xl mx-auto py-8 sm:py-12">
        <div className="bg-surface border border-line rounded-xl p-6 sm:p-8">
          <p className="text-xs font-semibold text-emerald-700">
            Request received
          </p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-ink">
            Ticket <span className="font-mono tabular-nums">{createdTicket.id}</span> created
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-secondary">
            Your ticket is saved under{" "}
            <span className="font-medium text-ink">{createdTicket.customerEmail}</span>. You can track replies from any device under My tickets.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3 p-4 rounded-lg bg-subtle border border-line">
            <span className="font-mono text-lg font-semibold text-ink tabular-nums tracking-wide flex-1 min-w-[140px]">
              {createdTicket.id}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyId(createdTicket.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink bg-surface border border-line-strong rounded-lg hover:bg-canvas transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy ID
                </>
              )}
            </button>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/tickets/${createdTicket.id}`)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View ticket
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatedTicket(null);
                setCopied(false);
              }}
              className="px-4 py-2.5 text-sm font-medium text-ink-secondary bg-surface border border-line rounded-lg hover:bg-subtle hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Submit another
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
      <aside className="lg:col-span-5 lg:pt-2 space-y-6">
        <div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-ink leading-[1.12]">
            Submit a support ticket
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-secondary max-w-[46ch]">
            Tell us what went wrong with your Orbit Retail order, delivery, or payment. Only you and our support team can see your tickets.
          </p>
        </div>

        <div className="pt-5 border-t border-line space-y-3 text-sm text-ink-secondary">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-ink font-medium">Check existing requests</span>
            <button
              type="button"
              onClick={() => navigate("/tickets")}
              className="text-accent font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View my tickets
            </button>
          </div>
          {isAdmin && (
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-ink font-medium">Support operations</span>
              <button
                type="button"
                onClick={() => navigate("/admin")}
                className="text-accent font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open admin queue
              </button>
            </div>
          )}
        </div>
      </aside>

      <section className="lg:col-span-7">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-5"
        >
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-700"
                aria-hidden="true"
              />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="customer-name"
                className="block text-sm font-medium text-ink"
              >
                Full name <span className="text-red-700">*</span>
              </label>
              <input
                id="customer-name"
                type="text"
                autoComplete="name"
                value={values.customerName}
                onChange={(e) => updateField("customerName", e.target.value)}
                placeholder="Priya Shah"
                aria-invalid={Boolean(errors.customerName)}
                aria-describedby={
                  errors.customerName ? "customer-name-error" : undefined
                }
                className={`mt-1.5 w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent ${
                  errors.customerName ? "border-red-400" : "border-line-strong"
                }`}
              />
              {errors.customerName && (
                <p
                  id="customer-name-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.customerName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="customer-email"
                className="block text-sm font-medium text-ink"
              >
                Account email
              </label>
              <input
                id="customer-email"
                type="email"
                value={profile?.email ?? values.customerEmail}
                readOnly
                disabled
                className="mt-1.5 w-full rounded-lg border border-line bg-subtle px-3.5 py-2.5 text-sm text-ink-secondary cursor-not-allowed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label
                htmlFor="ticket-category"
                className="block text-sm font-medium text-ink"
              >
                Category <span className="text-red-700">*</span>
              </label>
              <select
                id="ticket-category"
                value={values.category}
                onChange={(e) =>
                  updateField("category", e.target.value as Category)
                }
                aria-invalid={Boolean(errors.category)}
                className="mt-1.5 w-full rounded-lg border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="mt-1.5 text-xs text-red-700">{errors.category}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="order-id"
                className="block text-sm font-medium text-ink"
              >
                Order ID{" "}
                <span className="text-xs font-normal text-ink-muted">
                  (optional)
                </span>
              </label>
              <input
                id="order-id"
                type="text"
                value={values.orderId}
                onChange={(e) => updateField("orderId", e.target.value)}
                placeholder="OR-100245"
                maxLength={LIMITS.ORDER_ID_MAX}
                aria-describedby={orderIdWarning ? "order-id-warning" : undefined}
                className={`mt-1.5 w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm font-mono text-ink placeholder:font-sans placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent ${
                  orderIdWarning ? "border-amber-400" : "border-line-strong"
                }`}
              />
              {orderIdWarning && (
                <p
                  id="order-id-warning"
                  className="mt-1.5 text-xs text-amber-800"
                >
                  {orderIdWarning}
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="ticket-subject"
                className="block text-sm font-medium text-ink"
              >
                Subject <span className="text-red-700">*</span>
              </label>
              <span
                className={`text-xs font-mono tabular-nums ${
                  subjectLen > LIMITS.SUBJECT_MAX
                    ? "text-red-700"
                    : "text-ink-muted"
                }`}
              >
                {subjectLen}/{LIMITS.SUBJECT_MAX}
              </span>
            </div>
            <input
              id="ticket-subject"
              type="text"
              value={values.subject}
              onChange={(e) => updateField("subject", e.target.value)}
              placeholder="Order not delivered yet"
              aria-invalid={Boolean(errors.subject)}
              aria-describedby={
                errors.subject ? "ticket-subject-error" : undefined
              }
              className={`mt-1.5 w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent ${
                errors.subject ? "border-red-400" : "border-line-strong"
              }`}
            />
            {errors.subject && (
              <p
                id="ticket-subject-error"
                className="mt-1.5 text-xs text-red-700"
              >
                {errors.subject}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="ticket-description"
                className="block text-sm font-medium text-ink"
              >
                Description <span className="text-red-700">*</span>
              </label>
              <span
                className={`text-xs font-mono tabular-nums ${
                  descriptionLen > LIMITS.MESSAGE_MAX
                    ? "text-red-700"
                    : "text-ink-muted"
                }`}
              >
                {descriptionLen.toLocaleString()}/
                {LIMITS.MESSAGE_MAX.toLocaleString()}
              </span>
            </div>
            <textarea
              id="ticket-description"
              rows={5}
              value={values.description}
              onChange={(e) => updateField("description", e.target.value)}
              placeholder="Share what happened, expected delivery dates, or any relevant details."
              aria-invalid={Boolean(errors.description)}
              aria-describedby={
                errors.description ? "ticket-description-error" : undefined
              }
              className={`mt-1.5 w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent resize-y ${
                errors.description ? "border-red-400" : "border-line-strong"
              }`}
            />
            {errors.description && (
              <p
                id="ticket-description-error"
                className="mt-1.5 text-xs text-red-700"
              >
                {errors.description}
              </p>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-ink-muted">
              Fields marked <span className="text-red-700">*</span> are required.
            </p>
            <button
              type="submit"
              disabled={isSaving}
              className="px-6 py-2.5 text-sm font-medium text-white bg-accent rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSaving ? "Submitting..." : "Submit ticket"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
