import type { LeadSource } from "@prisma/client";
import { normalizeEmail, normalizePhone } from "./phone";
import { mapSource } from "./launch27";
import { isGoogleRelay, parseGoogleRequest } from "./googleRequest";

/**
 * Lead emails that arrive at info@nextdaycleaning.com (website form, Yelp, Angi, Thumbtack...)
 * reach the CRM through a forwarding rule + Zapier ("Email by Zapier" → webhook). Zapier's field
 * names vary, so the incoming body is first normalized, then the text is read for the customer's
 * name / phone / email / address with simple "Label: value" rules.
 */
export type InboundEmail = {
  from: string | null; // sender address
  fromName: string | null;
  replyTo: string | null;
  to?: string | null; // first recipient (our replies: the customer)
  subject: string;
  text: string;
  messageId: string | null;
  receivedAt?: Date | null; // when the email arrived (only if sane: last 60 days, not in the future)
};

export type ParsedLead = {
  name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  service: string | null;
  source: LeadSource;
  sourceLabel: string; // e.g. "Yelp", "Website form"
  notNew?: boolean; // a later message of a conversation: belongs to an existing lead, never opens one
};

const str = (v: unknown): string | null => {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  return null;
};

/** Value at a key or a dotted path ("from.email"): Zapier "unflattens" from__email into { from: { email } }. */
function at(body: Record<string, unknown>, key: string): unknown {
  if (key in body) return body[key];
  let cur: unknown = body;
  for (const part of key.split(".")) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function pick(body: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = str(at(body, k));
    if (v) return v;
  }
  return null;
}

