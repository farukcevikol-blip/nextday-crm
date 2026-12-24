"use server";
import { reviveLead } from "./leadReset";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { dayToDate, isDate } from "@/lib/calendar";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { CANCEL_FEE, bookingTotals } from "@/lib/bookingOptions";
import type { FormProblem } from "@/lib/formProblem";
import { ensureCustomer } from "@/lib/customerLink";
import { requestRating } from "@/lib/ratingRequest";
import { isRecurring } from "@/lib/teamKpi";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;
const dec = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v == null) return null;
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

async function customerLead(customerId: string) {
  const c = await prisma.customer.findUnique({ where: { id: customerId } });
  return c?.leadId ? prisma.lead.findUnique({ where: { id: c.leadId } }) : null;
}

/** Staff: New Booking page (also "Convert to booking" from a quote). Puts the job on the Scheduler. */
export async function createBooking(form: FormData): Promise<FormProblem | void> {
  const quoteId = str(form, "quoteId");
  const phone = normalizePhone(str(form, "phone"));
  const email = normalizeEmail(str(form, "email"));
  const name = [str(form, "firstName"), str(form, "lastName")].filter(Boolean).join(" ") || null;
  const date = str(form, "date");
  const startMin = Number(form.get("startMin"));
  const endMin = Number(form.get("endMin"));
  if (!phone && !email) return { error: "Enter a valid phone or email", field: "phone" };
  if (!isDate(date ?? undefined)) return { error: "Pick a date", field: "date" };
  if (!(startMin >= 0 && endMin > startMin)) return { error: "End time must be after start time", field: "endMin" };
  const servicePrice = dec(form, "servicePrice");
  if (servicePrice == null || servicePrice < 0) return { error: "Enter the service price (0 for a free job)", field: "servicePrice" };

  const quote = quoteId ? await prisma.quote.findUnique({ where: { id: quoteId }, include: { booking: true } }) : null;
  if (quote?.booking && quote.booking.status !== "CANCELLED") redirect(`/bookings/${quote.booking.id}`);

  // An existing customer (added on the Customers page, no lead) books without becoming a "new lead",
  // so existing customers never count in new-lead KPIs.
  const directCustomer =
    !quote && str(form, "customerId") ? await prisma.customer.findUnique({ where: { id: str(form, "customerId")! } }) : null;
  let lead: Awaited<ReturnType<typeof prisma.lead.findUnique>> = null;
  let agentId = str(form, "agentId");
  if (!directCustomer || directCustomer.leadId) {
    // Find the customer: the quote's lead, else by phone, else by email, else a new lead.
    lead =
      (quote && (await prisma.lead.findUnique({ where: { id: quote.leadId } }))) ||
      (str(form, "leadId") && (await prisma.lead.findUnique({ where: { id: str(form, "leadId")! } }))) ||
      (str(form, "customerId") && (await customerLead(str(form, "customerId")!))) ||
      (phone && (await prisma.lead.findUnique({ where: { phone } }))) ||
      (email && (await prisma.lead.findUnique({ where: { email } }))) ||
      null;
    agentId = agentId ?? quote?.agentId ?? lead?.agentId ?? null;
    if (!lead) lead = await prisma.lead.create({ data: { name, phone, email, agentId } });
    else await reviveLead(lead.id);
    const phoneFree = phone && !(await prisma.lead.findFirst({ where: { phone, NOT: { id: lead.id } } }));
    const emailFree = email && !(await prisma.lead.findFirst({ where: { email, NOT: { id: lead.id } } }));
    lead = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        name: name ?? undefined,
        phone: phoneFree ? phone : undefined,
        email: emailFree ? email : undefined,
        agentId: lead.agentId ?? agentId,
        status: isRecurring(str(form, "frequency")) ? "RECURRING" : "BOOKED",
        bookedAt: lead.bookedAt ?? new Date(),
        smsConsent: form.get("smsReminders") === "on" || undefined,
      },
    });
  }

  const t = bookingTotals({
    service: servicePrice!,
    extras: dec(form, "extrasAmount") ?? 0,
    discount: dec(form, "discountAmount") ?? 0,
    adjustment: dec(form, "adjustment") ?? 0,
    finalPrice: dec(form, "finalPrice"),
    tip: dec(form, "tip") ?? 0,
  });
  const where = { address: str(form, "address"), city: str(form, "city"), state: str(form, "state"), zip: str(form, "zip") };
  let customerId: string;
  if (lead) customerId = await ensureCustomer(lead.id, where);
  else {
    customerId = directCustomer!.id;
    await prisma.customer.update({ where: { id: customerId }, data: { ...where, name: name ?? undefined, phone: phone ?? undefined, email: email ?? undefined } });
  }
  const data = {
    customerId,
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
    leadId: lead?.id ?? null,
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

/** Staff: cancel a booking (no fee). */
export async function cancelBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  await prisma.booking.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelFee: null } });
  for (const p of ["/quotes", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/bookings/${id}`);
}

/** Like Launch27: late cancel. The booking is cancelled and the fee is what the customer owes. */
export async function cancelBookingWithFee(form: FormData) {
  const id = String(form.get("id") ?? "");
  const fee = dec(form, "fee") ?? CANCEL_FEE;
  await prisma.booking.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelFee: fee } });
  for (const p of ["/quotes", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/bookings/${id}`);
}

