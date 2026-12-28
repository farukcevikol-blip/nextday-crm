/**
 * Google Local Services message leads ("Jane's new request"). Google hides the customer's phone and
 * email: each conversation has its own relay address (customer-request-123@awexpress.google.com),
 * which is kept as the lead's email, so later messages find the same lead and a reply reaches them.
 */
const RELAY = /^customer-request-\d+@awexpress\.google\.com$/i;
export const isGoogleRelay = (email: string | null | undefined): boolean => !!email && RELAY.test(email.trim());

export type GoogleRequest = {
  isNew: boolean; // "sent you a new request" (false = another message in the conversation)
  name: string | null;
  location: string | null;
  service: string | null;
  message: string; // only what the customer wrote
};

/** Reads the email's text (the design is sent twice, for computer and phone: the first copy is used). Null = not readable. */
export function parseGoogleRequest(subject: string, text: string): GoogleRequest | null {
  const flat = text.replace(/\s+/g, " ");
  const isNew = /sent you a new request/i.test(flat);
  const m = isNew
    ? flat.match(/\bService type\b.*?\bMessage\b:? (.*?) ?To connect with this customer/i)
    : flat.match(/sent you a message (.*?) ?To connect with this customer/i);
  if (!m) return null;
  const who = subject.match(/^\s*(.+?)['’]s new request\s*$/i)?.[1].trim() ?? "";
  return {
    isNew,
    name: who && !/^(re:|fwd?:)|^potential customer$/i.test(who) ? who.slice(0, 80) : null,
    location: isNew ? (flat.match(/\bLocation\b:? (.+?) Service type\b/i)?.[1].slice(0, 100) ?? null) : null,
    service: isNew ? (flat.match(/\bService type\b:? (.+?) Message\b/i)?.[1].slice(0, 80) ?? null) : null,
    message: m[1].trim(),
  };
}
