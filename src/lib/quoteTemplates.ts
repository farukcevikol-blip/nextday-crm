/** Customer-facing quote texts (English). Pure functions so they can be unit-tested. */

export type QuoteView = {
  customerName: string | null;
  service: string;
  frequency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  serviceDate: Date | null;
  price: number;
  notes: string | null;
  agentName: string | null;
  /** Customer link to view and accept the quote. */
  link?: string | null;
  /** Files/pictures attached to the quote (public links). */
  attachments?: { name: string; url: string }[];
};

export const APP_URL = (process.env.APP_URL ?? "https://nextday-crm.vercel.app").replace(/\/$/, "");
export const quoteLink = (token: string) => `${APP_URL}/q/${token}`;

export const COMPANY = {
  name: "Next Day Cleaning",
  phone: process.env.COMPANY_PHONE ?? "(202) 615-7744",
  bookingUrl: process.env.BOOKING_URL || null,
};

const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
const firstName = (n: string | null) => n?.trim().split(/\s+/)[0] || "there";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function formatDate(d: Date | null): string | null {
  return d
    ? d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
    : null;
}

function homeLine(q: QuoteView): string | null {
  const parts = [
    q.bedrooms != null ? `${q.bedrooms} bed` : null,
    q.bathrooms != null ? `${q.bathrooms} bath` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" / ") : null;
}

export function quoteSms(q: QuoteView): string {
  const date = formatDate(q.serviceDate);
  const lines = [
    `Hi ${firstName(q.customerName)}, this is ${q.agentName ? `${firstName(q.agentName)} from ` : ""}${COMPANY.name}.`,
    `Your quote: ${q.service} (${q.frequency})${homeLine(q) ? `, ${homeLine(q)}` : ""}${date ? ` on ${date}` : ""}: ${money(q.price)}.`,
    q.link
      ? `View & approve: ${q.link}`
      : COMPANY.bookingUrl
        ? `Book here: ${COMPANY.bookingUrl} or call ${COMPANY.phone}.`
        : `Reply to this text or call ${COMPANY.phone} to book.`,
    "Reply STOP to opt out.",
  ];
  return lines.join(" ");
}

export function quoteEmail(q: QuoteView): { subject: string; html: string; text: string } {
  const date = formatDate(q.serviceDate);
  const rows: [string, string][] = [
    ["Service", q.service],
    ["Frequency", q.frequency],
    ...(homeLine(q) ? [["Home", homeLine(q)!] as [string, string]] : []),
    ...(date ? [["Date", date] as [string, string]] : []),
    ["Price", money(q.price)],
  ];
  const subject = `Your ${COMPANY.name} quote: ${money(q.price)}`;
  const ctaUrl = q.link ?? COMPANY.bookingUrl;
  const ctaLabel = q.link ? "View &amp; approve quote" : "Book now";
  const cta = ctaUrl
    ? `<p><a href="${esc(ctaUrl)}" style="background:#00a758;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">${ctaLabel}</a></p>`
    : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:560px">
<p>Hi ${esc(firstName(q.customerName))},</p>
<p>Thank you for contacting ${COMPANY.name}! Here is your cleaning quote:</p>
<table style="border-collapse:collapse;margin:12px 0">${rows
    .map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#666">${k}</td><td style="padding:6px 0"><strong>${esc(v)}</strong></td></tr>`)
    .join("")}</table>
${q.notes ? `<p>${esc(q.notes).replace(/\n/g, "<br>")}</p>` : ""}
${q.attachments?.length ? `<p><strong>Attachments:</strong><br>${q.attachments.map((a) => `<a href="${esc(a.url)}">${esc(a.name)}</a>`).join("<br>")}</p>` : ""}
${cta}
<p>To book or ask a question, just reply to this email or call us at ${esc(COMPANY.phone)}.</p>
<p>${q.agentName ? `${esc(q.agentName)}<br>` : ""}${COMPANY.name}</p>
</div>`;
  const text = [
    `Hi ${firstName(q.customerName)},`,
    "",
    `Thank you for contacting ${COMPANY.name}! Here is your cleaning quote:`,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(q.notes ? ["", q.notes] : []),
    ...(q.attachments?.length ? ["", "Attachments:", ...q.attachments.map((a) => `${a.name}: ${a.url}`)] : []),
    "",
    ctaUrl ? `${q.link ? "View & approve your quote" : "Book now"}: ${ctaUrl}` : null,
    `To book or ask a question, reply to this email or call ${COMPANY.phone}.`,
    "",
    q.agentName ?? "",
    COMPANY.name,
  ].filter((l) => l !== null).join("\n");
  return { subject, html, text };
}

/** SMS quiet hours: only 8:00–19:59 Eastern (Maryland rule, strictest in the DMV). */
export function smsAllowedNow(now = new Date()): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/New_York" }).format(now),
  );
  return hour >= 8 && hour < 20;
}