/** "Jane Doe <jane@x.com>" → { name, email } */
export function splitAddress(v: string | null): { name: string | null; email: string | null } {
  if (!v) return { name: null, email: null };
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || null, email: normalizeEmail(m[2]) };
  const e = v.match(/[\w.+'=-]+@[\w-]+(?:\.[\w-]+)+/);
  return { name: null, email: normalizeEmail(e?.[0]) };
}

function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

/** Arrival time of the email; anything odd (unparseable, future, older than 60 days) is ignored. */
export function emailDate(v: string | null, now = Date.now()): Date | null {
  if (!v) return null;
  const d = /^\d{12,13}$/.test(v) ? new Date(Number(v)) : new Date(v);
  const t = d.getTime();
  if (Number.isNaN(t) || t > now + 5 * 60e3 || t < now - 60 * 864e5) return null;
  return d;
}

/** Accepts Zapier "Email by Zapier", Mailgun/Postmark-style or our own field names. */
export function normalizeInboundEmail(body: Record<string, unknown>): InboundEmail {
  const fromRaw = pick(body, ["from.email", "from", "from__email", "from_email", "sender", "From", "raw.payload.headers.From"]);
  const fromSplit = splitAddress(fromRaw);
  const html = pick(body, ["body_html", "body.html", "html", "HtmlBody", "body-html"]);
  const plain = pick(body, ["body_plain", "body.plain", "text", "plain", "TextBody", "body-plain", "body", "stripped-text"]) ?? (html ? htmlToText(html) : "");
  // Google's plain copy varies; its HTML has the labels in a fixed order.
  const text = html && isGoogleRelay(fromSplit.email) ? htmlToText(html) : plain;
  return {
    from: fromSplit.email,
    fromName: pick(body, ["from.name", "from__name", "from_name", "FromName"]) ?? fromSplit.name,
    replyTo: splitAddress(pick(body, ["reply_to.email", "reply_to", "reply_to__email", "replyTo", "ReplyTo", "Reply-To"])).email,
    to: splitAddress(pick(body, ["to.email", "to", "To"])?.split(/,(?![^"]*"[^"]*$)/)[0] ?? null).email,
    subject: pick(body, ["subject", "Subject"]) ?? "",
    text: text.replace(/\r\n?/g, "\n").slice(0, 20000),
    // Gmail's own message id first: stable for the same email, so a re-sent email is not added twice.
    messageId: pick(body, ["id", "raw.id", "message_id", "messageId", "MessageID", "Message-Id"]),
    receivedAt: emailDate(pick(body, ["date", "Date", "received_at", "internal_date"])),
  };
}

const OUR_DOMAIN = "nextdaycleaning.com";
// Addresses that send on behalf of a customer; never the customer's own email.
const SYSTEM_SENDER = /(no-?reply|do-?not-?reply|notification|mailer|bounce|wordpress|zapier|forms?@|support@|leads?@)/i;
const PLATFORM_DOMAINS = /(yelp\.com|angi\.com|angieslist\.com|homeadvisor\.com|thumbtack\.com|google\.com|monarcsoft\.com|launch27\.com|bark\.com|nextdoor\.com)$/i;

function isCustomerEmail(e: string | null): e is string {
  if (!e) return false;
  const domain = e.split("@")[1] ?? "";
  return !domain.endsWith(OUR_DOMAIN) && !PLATFORM_DOMAINS.test(domain) && !SYSTEM_SENDER.test(e);
}

/**
 * Plain-text copies of a form email (quoted replies, forwards) lose line breaks:
 * "Email: jane@x.comPhone: 7035550100Best Regards". Put each known label back on its own line.
 */
export function splitGluedLabels(text: string): string {
  return text
    .replace(/(?<=\S)Square\s+Footage:/g, "\nSquare Footage:")
    .replace(/(?<=\S)(?<!First|Last|Full|Middle|Company|Business|User|Street|Service|Home)(Lead Info:|Service Type:|Name:|Email:|Phone:|Address:|Message:|Best Regards)/g, "\n$1");
}

/**
 * A reply an agent sent from info@ to a lead (Gmail finds it with the same search as the lead email).
 * Some mail programs leave the sender empty on sent mail. Never a new lead.
 */
export function isOurReply(email: InboundEmail): boolean {
  if (!/^\s*(re|fwd?)\s*:/i.test(email.subject)) return false;
  return !email.from || email.from.endsWith(`@${OUR_DOMAIN}`);
}

/** Values written as "Label: value" (or label on one line, value on the next). */
function labeled(text: string, labels: RegExp): string | null {
  const lines = text.split("\n").map((l) => l.replace(/^[\s*>•-]+/, "").trim());
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z][A-Za-z '’()/#-]{0,40}?)\s*[:：]\s*(.*)$/);
    if (m && labels.test(m[1].trim())) {
      const v = m[2].trim() || (lines[i + 1] && !/[:：]/.test(lines[i + 1]) ? lines[i + 1] : "");
      if (v) return v;
    }
    // Label alone on its line (e.g. an HTML table cell), value on the next line.
    if (labels.test(lines[i]) && lines[i + 1] && !/[:：]/.test(lines[i + 1])) return lines[i + 1];
  }
  return null;
}

const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const OUR_PHONES = new Set<string>(); // add company numbers here if forms echo them

export function detectSource(email: InboundEmail, text: string): { source: LeadSource; label: string } {
  const hay = `${email.from ?? ""} ${email.subject}`.toLowerCase();
  if (hay.includes("yelp")) return { source: "YELP", label: "Yelp" };
  if (hay.includes("angi") || hay.includes("homeadvisor")) return { source: "ANGI", label: "Angi" };
  if (hay.includes("thumbtack")) return { source: "OTHER", label: "Thumbtack" };
  if (hay.includes("google")) return { source: "GOOGLE", label: "Google" };
  if (hay.includes("monarcsoft") || /monarcsoft/i.test(text)) return { source: "OTHER", label: "Monarcsoft" };
  const heard = labeled(text, /^(how did you (hear|find)( about us)?|referral source|lead source|source)$/i);
  if (heard) {
    const s = mapSource(heard);
    if (s !== "OTHER") return { source: s, label: heard.slice(0, 40) };
  }
  return { source: "OTHER", label: "Website form" };
}

const PHONE_LABEL = /^(phone|phone number|your phone|mobile|cell|cell phone|telephone|tel|contact number|customer phone)$/i;

/** What the customer typed as phone when it is not a real number (e.g. a digit too many), else null. */
export function badPhone(text: string): string | null {
  const v = labeled(splitGluedLabels(text), PHONE_LABEL)?.trim();
  return v && /\d{3}/.test(v) && !normalizePhone(v) ? v.slice(0, 30) : null;
}

function parseGoogleLead(email: InboundEmail): ParsedLead {
  const g = parseGoogleRequest(email.subject, email.text);
  // Customers often write their number in a message: then calls and Launch27 can be matched.
  const phone = [...(g?.message ?? "").matchAll(PHONE_RE)].map((m) => normalizePhone(m[0])).find(Boolean) ?? null;
  return { name: g?.name ?? null, phone, email: email.from, address: g?.location ?? null, service: g?.service ?? null, source: "GOOGLE", sourceLabel: "Google message", notNew: !g?.isNew };
}

export function parseLeadEmail(email: InboundEmail): ParsedLead {
  if (isGoogleRelay(email.from)) return parseGoogleLead(email);
  const text = splitGluedLabels(email.text);
  const first = labeled(text, /^(first name|first)$/i);
  const last = labeled(text, /^(last name|last|surname)$/i);
  let name =
    labeled(text, /^(name|full name|your name|customer name|customer|contact name|client name)$/i) ??
    ([first, last].filter(Boolean).join(" ") || null);

  const phoneLabel = labeled(text, PHONE_LABEL);
  let phone = normalizePhone(phoneLabel);
  if (!phone) {
    for (const m of text.matchAll(PHONE_RE)) {
      const p = normalizePhone(m[0]);
      if (p && !OUR_PHONES.has(p)) { phone = p; break; }
    }
  }

  const emailLabel = splitAddress(labeled(text, /^(email|e-mail|email address|your email|customer email)$/i)).email;
  let customerEmail = isCustomerEmail(emailLabel) ? emailLabel : null;
  if (!customerEmail && isCustomerEmail(email.replyTo)) customerEmail = email.replyTo;
  if (!customerEmail && isCustomerEmail(email.from)) customerEmail = email.from;
  if (!customerEmail) {
    const found = text.match(/[\w.+'-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
    customerEmail = found.map((e) => normalizeEmail(e)).find(isCustomerEmail) ?? null;
  }

  // A person writing directly (not via a form) — use their display name.
  if (!name && customerEmail && customerEmail === email.from && email.fromName) name = email.fromName;

  const address =
    labeled(text, /^(address|street address|service address|home address|location)$/i) ??
    labeled(text, /^(zip|zip code|zipcode|postal code)$/i);
  const service = labeled(text, /^(service|service type|type of service|type of cleaning|cleaning type|frequency|job type|project)$/i);
  const src = detectSource(email, text);

  if (name) {
    name = name.replace(/\s+/g, " ").trim().slice(0, 80);
    // Forms often keep what the customer typed: "jane doe" → "Jane Doe".
    if (name === name.toLowerCase()) name = name.replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  }
  return {
    name: name || null,
    phone,
    email: customerEmail,
    address: address?.slice(0, 200) ?? null,
    service: service?.slice(0, 80) ?? null,
    source: src.source,
    sourceLabel: src.label,
  };
}
