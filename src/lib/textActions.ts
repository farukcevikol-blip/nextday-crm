"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { sendSms } from "@/lib/messaging";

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
