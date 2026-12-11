"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { sendEmail, sendSms } from "@/lib/messaging";

/** Staff: send a text to a lead from the conversation page. */
export async function sendLeadText(form: FormData) {
  const leadId = String(form.get("leadId") ?? "");
  const body = String(form.get("body") ?? "").trim().slice(0, 1000);
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) redirect("/leads");
  if (!lead.phone) redirect(`/leads/${leadId}/texts?error=${encodeURIComponent("This lead has no phone number")}`);
  if (!body) redirect(`/leads/${leadId}/texts`);
  if (form.get("smsConsent") === "on" && !lead.smsConsent) await prisma.lead.update({ where: { id: leadId }, data: { smsConsent: true } });
  const m = await sendSms({ leadId, to: lead.phone, body, manual: true });
  revalidatePath(`/leads/${leadId}/texts`);
  revalidatePath("/leads");
  redirect(`/leads/${leadId}/texts${m.status === "blocked" || m.status === "failed" ? `?error=${encodeURIComponent(m.error ?? m.status)}` : ""}`);
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Staff: send an email to a lead from the email history page. */
export async function sendLeadEmail(form: FormData) {
  const leadId = String(form.get("leadId") ?? "");
  const subject = String(form.get("subject") ?? "").trim().slice(0, 200);
  const body = String(form.get("body") ?? "").trim().slice(0, 10000);
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) redirect("/leads");
  const back = `/leads/${leadId}/emails`;
  if (!lead.email) redirect(`${back}?error=${encodeURIComponent("This lead has no email. Add it on the Leads page.")}`);
  if (!subject || !body) redirect(`${back}?error=${encodeURIComponent("Write a subject and a message")}`);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${escHtml(body)}</div>`;
  const m = await sendEmail({ leadId, to: lead.email, subject, html, text: body });
  revalidatePath(back);
  revalidatePath("/leads");
  redirect(`${back}${m.status === "failed" ? `?error=${encodeURIComponent(m.error ?? "failed")}` : ""}`);
}
