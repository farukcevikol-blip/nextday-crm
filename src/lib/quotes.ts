"use server";
import { reviveLead } from "./leadReset";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { LeadSource } from "@prisma/client";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { quoteEmail, quoteSms } from "@/lib/quoteTemplates";
import { toView } from "@/lib/quoteView";
import { sendEmail, sendSms } from "@/lib/messaging";
import { ensureCustomer } from "@/lib/customerLink";
import type { FormProblem } from "@/lib/formProblem";
import { MAX_UPLOAD_BYTES, attachmentType, safeFilename } from "@/lib/attachments";

/** Files picked in a form's "files" input (empty inputs send one empty File, skip it). */
const pickedFiles = (f: FormData) => f.getAll("files").filter((x): x is File => x instanceof File && x.size > 0);

/** Returns an error message if the picked files can't be accepted. */
function checkFiles(files: File[]): string | null {
  const bad = files.find((x) => !attachmentType(x.name));
  if (bad) return `"${bad.name}" can't be attached. Use pictures, PDF, Word, Excel or text files.`;
  const total = files.reduce((n, x) => n + x.size, 0);
  if (total > MAX_UPLOAD_BYTES) return "Files are too big (max 4 MB together). Attach fewer or smaller files.";
  return null;
}

async function saveFiles(quoteId: string, files: File[]) {
  for (const file of files) {
    await prisma.quoteAttachment.create({
      data: {
        quoteId,
        filename: safeFilename(file.name),
        mimeType: attachmentType(file.name)!,
        size: file.size,
        data: Buffer.from(await file.arrayBuffer()),
      },
    });
  }
}

const SOURCES: LeadSource[] = ["GOOGLE", "REFERRAL", "EXISTING", "YELP", "OTHER"];
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const int = (f: FormData, k: string) => {
  const v = str(f, k);
  return v != null && /^\d+$/.test(v) ? Number(v) : null;
};

async function deliver(quoteId: string, channels: { email: boolean; sms: boolean }) {
  const q = await prisma.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { lead: true, agent: true, attachments: { select: { id: true, filename: true }, orderBy: { createdAt: "asc" } } } });
  const view = toView(q);
  if (channels.email && q.lead.email) {
    const m = quoteEmail(view);
    await sendEmail({ leadId: q.leadId, quoteId, to: q.lead.email, ...m });
  }
  if (channels.sms && q.lead.phone) {
    await sendSms({ leadId: q.leadId, quoteId, to: q.lead.phone, body: quoteSms(view) });
  }
}

/** Staff: New quote page. Returns the problem if something is missing, so the form keeps what was typed. */
export async function createQuote(form: FormData): Promise<FormProblem | void> {
  const phone = normalizePhone(str(form, "phone"));
  const email = normalizeEmail(str(form, "email"));
  const name = str(form, "name");
  const price = Number(String(form.get("price") ?? "").replace(/[^0-9.]/g, ""));
  const service = str(form, "service") ?? "Standard Cleaning";
  const frequency = str(form, "frequency") ?? "One-time";
  const pkg = str(form, "package");
  const agentId = str(form, "agentId");
  const wantEmail = form.get("sendEmail") === "on";
  const wantSms = form.get("sendSms") === "on";
  const smsConsent = form.get("smsConsent") === "on";

  if (!phone && !email) return { error: "Enter a valid phone or email", field: "phone" };
  if (!(price > 0)) return { error: "Enter a price", field: "price" };
  if (wantSms && !smsConsent) return { error: "Tick 'Customer agreed to receive texts' or untick 'Send by text (SMS)'", field: "smsConsent" };
  const files = pickedFiles(form);
  const fileError = checkFiles(files);
  if (fileError) return { error: fileError, field: "files" };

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
  await reviveLead(lead.id);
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
      status: lead.status === "NEW" || lead.status === "LOST" ? "QUOTED" : undefined,
      quotedPrice: price,
      serviceType: service,
      smsConsent: smsConsent || undefined,
      emailConsent: wantEmail || undefined,
    },
  });

  // The state box always has a value, so it only counts next to a typed address.
  const typed = { address: str(form, "address"), city: str(form, "city"), zip: str(form, "zip") };
  const where = typed.address || typed.city || typed.zip ? { ...typed, state: str(form, "state") } : null;
  const sd = str(form, "serviceDate");
  const quote = await prisma.quote.create({
    data: {
      leadId: lead.id,
      agentId,
      service,
      package: pkg,
      frequency,
      bedrooms: int(form, "bedrooms"),
      bathrooms: int(form, "bathrooms"),
      serviceDate: sd ? new Date(`${sd}T00:00:00Z`) : null,
      ...where,
      price,
      notes: str(form, "notes"),
      token: randomBytes(12).toString("base64url"),
    },
  });
  await saveFiles(quote.id, files);
  const customerId = await ensureCustomer(lead.id);
  // A quote can be for another home, so it never replaces an address the customer already has.
  if (where?.address) await prisma.customer.updateMany({ where: { id: customerId, OR: [{ address: null }, { address: "" }] }, data: where });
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
  if (!q.acceptedAt) {
    await prisma.quote.update({ where: { id: q.id }, data: { acceptedAt: new Date() } });
    await reviveLead(q.leadId);
  }
  revalidatePath("/quotes");
  redirect(`/q/${token}?accepted=1`);
}

/** Staff: add files/pictures to an existing quote. */
export async function addAttachments(form: FormData) {
  const id = String(form.get("id") ?? "");
  const files = pickedFiles(form);
  const err = checkFiles(files);
  if (err) redirect(`/quotes/${id}?error=${encodeURIComponent(err)}`);
  await saveFiles(id, files);
  revalidatePath(`/quotes/${id}`);
  redirect(`/quotes/${id}`);
}

/** Staff: remove one attachment from a quote. */
export async function deleteAttachment(form: FormData) {
  const id = String(form.get("id") ?? "");
  const a = await prisma.quoteAttachment.delete({ where: { id } });
  revalidatePath(`/quotes/${a.quoteId}`);
  redirect(`/quotes/${a.quoteId}`);
}
