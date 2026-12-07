/**
 * Fleet lead-capture input contract v1 — the client half.
 *
 * David's fleet constant (2026-12-07): every piece of software that captures a lead enforces the
 * same five standard fields, the same accept/refuse rules and the SAME SENTENCES. The contract
 * text lives at /opt/swift/docs/lead-capture-contract.md; the reference implementation is
 * IncentiveSwift's quiz gate. A phone that cannot receive a letter and an email that cannot be
 * half-typed should be caught here, before a rep's capture is sent or held on the phone.
 *
 * WHY THIS IS ONLY A HINT: the doc's section 3 is explicit — the browser/phone side is a
 * convenience, the SERVER is the actual rule. So every check here is deliberately no stricter
 * than the contract: it refuses the clearly-wrong value and normalises the acceptable one, and
 * anything ambiguous still travels to the server, which is authoritative. A client validator
 * that is stricter than the server is how a rep ends up unable to save a real customer.
 *
 * Normalisation before a value is stored or queued, in the doc's order:
 *   trim -> collapse repeated whitespace -> strip control characters;
 *   email is lower-cased; phone keeps a leading `+` and the digits (formatting characters drop).
 * A valid stored value is never overwritten by an empty one — callers only write what is present.
 */

/** The contract's sentences, verbatim. Do not paraphrase them: other apps show the same words. */
export const SENTENCES = {
  email: 'Please enter an email address like name@example.com.',
  phone: 'Please enter a phone number — a phone number can only contain digits.',
  name: 'Please enter your name.',
  business: 'Please shorten the business name.',
} as const;

/** Trim, collapse repeated whitespace and strip control characters (the doc's normalisation). */
export function normaliseText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The accepted email shape: one `@`, a non-empty local part, a domain with a dot whose last
 * label is at least two characters, no spaces, at most 254 characters. Deliberately not RFC 5322.
 */
export function isValidEmail(value: string | null | undefined): boolean {
  const v = normaliseText(value);
  if (!v || v.length > 254 || /\s/.test(v)) return false;
  const parts = v.split('@');
  if (parts.length !== 2 || parts[0].length === 0) return false;
  const domain = parts[1];
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.')) return false;
  const labels = domain.split('.');
  if (labels.some(l => l.length === 0)) return false;
  return labels[labels.length - 1].length >= 2;
}

/** Email is stored lower-cased for comparison, per the contract. */
export function normaliseEmail(value: string | null | undefined): string {
  return normaliseText(value).toLowerCase();
}

/**
 * A phone number is digits, an optional leading `+`, and the formatting characters people
 * actually type (spaces, dashes, dots, brackets). Letters and any other symbol are refused;
 * at least 7 digits must be present. Returns the cleaned `+digits` value.
 */
export function normalisePhone(value: string | null | undefined): string {
  const raw = normaliseText(value);
  if (!raw) return '';
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/[^0-9]/g, '');
  return (hasPlus ? '+' : '') + digits;
}

export function isValidPhone(value: string | null | undefined): boolean {
  const raw = normaliseText(value);
  if (!raw) return false;
  const allowed = /^[0-9+\-(). ]+$/;
  if (!allowed.test(raw)) return false;
  // A `+` is only meaningful as the very first character.
  if (raw.indexOf('+') > 0 || raw.split('+').length > 2) return false;
  const digits = raw.replace(/[^0-9]/g, '').length;
  return digits >= 7;
}

export function isValidPersonName(value: string | null | undefined): boolean {
  const v = normaliseText(value);
  if (!v) return false;
  return v.length <= 100;
}

export function isValidBusinessName(value: string | null | undefined): boolean {
  const v = normaliseText(value);
  return v.length <= 200;
}

export type LeadContactFields = {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  business_name?: string;
};

export type ContractResult =
  | { ok: true; fields: LeadContactFields }
  | { ok: false; field: keyof LeadContactFields; sentence: string };

/**
 * Validate and normalise the standard fields of one capture.
 *
 * Empty values are allowed here: whether a lead needs a name and one way to reach the person is
 * the screen's own rule, which it already states before calling this. This function answers only
 * "is what was typed a shape the contract accepts?".
 */
export function validateLeadContact(input: LeadContactFields): ContractResult {
  const first = normaliseText(input.first_name);
  const last = normaliseText(input.last_name);
  const email = normaliseEmail(input.email);
  const phone = normalisePhone(input.phone);
  const business = normaliseText(input.business_name);

  if (first && !isValidPersonName(first)) {
    return { ok: false, field: 'first_name', sentence: SENTENCES.name };
  }
  if (last && !isValidPersonName(last)) {
    return { ok: false, field: 'last_name', sentence: SENTENCES.name };
  }
  if (email && !isValidEmail(email)) {
    return { ok: false, field: 'email', sentence: SENTENCES.email };
  }
  if (phone && !isValidPhone(input.phone)) {
    return { ok: false, field: 'phone', sentence: SENTENCES.phone };
  }
  if (business && !isValidBusinessName(business)) {
    return { ok: false, field: 'business_name', sentence: SENTENCES.business };
  }

  return {
    ok: true,
    fields: {
      first_name: first,
      last_name: last,
      email,
      phone,
      business_name: business,
    },
  };
}

/**
 * For a capture that did not come from a typing surface (an NFC badge, a scanned card, a QR
 * code): keep every value the contract accepts, drop the ones it does not. Dropping a single bad
 * field is the honest choice there — the badge still becomes a lead with the details it did carry,
 * and nothing invents or silently rewrites a contact detail.
 */
export function sanitiseCapturedContact(input: LeadContactFields): LeadContactFields {
  const first = normaliseText(input.first_name);
  const last = normaliseText(input.last_name);
  const business = normaliseText(input.business_name);
  const email = isValidEmail(input.email) ? normaliseEmail(input.email) : '';
  const phone = isValidPhone(input.phone) ? normalisePhone(input.phone) : '';
  return {
    first_name: first && isValidPersonName(first) ? first : '',
    last_name: last && isValidPersonName(last) ? last : '',
    email,
    phone,
    business_name: business && isValidBusinessName(business) ? business : '',
  };
}
