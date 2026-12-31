"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { linkRecentBooking } from "./emailIngest";
import { linkEarlierCalls } from "./earlierCalls";
import { checkLeadSoon } from "./existingLeads";
import { mergeBareLead } from "./mergeLeads";
import { currentUser } from "./currentUser";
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

/**
 * Give a lead to another agent. Its bookings that counted for the old agent (or nobody) move along,
 * so the dashboard counts them for the new one. A later call does not change a hand-picked agent.
 */
export async function setLeadAgent(form: FormData) {
  const id = String(form.get("id") ?? "");
  const agentId = String(form.get("agentId") ?? "") || null;
  if (!id) return;
  const lead = await prisma.lead.findUnique({ where: { id }, select: { agentId: true } });
  if (!lead || lead.agentId === agentId) return;
  if (agentId && !(await prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) return;
  await prisma.$transaction([
    prisma.booking.updateMany({ where: { leadId: id, OR: [{ agentId: null }, { agentId: lead.agentId }] }, data: { agentId } }),
    prisma.lead.update({ where: { id }, data: { agentId, agentLocked: !!agentId } }),
  ]);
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

/** Adds a note to a lead, signed with the login's name. Returns an error text or null. */
export async function addLeadNote(id: string, raw: string): Promise<string | null> {
  const user = await currentUser();
  if (!user) return "Please sign in again";
  const body = raw.trim();
  if (!body) return "Write a note first";
  if (body.length > 5000) return "The note is too long (5,000 characters at most)";
  if (!id || !(await prisma.lead.findUnique({ where: { id }, select: { id: true } }))) return "Lead not found";
  await prisma.leadNote.create({ data: { leadId: id, body, author: user.name || "Unknown" } });
  revalidatePath("/leads");
  return null;
}

/** Inline edit on the Leads page: customer name, email or a missing phone. Returns an error text or null. */
export async function setLeadField(id: string, field: "name" | "email" | "phone", raw: string): Promise<string | null> {
  const lead = id ? await prisma.lead.findUnique({ where: { id } }) : null;
  if (!lead) return "Lead not found";
  if (field === "name") {
    const name = raw.trim().replace(/\s+/g, " ").slice(0, 120) || null;
    await prisma.lead.update({ where: { id }, data: { name } });
    // Keep the linked customer card in step.
    if (name) await prisma.customer.updateMany({ where: { leadId: id }, data: { name } });
  } else if (field === "phone") {
    if (!raw.trim()) return null;
    if (lead.phone) return "This lead already has a phone";
    const phone = normalizePhone(raw);
    if (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone)) return "Not a valid US phone number (10 digits)";
    const other = await prisma.lead.findUnique({ where: { phone } });
    if (other) {
      // Same person already has a lead (e.g. they called): one lead.
      if (!(await mergeBareLead(id, other.id))) return "Another lead already has this phone";
    } else {
      await prisma.lead.update({ where: { id }, data: { phone, existingCheckedAt: null } });
      await prisma.customer.updateMany({ where: { leadId: id, phone: null }, data: { phone } });
    }
    const target = other?.id ?? id;
    await linkRecentBooking(target);
    await linkEarlierCalls(target); // calls made before the number was known
    checkLeadSoon(target);
  } else {
    const v = raw.trim();
    const email = v ? normalizeEmail(v) : null;
    if (v && !email) return "Not a valid email";
    if (email && email !== lead.email) {
      const other = await prisma.lead.findUnique({ where: { email } });
      if (other) return "Another lead already has this email";
    }
    const added = !!email && email !== lead.email;
    await prisma.lead.update({ where: { id }, data: { email, ...(added ? { existingCheckedAt: null } : {}) } });
    if (added) {
      await linkRecentBooking(id);
      checkLeadSoon(id); // look the new email up in Launch27
    }
    if (email) await prisma.customer.updateMany({ where: { leadId: id, email: null }, data: { email } });
  }
  revalidatePath("/leads");
  return null;
}
