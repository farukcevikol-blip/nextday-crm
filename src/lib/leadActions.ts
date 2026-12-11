"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/phone";
import { isLeadSource, isFrequency, isLeadStatus } from "@/lib/leadStatus";

export async function setLeadStatus(form: FormData) {
  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (!id || !isLeadStatus(status)) return;
  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead || lead.status === status) return;
  await prisma.lead.update({
    where: { id },
    data: { status, bookedAt: status === "BOOKED" || status === "RECURRING" ? (lead.bookedAt ?? new Date()) : undefined },
  });
  revalidatePath("/leads");
  revalidatePath("/");
}

export async function setLeadSource(form: FormData) {
  const id = String(form.get("id") ?? "");
  const source = String(form.get("source") ?? "");
  if (!id || !isLeadSource(source)) return;
  await prisma.lead.update({ where: { id }, data: { source } });
  revalidatePath("/leads");
  revalidatePath("/");
}

export async function setLeadFrequency(form: FormData) {
  const id = String(form.get("id") ?? "");
  const value = String(form.get("frequency") ?? "");
  if (!id) return;
  await prisma.lead.update({ where: { id }, data: { frequency: isFrequency(value) ? value : null } });
  revalidatePath("/leads");
}

/** Inline edit on the Leads page: customer name or email. Returns an error text or null. */
export async function setLeadField(id: string, field: "name" | "email", raw: string): Promise<string | null> {
  const lead = id ? await prisma.lead.findUnique({ where: { id } }) : null;
  if (!lead) return "Lead not found";
  if (field === "name") {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 120) || null;
    await prisma.lead.update({ where: { id }, data: { name } });
    // Keep the linked customer card in step.
    if (name) await prisma.customer.updateMany({ where: { leadId: id }, data: { name } });
  } else {
    const v = raw.trim();
    const email = v ? normalizeEmail(v) : null;
    if (v && !email) return "Not a valid email";
    if (email && email !== lead.email) {
      const other = await prisma.lead.findUnique({ where: { email } });
      if (other) return "Another lead already has this email";
    }
    await prisma.lead.update({ where: { id }, data: { email } });
    if (email) await prisma.customer.updateMany({ where: { leadId: id, email: null }, data: { email } });
  }
  revalidatePath("/leads");
  return null;
}
