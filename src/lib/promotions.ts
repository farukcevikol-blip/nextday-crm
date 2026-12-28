import { isGoogleRelay } from "./googleRequest";
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { frequencyWeeks } from "@/lib/recurring";
import { APP_URL, COMPANY } from "@/lib/quoteTemplates";

type B = { status: string; frequency: string | null; serviceDate: Date | null; createdAt: Date };

/**
 * A lead is a recurring customer when it is marked Recurring, or when its latest booking
 * (not cancelled) repeats (weekly, biweekly, monthly…). Recurring customers get no promotions.
 */
export function isRecurringCustomer(status: string, bookings: B[]): boolean {
  if (status === "RECURRING") return true;
  const when = (b: B) => (b.serviceDate ?? b.createdAt).getTime();
  const latest = [...bookings].sort((a, b) => when(b) - when(a))[0];
  return !!latest && latest.status !== "CANCELLED" && frequencyWeeks(latest.frequency) !== null;
}

export type AudienceLead = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  canEmail: boolean;
  canSms: boolean;
  createdAt: Date;
};

/** Every lead that is not a recurring customer, with whether each channel may be used. */
export async function promotionAudience(): Promise<AudienceLead[]> {
  const sel = { status: true, frequency: true, serviceDate: true, createdAt: true } as const;
  const leads = await prisma.lead.findMany({
    where: { status: { not: "SPAM" } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, name: true, phone: true, email: true, status: true, createdAt: true,
      smsConsent: true, smsOptOut: true, promoOptOut: true,
      bookings: { select: sel },
    },
  });
  // Bookings made on the customer record (not tied to the lead) count too.
  const customers = await prisma.customer.findMany({
    where: { leadId: { in: leads.map((l) => l.id) } },
    select: { leadId: true, bookings: { select: sel } },
  });
  const extra = new Map<string, B[]>();
  for (const c of customers) if (c.leadId) extra.set(c.leadId, [...(extra.get(c.leadId) ?? []), ...c.bookings]);
  return leads
    .filter((l) => !isRecurringCustomer(l.status, [...l.bookings, ...(extra.get(l.id) ?? [])]))
    .map((l) => ({
      id: l.id, name: l.name, phone: l.phone, email: l.email, status: l.status, createdAt: l.createdAt,
      canEmail: !!l.email && !isGoogleRelay(l.email) && !l.promoOptOut,
      canSms: !!l.phone && l.smsConsent && !l.smsOptOut,
    }));
}

const secret = () => process.env.PROMO_SECRET || process.env.ADMIN_PASSWORD || "nextday-promo";
const sign = (leadId: string) => createHmac("sha256", secret()).update(`unsub:${leadId}`).digest("hex").slice(0, 24);

/** Public unsubscribe link token: <leadId>.<signature>. */
export const unsubToken = (leadId: string) => `${leadId}.${sign(leadId)}`;
export const unsubLink = (leadId: string) => `${APP_URL}/u/${unsubToken(leadId)}`;

export function leadFromUnsubToken(token: string): string | null {
  const [id, sig] = token.split(".");
  if (!id || !sig) return null;
  const want = Buffer.from(sign(id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

const firstName = (n: string | null) => n?.trim().split(/\s+/)[0] || "there";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** {name} in a message becomes the customer's first name. */
export const personalize = (text: string, name: string | null) => text.replace(/\{name\}/gi, firstName(name));

export function promoSms(body: string, name: string | null): string {
  const t = personalize(body, name).trim();
  return /reply stop/i.test(t) ? t : `${t}\nReply STOP to opt out.`;
}

export function promoEmail(subject: string, body: string, lead: { id: string; name: string | null }) {
  const text = personalize(body, lead.name).trim();
  const link = unsubLink(lead.id);
  const address = process.env.COMPANY_ADDRESS ?? "";
  const footerText = `\n\n--\n${COMPANY.name}${address ? `, ${address}` : ""} · ${COMPANY.phone}\nUnsubscribe from deals: ${link}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">
<div style="white-space:pre-wrap">${esc(text)}</div>
<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px">
<p style="font-size:12px;color:#777">${esc(COMPANY.name)}${address ? `, ${esc(address)}` : ""} · ${esc(COMPANY.phone)}<br>
You get these deals because you asked us for a cleaning quote. <a href="${link}" style="color:#777">Unsubscribe</a></p></div>`;
  return {
    subject: personalize(subject, lead.name),
    html,
    text: text + footerText,
    headers: { "List-Unsubscribe": `<${link}>` },
  };
}