/** Staff: undo a cancellation (the booking goes back on the scheduler). */
export async function reactivateBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  await prisma.booking.update({ where: { id }, data: { status: "ACTIVE", cancelledAt: null, cancelFee: null, completedAt: null } });
  for (const p of ["/quotes", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/bookings/${id}`);
}

/** Staff: "Save Changes" on the booking page (same form as New Booking). */
export async function updateBooking(form: FormData): Promise<FormProblem | void> {
  const id = String(form.get("id") ?? "");
  const b = await prisma.booking.findUnique({ where: { id } });
  if (!b) return { error: "Booking not found" };
  const date = str(form, "date");
  const startMin = Number(form.get("startMin"));
  const endMin = Number(form.get("endMin"));
  if (!isDate(date ?? undefined)) return { error: "Pick a date", field: "date" };
  if (!(startMin >= 0 && endMin > startMin)) return { error: "End time must be after start time", field: "endMin" };
  const servicePrice = dec(form, "servicePrice");
  if (servicePrice == null || servicePrice < 0) return { error: "Enter the service price (0 for a free job)", field: "servicePrice" };
  const t = bookingTotals({
    service: servicePrice!,
    extras: dec(form, "extrasAmount") ?? 0,
    discount: dec(form, "discountAmount") ?? 0,
    adjustment: dec(form, "adjustment") ?? 0,
    finalPrice: dec(form, "finalPrice"),
    tip: dec(form, "tip") ?? 0,
  });
  await prisma.booking.update({
    where: { id },
    data: {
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
      agentId: str(form, "agentId"),
    },
  });
  // Contact details live on the customer record (lead keeps its own unique phone/email).
  if (b!.customerId) {
    const phone = normalizePhone(str(form, "phone"));
    const email = normalizeEmail(str(form, "email"));
    const name = [str(form, "firstName"), str(form, "lastName")].filter(Boolean).join(" ") || null;
    await prisma.customer.update({
      where: { id: b!.customerId },
      data: {
        name: name ?? undefined,
        phone: phone ?? undefined,
        email: email ?? undefined,
        address: str(form, "address") ?? undefined,
        city: str(form, "city") ?? undefined,
        state: str(form, "state") ?? undefined,
        zip: str(form, "zip") ?? undefined,
      },
    });
  }
  for (const p of ["/bookings", "/scheduler", "/"]) revalidatePath(p);
  redirect(`/bookings/${id}?saved=1`);
}

/** Staff: the cleaning is done. */
export async function completeBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  await prisma.booking.update({ where: { id }, data: { status: "COMPLETED", completedAt: new Date() } });
  await requestRating(id); // "How was your cleaning?" email
  for (const p of ["/bookings", "/teams/performance", "/scheduler"]) revalidatePath(p);
  redirect(`/bookings/${id}`);
}

/** Staff: save the customer's rating (1-5 stars) for this cleaning. */
export async function rateBooking(form: FormData) {
  const id = String(form.get("id") ?? "");
  const rating = Number(form.get("rating"));
  if (!(rating >= 1 && rating <= 5)) redirect(`/bookings/${id}`);
  await prisma.booking.update({ where: { id }, data: { rating: Math.round(rating), ratingComment: str(form, "ratingComment"), ratedAt: new Date() } });
  revalidatePath("/teams/performance");
  redirect(`/bookings/${id}`);
}
