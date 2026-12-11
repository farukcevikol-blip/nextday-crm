"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { sendEmail, sendSms } from "@/lib/messaging";

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Staff: text a customer from the Customers page. A customer who came in as a lead keeps one
 * conversation with the lead (same consent / STOP); others get their own.
 */
export async function sendCustomerText(form: FormData) {
  const id = String(form.get("customerId") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, 1000);
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) redirect("/customers");
  const back = `/customers/${id}/texts`;
  if (!c.phone) redirect(`${back}?error=${encodeURIComponent("This customer has no phone number")}`);
  if (!body) redirect(back);
  const consent = form.get("smsConsent") === "on";
  if (c.leadId) {
    if (consent) await prisma.lead.update({ where: { id: c.leadId }, data: { smsConsent: true } });
  } else if (consent && !c.smsConsent) {
    await prisma.customer.update({ where: { id }, data: { smsConsent: true } });
  }
  const m = await sendSms({ leadId: c.leadId, customerId: c.id, to: c.phone, body, manual: true });
  revalidatePath(back);
  redirect(`${back}${m.status === "blocked" || m.status === "failed" ? `?error=${encodeURIComponent(m.error ?? m.status)}` : ""}`);
}

/** Staff: email a customer from the Customers page. */
export async function sendCustomerEmail(form: FormData) {
  const id = String(form.get("customerId") ?? "");
  const subject = String(form.get("subject") ?? "").trim().slice(0, 200);
  const body = String(form.get("body") ?? "").trim().slice(0, 10000);
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) redirect("/customers");
  const back = `/customers/${id}/emails`;
  if (!c.email) redirect(`${back}?error=${encodeURIComponent("This customer has no email. Add it with Edit Contact Info.")}`);
  if (!subject || !body) redirect(`${back}?error=${encodeURIComponent("Write a subject and a message")}`);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${escHtml(body)}</div>`;
  const m = await sendEmail({ leadId: c.leadId, customerId: c.id, to: c.email, subject, html, text: body });
  revalidatePath(back);
  redirect(`${back}${m.status === "failed" ? `?error=${encodeURIComponent(m.error ?? "failed")}` : ""}`);
}
