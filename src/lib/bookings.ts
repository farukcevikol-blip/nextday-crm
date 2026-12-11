"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { dayToDate, isDate } from "@/lib/calendar";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { bookingTotals } from "@/lib/bookingOptions";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const dec = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v == null) return null;
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** Staff: New Booking page (also "Convert to booking" from a quote). Puts the job on the Scheduler. */
export async function createBooking(form: FormData) {
  const quoteId = str(form, "quoteId");
  const back = (err: string) =>
    redirect(`/bookings/new?${quoteId ? `quote=${quoteId}&` : ""}error=${encodeURIComponent(err)}`);

  const phone = normalizePhone(str(form, "phone"));
  const email = normalizeEmail(str(form, "email"));
  const name = [str(form, "firstName"), str(form, "lastName")].filter(Boolean).join(" ") || null;
  const date = str(form, "date");
  const startMin = Number(form.get("startMin"));
  const endMin = Number(form.get("endMin"));
  if (!phone && !email) back("Enter a valid phone or email");
  if (!isDate(date ?? undefined)) back("Pick a date");
  if (!(startMin >= 0 && endMin > startMin)) back("End time must be after start time");
  const servicePrice = dec(form, "servicePrice");
  if (servicePrice == null || servicePrice <= 0) back("Enter the service price");

  const quote = quoteId ? await prisma.quote.findUnique({ where: { id: quoteId }, include: { booking: true } }) : null;
  if (quote?.booking && quote.booking.status !== "CANCELLED") redirect(`/bookings/${quote.booking.id}`);

  // Find the customer: the quote's lead, else by phone, else by email, else a new lead.
  let lead =
    (quote && (await prisma.lead.findUnique({ where: { id: quote.leadId } }))) ||
    (str(form, "leadId") && (await prisma.lead.findUnique({ where: { id: str(form, "leadId")! } }))) ||
    (phone && (await prisma.lead.findUnique({ where: { phone } }))) ||
    (email && (await prisma.lead.findUnique({ where: { email } }))) ||
    null;
  const agentId = str(form, "agentId") ?? quote?.agentId ?? lead?.agentId ?? null;
  if (!lead) lead = await prisma.lead.create({ data: { name, phone, email, agentId } });
  const phoneFree = phone && !(await prisma.lead.findFirst({ where: { phone, NOT: { id: lead.id } } }));
  const emailFree = email && !(await prisma.lead.findFirst({ where: { email, NOT: { id: lead.id } } }));
  lead = await prisma.lead.update({
    where: { id: lead.id },
    data: {
      name: name ?? undefined,
      phone: phoneFree ? phone : undefined,
      email: emailFree ? email : undefined,
      agentId: lead.agentId ?? agentId,
      status: "BOOKED",
      bookedAt: lead.bookedAt ?? new Date(),
      smsConsent: form.get("smsReminders") === "on" || undefined,
    },
  });

  const t = bookingTotals({
    service: servicePrice!,
    extras: dec(form, "extrasAmount") ?? 0,
    discount: dec(form, "discountAmount") ?? 0,
    adjustment: dec(form, "adjustment") ?? 0,
    finalPrice: dec(form, "finalPrice"),
    tip: dec(form, "tip") ?? 0,
  });
  const data = {
    status: "ACTIVE" as const,
    createdBy: "crm",
    serviceDate: dayToDate(date!),
    startMin,
    durationMin: endMin - startMin,
    address: str(form, "address"),
    city: str(form, "city"),
    state: str(form, "state"),
    zip: str(form, "zip"),
    frequency: str(form, "frequency"),
    serviceType: str(form, "serviceType"),
    package: str(form, "package"),
    extraHours: dec(form, "extraHours"),
    servicePrice: t.service,
    extrasAmount: t.extras,
    discountCode: str(form, "discountCode"),
    discountAmount: t.discount,
    adjustment: t.adjustment,
    tip: t.tip,
    amount: t.total,
    paymentMethod: str(form, "paymentMethod"),
    teamId: str(form, "teamId"),
    requestedTeamId: str(form, "requestedTeamId"),
    teamHasKey: form.get("teamHasKey") === "on",
    smsReminders: form.get("smsReminders") === "on",
    notes: str(form, "notes"),
    customerNotes: str(form, "customerNotes"),
    leadId: lead.id,
    agentId,
  };
  // A cancelled booking of the same quote is re-used (quoteId is unique).
  const booking = quote?.booking
    ? await prisma.booking.update({ where: { id: quote.booking.id }, data })
    : await prisma.booking.create({ data: { ...data, quoteId } });
  if (quote && !quote.acceptedAt) await prisma.quote.update({ where: { id: quote.id }, data: { acceptedAt: new Date() } });

  for (const p of ["/quotes", "/leads", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/scheduler?view=day&date=${date}&booked=${booking.id}`);
}

/** Staff: cancel a booking made in the CRM. */
export async function cancelBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  await prisma.booking.update({ where: { id }, data: { status: "CANCELLED" } });
  for (const p of ["/quotes", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/bookings/${id}`);
}
