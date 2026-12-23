import type { Category } from "../storage/types";

export const LIMITS = {
  NAME_MAX: 80,
  SUBJECT_MAX: 120,
  MESSAGE_MAX: 5000,
  ORDER_ID_MAX: 40,
  AGENT_NAME_MAX: 40,
} as const;

export const CATEGORIES: { value: Category; label: string }[] = [
  { value: "ORDER", label: "Order" },
  { value: "DELIVERY", label: "Delivery" },
  { value: "PAYMENT", label: "Payment" },
  { value: "RETURN_REFUND", label: "Return & refund" },
  { value: "PRODUCT", label: "Product" },
  { value: "OTHER", label: "Other" },
];

/**
 * Counts Unicode code points (handles emoji & Hindi/Devanagari accurately, V5).
 */
export function charLength(value: string): number {
  return Array.from(value).length;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_ID_PATTERN = /^[A-Za-z0-9-]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

export function getOrderIdWarning(orderId: string): string | null {
  const trimmed = orderId.trim();
  if (!trimmed) return null;
  if (!ORDER_ID_PATTERN.test(trimmed)) {
    return "Order IDs typically contain only letters, numbers, and hyphens (-). You can still submit this.";
  }
  return null;
}

export interface SubmitFormValues {
  customerName: string;
  customerEmail: string;
  orderId: string;
  category: Category;
  subject: string;
  description: string;
}

export interface SubmitFormErrors {
  customerName?: string;
  customerEmail?: string;
  category?: string;
  subject?: string;
  description?: string;
}

export function validateSubmitForm(values: SubmitFormValues): SubmitFormErrors {
  const errors: SubmitFormErrors = {};

  const name = values.customerName.trim();
  if (!name) {
    errors.customerName = "Enter your name.";
  } else if (charLength(name) > LIMITS.NAME_MAX) {
    errors.customerName = `Name must be ${LIMITS.NAME_MAX} characters or fewer.`;
  }

  const email = values.customerEmail.trim();
  if (!email) {
    errors.customerEmail = "Enter your email address.";
  } else if (!isValidEmail(email)) {
    errors.customerEmail = "Enter a valid email address (for example, name@example.com).";
  }

  if (!CATEGORIES.some((c) => c.value === values.category)) {
    errors.category = "Select a category.";
  }

  const subject = values.subject.trim();
  if (!subject) {
    errors.subject = "Enter a short subject line.";
  } else if (charLength(subject) > LIMITS.SUBJECT_MAX) {
    errors.subject = `Subject must be ${LIMITS.SUBJECT_MAX} characters or fewer.`;
  }

  const description = values.description.trim();
  if (!description) {
    errors.description = "Describe the issue so an agent can help.";
  } else if (charLength(description) > LIMITS.MESSAGE_MAX) {
    errors.description = `Description must be ${LIMITS.MESSAGE_MAX.toLocaleString()} characters or fewer.`;
  }

  return errors;
}

export function validateMessageBody(body: string): string | null {
  const trimmed = body.trim();
  if (!trimmed) return "Enter a message before sending.";
  if (charLength(trimmed) > LIMITS.MESSAGE_MAX) {
    return `Message must be ${LIMITS.MESSAGE_MAX.toLocaleString()} characters or fewer.`;
  }
  return null;
}
