"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { dayToDate, isDate } from "@/lib/calendar";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

/** Staff: the customer confirmed, turn the quote into a booking and put it on the schedule. */
export async function convertToBooking(form: FormData) {
  const quoteId = String(form.get("quoteId") ?? "");
  const date = str(form, "date");
  const startMin = Number(form.get("startMin"));
  const durationMin = Math.round(Number(form.get("hours")) * 60);
  const amount = Number(String(form.get("amount") ?? "").replace(/[^0-9.]/g, ""));
  const back = (err: string) => redirect(`/quotes/${quoteId}/book?error=${encodeURIComponent(err)}`);

  const q = await prisma.quote.findUnique({ where: { id: quoteId }, include: { lead: true, booking: true } });
  if (!q) redirect("/quotes");
  if (q.booking && q.booking.status !== "CANCELLED") redirect(`/quotes/${quoteId}`);
  if (!isDate(date ?? undefined)) back("Pick a date");
  if (!(startMin >= 0 && startMin < 24 * 60)) back("Pick a start time");
  if (!(durationMin > 0)) back("Enter how many hours");

  const data = {
    status: "ACTIVE" as const,
    serviceDate: dayToDate(date!),
    startMin,
    durationMin,
    teamId: str(form, "teamId"),
    amount: amount > 0 ? amount : q.price,
    address: str(form, "address"),
    notes: str(form, "notes"),
    leadId: q.leadId,
    agentId: q.agentId ?? q.lead.agentId,
  };
  // A cancelled booking of this quote is re-used (quoteId is unique).
  if (q.booking) await prisma.booking.update({ where: { id: q.booking.id }, data });
  else await prisma.booking.create({ data: { ...data, quoteId } });

  await prisma.lead.update({ where: { id: q.leadId }, data: { status: "BOOKED", bookedAt: q.lead.bookedAt ?? new Date() } });
  if (!q.acceptedAt) await prisma.quote.update({ where: { id: q.id }, data: { acceptedAt: new Date() } });
  revalidatePath("/quotes");
  revalidatePath("/leads");
  revalidatePath("/scheduler");
  revalidatePath("/");
  redirect(`/scheduler?view=day&date=${date}`);
}

/** Staff: cancel a booking made in the CRM. */
export async function cancelBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  const b = await prisma.booking.update({ where: { id }, data: { status: "CANCELLED" } });
  revalidatePath("/quotes");
  revalidatePath("/scheduler");
  revalidatePath("/");
  redirect(b.quoteId ? `/quotes/${b.quoteId}` : "/scheduler");
}
