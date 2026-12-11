"use server";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { LeadSource } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { quoteEmail, quoteSms } from "@/lib/quoteTemplates";
import { toView } from "@/lib/quoteView";
import { sendEmail, sendSms } from "@/lib/messaging";

const SOURCES: LeadSource[] = ["GOOGLE", "REFERRAL", "YELP", "ANGI", "OTHER"];
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const int = (f: FormData, k: string) => {
  const v = str(f, k);
  return v != null && /^\d+$/.test(v) ? Number(v) : null;
};

async function deliver(quoteId: string, channels: { email: boolean; sms: boolean }) {
  const q = await prisma.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { lead: true, agent: true } });
  const view = toView(q);
  if (channels.email && q.lead.email) {
    const m = quoteEmail(view);
    await sendEmail({ leadId: q.leadId, quoteId, to: q.lead.email, ...m });
  }
  if (channels.sms && q.lead.phone) {
    await sendSms({ leadId: q.leadId, quoteId, to: q.lead.phone, body: quoteSms(view) });
  }
}

export async function createQuote(form: FormData) {
  const phone = normalizePhone(str(form, "phone"));
  const email = normalizeEmail(str(form, "email"));
  const name = str(form, "name");
  const price = Number(String(form.get("price") ?? "").replace(/[^0-9.]/g, ""));
  const service = str(form, "service") ?? "Standard Cleaning";
  const frequency = str(form, "frequency") ?? "One-time";
  const agentId = str(form, "agentId");
  const wantEmail = form.get("sendEmail") === "on";
  const wantSms = form.get("sendSms") === "on";
  const smsConsent = form.get("smsConsent") === "on";
  const back = (err: string) => redirect(`/quotes/new?error=${encodeURIComponent(err)}${str(form, "leadId") ? `&lead=${str(form, "leadId")}` : ""}`);

  if (!phone && !email) back("Enter a valid phone or email");
  if (!(price > 0)) back("Enter a price");
  if (wantSms && !smsConsent) back("Tick 'customer agreed to receive texts' to send a text");

  // Find the lead: chosen one, else by phone, else by email, else create.
  let lead =
    (str(form, "leadId") && (await prisma.lead.findUnique({ where: { id: str(form, "leadId")! } }))) ||
    (phone && (await prisma.lead.findUnique({ where: { phone } }))) ||
    (email && (await prisma.lead.findUnique({ where: { email } }))) ||
    null;
  const source = (SOURCES.includes(str(form, "source") as LeadSource) ? str(form, "source") : "OTHER") as LeadSource;
  if (!lead) {
    lead = await prisma.lead.create({ data: { name, phone, email, source, agentId } });
  }
  // Fill in contact details, but never steal a phone/email that belongs to another lead.
  const phoneFree = phone && !(await prisma.lead.findFirst({ where: { phone, NOT: { id: lead.id } } }));
  const emailFree = email && !(await prisma.lead.findFirst({ where: { email, NOT: { id: lead.id } } }));
  lead = await prisma.lead.update({
    where: { id: lead.id },
    data: {
      name: name ?? undefined,
      phone: phoneFree ? phone : undefined,
      email: emailFree ? email : undefined,
      source: lead.source === "OTHER" ? source : undefined,
      agentId: lead.agentId ?? agentId,
      status: ["NEW", "FOLLOW_UP", "NURTURE"].includes(lead.status) ? "QUOTED" : undefined,
      quotedPrice: price,
      serviceType: service,
      smsConsent: smsConsent || undefined,
      emailConsent: wantEmail || undefined,
    },
  });

  const sd = str(form, "serviceDate");
  const quote = await prisma.quote.create({
    data: {
      leadId: lead.id,
      agentId,
      service,
      frequency,
      bedrooms: int(form, "bedrooms"),
      bathrooms: int(form, "bathrooms"),
      serviceDate: sd ? new Date(`${sd}T00:00:00Z`) : null,
      price,
      notes: str(form, "notes"),
      token: randomBytes(12).toString("base64url"),
    },
  });
  await deliver(quote.id, { email: wantEmail, sms: wantSms });
  revalidatePath("/quotes");
  revalidatePath("/leads");
  redirect(`/quotes/${quote.id}`);
}

export async function resendQuote(form: FormData) {
  const id = String(form.get("id"));
  const channel = String(form.get("channel"));
  if (channel === "sms") {
    const q = await prisma.quote.findUniqueOrThrow({ where: { id } });
    if (form.get("smsConsent") === "on") await prisma.lead.update({ where: { id: q.leadId }, data: { smsConsent: true } });
  }
  await deliver(id, { email: channel === "email", sms: channel === "sms" });
  revalidatePath(`/quotes/${id}`);
  redirect(`/quotes/${id}`);
}

/** Public: the customer pressed "Approve" on /q/<token>. */
export async function acceptQuote(form: FormData) {
  const token = String(form.get("token") ?? "");
  const q = await prisma.quote.findUnique({ where: { token } });
  if (!q) redirect("/q/invalid");
  if (!q.acceptedAt) await prisma.quote.update({ where: { id: q.id }, data: { acceptedAt: new Date() } });
  revalidatePath("/quotes");
  redirect(`/q/${token}?accepted=1`);
}
