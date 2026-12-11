/**
 * Email (Resend) and SMS (Twilio) senders. Without provider env vars they run in
 * "test" mode: nothing leaves the CRM, the message is only logged.
 */
import { prisma } from "@/lib/db";
import { smsAllowedNow } from "@/lib/quoteTemplates";

type Result = { status: "sent" | "failed" | "test" | "blocked"; providerId?: string; error?: string; optedOut?: boolean };

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}
export function smsConfigured() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM),
  );
}

async function resendEmail(to: string, subject: string, html: string, text: string): Promise<Result> {
  if (!emailConfigured()) return { status: "test" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "Next Day Cleaning <info@nextdaycleaning.com>",
      reply_to: process.env.EMAIL_REPLY_TO ?? "info@nextdaycleaning.com",
      to: [to],
      subject,
      html,
      text,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  return res.ok ? { status: "sent", providerId: data.id } : { status: "failed", error: data.message ?? `HTTP ${res.status}` };
}

async function twilioSms(to: string, body: string): Promise<Result> {
  if (!smsConfigured()) return { status: "test" };
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const form = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) form.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  else form.set("From", process.env.TWILIO_FROM!);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
  // 21610: the number replied STOP to us; Twilio blocks it, so remember it.
  if (data.code === 21610) return { status: "blocked", error: "Customer opted out (STOP)", optedOut: true };
  return res.ok ? { status: "sent", providerId: data.sid } : { status: "failed", error: data.message ?? `HTTP ${res.status}` };
}

export async function sendEmail(opts: { leadId?: string | null; customerId?: string | null; quoteId?: string; bookingId?: string; promotionId?: string; to: string; subject: string; html: string; text: string }) {
  let r: Result;
  try {
    r = await resendEmail(opts.to, opts.subject, opts.html, opts.text);
  } catch (e) {
    r = { status: "failed", error: String(e) };
  }
  return prisma.message.create({
    data: { leadId: opts.leadId ?? null, customerId: opts.leadId ? null : opts.customerId ?? null, quoteId: opts.quoteId, bookingId: opts.bookingId, promotionId: opts.promotionId, channel: "email", to: opts.to, subject: opts.subject, body: opts.text, status: r.status, providerId: r.providerId, error: r.error },
  });
}

export const SMS_MAX_PER_24H = 3;

/**
 * Checks opt-out, consent, quiet hours and the 3-per-24h limit before sending.
 * Goes to a lead (new customer) or, for existing customers who are not leads, to a customer.
 */
export async function sendSms(opts: { leadId?: string | null; customerId?: string | null; quoteId?: string; promotionId?: string; to: string; body: string; now?: Date; manual?: boolean }) {
  const now = opts.now ?? new Date();
  const leadId = opts.leadId ?? null;
  const customerId = leadId ? null : opts.customerId ?? null;
  const who = leadId
    ? await prisma.lead.findUnique({ where: { id: leadId }, select: { smsOptOut: true, smsConsent: true } })
    : customerId
      ? await prisma.customer.findUnique({ where: { id: customerId }, select: { smsOptOut: true, smsConsent: true } })
      : null;
  const recent = await prisma.message.count({
    where: { ...(leadId ? { leadId } : { customerId }), channel: "sms", status: "sent", createdAt: { gte: new Date(now.getTime() - 864e5) } },
  });
  let r: Result;
  if (!who || who.smsOptOut) r = { status: "blocked", error: "Customer opted out (STOP)" };
  else if (!who.smsConsent) r = { status: "blocked", error: "No SMS consent" };
  else if (!smsAllowedNow(now)) r = { status: "blocked", error: "Quiet hours: texts only 8am–8pm Eastern" };
  // The 3-per-24h cap is for automatic texts; an agent replying in a conversation is not capped.
  else if (!opts.manual && recent >= SMS_MAX_PER_24H) r = { status: "blocked", error: `Limit: max ${SMS_MAX_PER_24H} texts per 24h` };
  else {
    try {
      r = await twilioSms(opts.to, opts.body);
    } catch (e) {
      r = { status: "failed", error: String(e) };
    }
  }
  const { optedOut, ...rest } = r;
  if (optedOut && leadId) await prisma.lead.update({ where: { id: leadId }, data: { smsOptOut: true } });
  if (optedOut && customerId) await prisma.customer.update({ where: { id: customerId }, data: { smsOptOut: true } });
  return prisma.message.create({
    data: { leadId, customerId, quoteId: opts.quoteId, promotionId: opts.promotionId, channel: "sms", to: opts.to, body: opts.body, ...rest },
  });
}

/**
 * Bulk email for promotions: Resend's batch endpoint takes up to 100 emails per request,
 * which keeps big sends under its rate limit. Each email is logged like sendEmail.
 */
export async function sendEmailBatch(items: { leadId: string; to: string; subject: string; html: string; text: string; headers?: Record<string, string> }[], promotionId: string) {
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100);
    let results: Result[];
    if (!emailConfigured()) results = chunk.map(() => ({ status: "test" as const }));
    else {
      try {
        const res = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify(
            chunk.map((m) => ({
              from: process.env.EMAIL_FROM ?? "Next Day Cleaning <info@nextdaycleaning.com>",
              reply_to: process.env.EMAIL_REPLY_TO ?? "info@nextdaycleaning.com",
              to: [m.to],
              subject: m.subject,
              html: m.html,
              text: m.text,
              headers: m.headers,
            })),
          ),
        });
        const data = (await res.json().catch(() => ({}))) as { data?: { id: string }[]; message?: string };
        results = res.ok
          ? chunk.map((_, j) => ({ status: "sent" as const, providerId: data.data?.[j]?.id }))
          : chunk.map(() => ({ status: "failed" as const, error: data.message ?? `HTTP ${res.status}` }));
      } catch (e) {
        results = chunk.map(() => ({ status: "failed" as const, error: String(e) }));
      }
    }
    await prisma.message.createMany({
      data: chunk.map((m, j) => ({
        leadId: m.leadId, promotionId, channel: "email", to: m.to, subject: m.subject, body: m.text,
        status: results[j].status, providerId: results[j].providerId, error: results[j].error,
      })),
    });
    if (emailConfigured() && i + 100 < items.length) await new Promise((r) => setTimeout(r, 600));
  }
}
