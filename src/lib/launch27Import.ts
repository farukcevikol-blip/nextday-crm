import { prisma } from "./db";
import { normalizeEmail, normalizePhone } from "./phone";
import { findAgentByName } from "./ingest";
import { COMPANY_NUMBERS } from "./existingBookings";
import { L27_SYNC, teamFor } from "./launch27Schedule";
import { packageHours } from "./bookingOptions";

/** One booking as read from Launch27's admin (Schedule) by Claude; see /bookings/import. */
export type L27Row = {
  launch27Id: string;
  status?: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  date: string; // YYYY-MM-DD, New York
  startMin: number;
  durationMin?: number | null;
  /** Launch27 arrival window in minutes (60 → "7:00AM - 8:00AM"); 0 = a fixed start time. */
  arrivalWindow?: number | null;
  frequency?: string | null;
  package?: string | null;
  serviceType?: string | null;
  team?: string | null;
  teamHasKey?: boolean;
  services?: number | null;
  extras?: number | null;
  discount?: number | null;
  adjustment?: number | null;
  tip?: number | null;
  total?: number | null;
  payment?: string | null;
  createdBy?: string | null;
  sms?: boolean;
  staffNotes?: string | null;
};

const PAYMENT: Record<string, string> = { paypal: "Credit card", stripe: "Credit card", fspay: "Credit card", cash: "Cash", check: "Check" };

/**
 * The booking's time range as Launch27 shows it: start + arrival window ("7:00AM - 8:00AM").
 * Rows from before the arrival window was exported fall back to the length / package.
 * Arrival window 0 = a fixed start time → no end time (the CRM shows only the start).
 */
function rowDuration(r: L27Row, hours: number | null | undefined): number | null {
  if (r.arrivalWindow != null) return r.arrivalWindow > 0 ? r.arrivalWindow : r.durationMin && r.durationMin > 0 ? r.durationMin : null;
  return r.durationMin && r.durationMin > 0 ? r.durationMin : hours ? Math.round(hours * 60) : 180;
}

/** Booking fields for one Launch27 row (pure: no database). */
export function rowToBooking(r: L27Row) {
  const n = (v: number | null | undefined) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const hours = packageHours(r.package);
  // Card numbers never go into the CRM.
  const notes = r.staffNotes && !/\d[\d\s-]{11,}\d/.test(r.staffNotes) ? r.staffNotes.trim() || null : null;
  return {
    launch27Id: String(r.launch27Id),
    serviceDate: new Date(`${r.date}T00:00:00Z`),
    startMin: r.startMin,
    durationMin: rowDuration(r, hours),
    address: r.address ?? null,
    city: r.city ?? null,
    state: r.state ?? null,
    zip: r.zip ?? null,
    frequency: r.frequency ?? null,
    serviceType: r.serviceType ?? (r.frequency && !/one\s*time/i.test(r.frequency) ? "Recurring Services" : null),
    package: r.package ?? null,
    servicePrice: n(r.services),
    extrasAmount: n(r.extras),
    discountAmount: n(r.discount),
    adjustment: n(r.adjustment),
    tip: n(r.tip),
    amount: n(r.total),
    paymentMethod: r.payment ? (PAYMENT[r.payment.toLowerCase()] ?? r.payment) : null,
    teamHasKey: !!r.teamHasKey,
    smsReminders: !!r.sms,
    notes,
  };
}

export function isPlaceholder(r: L27Row) {
  const phone = normalizePhone(r.phone ?? null);
  return (!!phone && COMPANY_NUMBERS.has(phone)) || /reserve|placeholder/i.test(r.name ?? "");
}

/**
 * Put Launch27 bookings on the CRM scheduler (existing customers, no lead, like the webhook sync).
 * A booking already in the CRM (same Launch27 id) is updated, never doubled.
 */
export async function importLaunch27Rows(rows: L27Row[]) {
  const out = { created: 0, updated: 0, skipped: 0, alreadyInCrm: 0, errors: [] as string[] };
  for (const r of rows) {
    try {
      if (!r?.launch27Id || !/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? "") || !(r.startMin >= 0)) {
        out.skipped++;
        continue;
      }
      if (isPlaceholder(r)) {
        out.skipped++;
        continue;
      }
      const data = rowToBooking(r);
      const teamId = r.team ? await teamFor(r.team) : null;
      const existing = await prisma.booking.findUnique({ where: { launch27Id: data.launch27Id } });
      if (existing) {
        await prisma.booking.update({ where: { id: existing.id }, data: { ...data, ...(teamId ? { teamId } : {}) } });
        out.updated++;
        continue;
      }
      const phone = normalizePhone(r.phone ?? null);
      const email = normalizeEmail(r.email ?? null);
      const customer =
        (phone ? await prisma.customer.findFirst({ where: { phone } }) : null) ??
        (email ? await prisma.customer.findFirst({ where: { email } }) : null) ??
        (await prisma.customer.create({
          data: { name: r.name ?? null, phone, email, address: data.address, city: data.city, state: data.state, zip: data.zip, source: "launch27" },
        }));
      // The customer is already on the scheduler (same day, or a recurring series the CRM repeats itself).
      const recurring = !!r.frequency && !/one\s*time/i.test(r.frequency);
      const dup = await prisma.booking.findFirst({
        where: {
          customerId: customer.id,
          status: { not: "CANCELLED" },
          OR: [{ serviceDate: data.serviceDate }, ...(recurring ? [{ frequency: { not: null, notIn: ["One Time", "one time"] } }] : [])],
        },
      });
      if (dup) {
        out.alreadyInCrm++;
        continue;
      }
      const agent = r.createdBy
        ? ((await prisma.agent.findUnique({ where: { launch27Name: r.createdBy } })) ?? (await findAgentByName(r.createdBy)))
        : null;
      await prisma.booking.create({
        data: { ...data, teamId, customerId: customer.id, agentId: agent?.id ?? null, createdBy: L27_SYNC, smsReminders: data.smsReminders },
      });
      out.created++;
    } catch (e) {
      out.errors.push(`${r?.launch27Id ?? "?"}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  return out;
}
