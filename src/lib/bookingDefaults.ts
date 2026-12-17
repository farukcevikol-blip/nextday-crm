import type { Booking, Customer, Lead } from "@prisma/client";
import type { BookingDefaults } from "@/components/BookingForm";
import { dateToDay, todayEastern } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";

const n = (v: unknown) => (v == null ? undefined : Number(v));
const s = (v: string | null | undefined) => v ?? undefined;

/**
 * Form values of an existing booking: for editing it (booking page) or, with `again`,
 * for "Book This Again" (same customer and job, date today, no team yet).
 */
export function bookingDefaults(b: Booking, who: Pick<Lead | Customer, "name" | "email" | "phone"> | null, again = false): BookingDefaults {
  const [firstName, ...rest] = (who?.name ?? "").split(/\s+/);
  return {
    leadId: s(b.leadId),
    customerId: s(b.customerId),
    email: s(who?.email),
    firstName: firstName || undefined,
    lastName: rest.join(" ") || undefined,
    phone: who?.phone ? formatPhone(who.phone) : undefined,
    address: s(b.address),
    city: s(b.city),
    state: s(b.state),
    zip: s(b.zip),
    frequency: b.frequency ?? "One Time",
    serviceType: b.serviceType ?? "Onetime Cleaning",
    package: s(b.package),
    servicePrice: n(b.servicePrice) ?? n(b.amount),
    extraHours: n(b.extraHours),
    extrasAmount: n(b.extrasAmount),
    discountCode: s(b.discountCode),
    discountAmount: n(b.discountAmount),
    adjustment: n(b.adjustment),
    tip: again ? undefined : n(b.tip),
    paymentMethod: s(b.paymentMethod),
    date: !again && b.serviceDate ? dateToDay(b.serviceDate) : todayEastern(),
    startMin: b.startMin ?? undefined,
    endMin: b.startMin != null && b.durationMin ? b.startMin + b.durationMin : undefined,
    teamId: again ? undefined : s(b.teamId),
    requestedTeamId: s(b.requestedTeamId) ?? (again ? s(b.teamId) : undefined),
    teamHasKey: b.teamHasKey,
    smsReminders: b.smsReminders,
    agentId: again ? undefined : s(b.agentId),
    notes: s(b.notes),
    customerNotes: s(b.customerNotes),
  };
}
