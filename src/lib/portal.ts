"use server";
import { reviveLead } from "./leadReset";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";

const str = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? "").trim();
  return v ? v.slice(0, 2000) : null;
};

/** Customer portal: send us a new request (another cleaning, a change, a question). */
export async function sendPortalRequest(form: FormData) {
  const token = String(form.get("token") ?? "");
  const q = await prisma.quote.findUnique({ where: { token }, select: { leadId: true } });
  if (!q) redirect("/q/invalid");
  const details = str(form, "details");
  const service = str(form, "service");
  if (!details && !service) redirect(`/q/${token}/requests?new=1&error=1`);
  await prisma.portalRequest.create({
    data: { leadId: q.leadId, kind: "request", service, preferred: str(form, "preferred"), details },
  });
  await reviveLead(q.leadId);
  redirect(`/q/${token}/requests?sent=1`);
}

/** Customer portal: refer a friend. The friend becomes a new lead (source Referral). */
export async function sendReferral(form: FormData) {
  const token = String(form.get("token") ?? "");
  const q = await prisma.quote.findUnique({ where: { token }, select: { leadId: true, lead: { select: { name: true } } } });
  if (!q) redirect("/q/invalid");
  const name = str(form, "name");
  const phone = normalizePhone(str(form, "phone"));
  const email = normalizeEmail(str(form, "email"));
  if (!name || (!phone && !email)) redirect(`/q/${token}/refer?error=1`);
  await prisma.portalRequest.create({
    data: { leadId: q.leadId, kind: "referral", name, phone, email, details: str(form, "details") },
  });
  const known =
    (phone && (await prisma.lead.findUnique({ where: { phone } }))) || (email && (await prisma.lead.findUnique({ where: { email } })));
  if (known) await reviveLead(known.id);
  else await prisma.lead.create({ data: { name, phone, email, source: "REFERRAL" } });
  redirect(`/q/${token}/refer?sent=1`);
}
