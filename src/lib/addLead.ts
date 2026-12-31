"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { formatPhone, normalizeEmail, normalizePhone } from "@/lib/phone";
import { easternMidnight } from "@/lib/dateRange";
import { isDate, todayEastern } from "@/lib/calendar";
import { isLeadSource, statusLabel } from "@/lib/leadStatus";
import type { FormProblem } from "@/lib/formProblem";
import { currentUser } from "./currentUser";
import { linkRecentBooking } from "./emailIngest";
import { linkEarlierCalls } from "./earlierCalls";
import { checkLeadNow } from "./existingLeads";
import { laterOf, leadsSince, reviveLead } from "./leadReset";
import { findLeadByContact } from "./mergeLeads";

/**
 * Add lead page: a lead the CRM missed, typed in by hand. It is matched like any other lead (earlier
 * calls, a booking made since, existing Launch27 customer). It counts from the start of the day
 * the customer got in touch, so a booking made later that day is this lead's booking.
 */
export async function addLead(form: FormData): Promise<FormProblem | void> {
  const user = await currentUser();
  if (!user) return { error: "Please sign in again" };
  const get = (k: string) => String(form.get(k) ?? "").trim();
  const name = get("name").replace(/\s+/g, " ").slice(0, 120) || null;
  const phone = get("phone") ? normalizePhone(get("phone")) : null;
  const email = get("email") ? normalizeEmail(get("email")) : null;
  if (get("phone") && (!phone || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(phone))) return { error: "Not a valid US phone number (10 digits)", field: "phone" };
  if (get("email") && !email) return { error: "Not a valid email", field: "email" };
  if (!phone && !email) return { error: "Enter a phone or an email", field: "phone" };
  const source = get("source");
  if (!isLeadSource(source)) return { error: "Pick a source", field: "source" };
  const agentId = get("agentId") || null;
  if (agentId && !(await prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } }))) return { error: "Pick an agent from the list", field: "agentId" };
  const note = get("note");
  if (note.length > 5000) return { error: "The note is too long (5,000 characters at most)", field: "note" };

  const reset = await leadsSince(); // leads before "start Leads fresh" are hidden
  const day = get("date") || todayEastern();
  if (!isDate(day) || day > todayEastern()) return { error: "Pick today or an earlier day", field: "date" };
  if (reset && day < todayEastern(reset)) return { error: `Leads start on ${todayEastern(reset)}. Pick that day or a later one`, field: "date" };
  const at = laterOf(easternMidnight(day), reset);

  let id: string;
  const known = await findLeadByContact(phone, email);
  if (known) {
    if (!(await reviveLead(known.id, at))) {
      const who = [known.name, known.phone && formatPhone(known.phone), known.email].filter(Boolean).join(", ");
      return { error: `Already in the CRM: ${who} (status: ${statusLabel(known.status)}). No new lead was added.`, field: known.phone === phone ? "phone" : "email" };
    }
    // An old hidden lead who got in touch again: it is the new lead. Keep what it has, fill in the rest.
    id = known.id;
    const taken = async (w: { phone: string } | { email: string }) => !!(await prisma.lead.findFirst({ where: { ...w, NOT: { id } }, select: { id: true } }));
    await prisma.lead.update({
      where: { id },
      data: {
        name: name ?? undefined,
        ...(phone && !known.phone && !(await taken({ phone })) ? { phone } : {}),
        ...(email && !known.email && !(await taken({ email })) ? { email } : {}),
        source,
        ...(agentId ? { agentId, agentLocked: true } : {}),
      },
    });
  } else {
    id = (await prisma.lead.create({ data: { name, phone, email, source, agentId, agentLocked: !!agentId, createdAt: at } })).id;
  }
  if (note) await prisma.leadNote.create({ data: { leadId: id, body: note, author: user.name || "Unknown" } });

  // The lead is saved; none of these may lose it. The 15-minute check picks up what fails here.
  try {
    await linkRecentBooking(id);
    await linkEarlierCalls(id);
    if (process.env.LAUNCH27_EMAIL && process.env.LAUNCH27_PASSWORD) {
      const check = checkLeadNow(id);
      check.catch(() => {});
      await Promise.race([check, new Promise((r) => setTimeout(r, 8000))]);
    }
  } catch (e) {
    console.error("add lead: matching", e);
  }
  revalidatePath("/leads");
  revalidatePath("/");
  redirect(`/leads?added=${id}`);
}
