/**
 * The WhatsApp office assistant: staff send short commands to the assistant's number.
 *   today            → today's bookings
 *   otw smith 20     → texts the customer "your team is on the way, ~20 min"
 *   charge smith     → charges the card saved in Stripe, only after the staff member replies YES
 * Commands also work in Turkish (bugün, yolda, çek, yardım). Only numbers on /settings/whatsapp are answered.
 */
import { prisma } from "@/lib/db";
import { sendSms } from "@/lib/messaging";
import { dayToDate, minutesLabel, todayEastern } from "@/lib/calendar";
import { normalizeName } from "@/lib/phone";
import { chargeCard, findCard, recentCharges, StripeError, stripeConfigured } from "@/lib/stripe";

export type Command =
  | { kind: "help" }
  | { kind: "today" }
  | { kind: "otw"; query: string; minutes?: number }
  | { kind: "charge"; query: string; amount?: number }
  | { kind: "pick"; n: number }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "unknown" };

export function parseCommand(text: string): Command {
  const t = normalizeName(text).replace(/[.!]+$/, "");
  if (/^\d{1,2}$/.test(t)) return { kind: "pick", n: Number(t) };
  if (/^(yes|y|evet|e|ok|onay|onayla)$/.test(t)) return { kind: "yes" };
  if (/^(no|n|hayir|iptal|cancel|vazgec)$/.test(t)) return { kind: "no" };
  if (/^(help|yardim|\?|menu|komutlar|hi|hello|merhaba|selam)$/.test(t)) return { kind: "help" };
  if (/^(today|bugun|list|liste|bookings)$/.test(t)) return { kind: "today" };
  let m = t.match(/^(?:otw|omw|on the way|yolda|yola cikti)\s+(.+)$/);
  if (m) {
    let query = m[1];
    let minutes: number | undefined;
    const mm = query.match(/^(.*?)\s+(\d{1,3})\s*(?:m|min|mins|minutes|dk|dakika)?$/);
    // "otw team 3" is team 3, not 3 minutes.
    const teamNumber = mm && /(^|\s)(team|ekip)$/.test(mm[1]) && !/[a-z]$/.test(query);
    if (mm && mm[1] && !teamNumber && Number(mm[2]) > 0 && Number(mm[2]) <= 180) [query, minutes] = [mm[1], Number(mm[2])];
    return { kind: "otw", query: query.trim(), minutes };
  }
  m = t.match(/^(?:charge|cek|odeme cek|odemeyi cek|tahsil et)\s+(.+?)(?:\s+\$?(\d{1,5}(?:[.,]\d{1,2})?)\s*\$?)?$/);
  if (m) {
    const amount = m[2] ? Number(m[2].replace(",", ".")) : undefined;
    // "charge team 3" is team 3, not $3
    if (amount && /(^|\s)(team|ekip)$/.test(m[1])) return { kind: "charge", query: `${m[1]} ${m[2]}` };
    return { kind: "charge", query: m[1].trim(), amount: amount && amount > 0 ? amount : undefined };
  }
  return { kind: "unknown" };
}

export const HELP = [
  "Next Day Cleaning assistant. Commands:",
  "• today — today's bookings",
  "• otw <customer or team> [minutes] — text the customer that the team is on the way (e.g. otw smith 20, otw team 3)",
  "• charge <customer> [amount] — charge the card saved in Stripe (asks YES first; e.g. charge smith, charge smith 195)",
  "When I list several, reply with the number.",
].join("\n");

/** The text the customer gets. */
export function otwText(customerName: string | null, minutes?: number): string {
  const first = customerName?.trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first[0].toUpperCase()}${first.slice(1)}` : "Hi";
  const eta = minutes ? ` and should arrive in about ${minutes} minutes` : "";
  return `${hi}, this is Next Day Cleaning. Your cleaning team is on the way${eta}. See you soon! Reply STOP to opt out.`;
}

export type BookingRow = { id: string; name: string | null; phone: string | null; team: string | null; startMin: number | null; amount: number | null };

/** Bookings whose team name, customer name (every word) or phone (last 4+ digits) match the query. */
export function matchBookings(rows: BookingRow[], query: string): BookingRow[] {
  const q = normalizeName(query);
  const digits = query.replace(/\D/g, "");
  if (!q) return [];
  const byTeam = rows.filter((r) => r.team && normalizeName(r.team) === q);
  if (byTeam.length) return byTeam;
  if (digits.length >= 4 && digits.length === q.replace(/[\s()+-]/g, "").length) return rows.filter((r) => r.phone?.replace(/\D/g, "").endsWith(digits));
  const words = q.split(" ");
  return rows.filter((r) => r.name && words.every((w) => normalizeName(r.name!).includes(w)));
}

export function describe(r: BookingRow): string {
  const parts = [r.startMin != null ? minutesLabel(r.startMin) : "no time", r.name ?? "(no name)"];
  if (r.team) parts.push(`(${r.team})`);
  if (r.amount != null) parts.push(`$${r.amount.toFixed(2)}`);
  return parts.join(" ");
}

async function todaysBookings(now: Date) {
  const list = await prisma.booking.findMany({
    where: { status: "ACTIVE", serviceDate: dayToDate(todayEastern(now)) },
    include: { customer: true, lead: true, team: true },
    orderBy: [{ startMin: "asc" }, { createdAt: "asc" }],
  });
  return list.map((b) => ({
    row: {
      id: b.id,
      name: b.customer?.name ?? b.lead?.name ?? null,
      phone: b.customer?.phone ?? b.lead?.phone ?? null,
      team: b.team?.name ?? null,
      startMin: b.startMin,
      amount: b.amount != null ? Number(b.amount) : null,
    } satisfies BookingRow,
    booking: b,
  }));
}

type Staff = { name: string; phone: string; canCharge: boolean };

async function sendOtw(bookingId: string, minutes: number | undefined, staff: Staff): Promise<string> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { customer: true, lead: true } });
  if (!b) return "That booking is gone.";
  const name = b.customer?.name ?? b.lead?.name ?? null;
  const phone = b.lead?.phone ?? b.customer?.phone ?? null;
  if (!phone) return `${name ?? "This customer"} has no phone number in the CRM.`;
  const m = await sendSms({ leadId: b.leadId, customerId: b.customerId, to: phone, body: otwText(name, minutes), manual: true });
  await prisma.message.update({ where: { id: m.id }, data: { bookingId: b.id } });
  if (m.status === "sent") return `✓ Texted ${name ?? phone}: team is on the way${minutes ? ` (~${minutes} min)` : ""}. (by ${staff.name})`;
  if (m.status === "test") return `✓ (test mode, SMS not connected yet) Would text ${name ?? phone}: "${m.body}"`;
  return `✗ Not sent to ${name ?? phone}: ${m.error ?? m.status}`;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const CONFIRM_MINUTES = 5;
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Step 1 of charging: find the saved card and ask for YES. Nothing is charged here. */
async function prepareCharge(bookingId: string, override: number | undefined, staff: Staff, now: Date): Promise<string> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { customer: true, lead: true } });
  if (!b) return "That booking is gone.";
  const name = b.customer?.name ?? b.lead?.name ?? "this customer";
  if (b.stripePaidAt) return `${name} was already charged ${money(Number(b.stripeAmount ?? 0))} by ${b.stripePaidBy ?? "someone"} on ${when(b.stripePaidAt)}. Not charging again.`;
  const amount = override ?? (b.amount != null ? Number(b.amount) : null);
  if (!amount) return `${name}'s booking has no amount. Send the amount too, e.g. "charge ${name.split(" ")[0].toLowerCase()} 180".`;
  const email = b.customer?.email ?? b.lead?.email ?? null;
  if (!email) return `${name} has no email in the CRM, so I can't find the card in Stripe. Please charge in Launch27.`;
  if (!stripeConfigured()) return `(test mode, Stripe not connected yet) Would charge ${name} ${money(amount)} on the card saved for ${email}.`;
  const card = await findCard(email);
  if (!card) return `No saved card in Stripe for ${name} (${email}). Please charge in Launch27 or SwipeSimple.`;
  const recent = await recentCharges(card.customerId, 36, now);
  const expiresAt = new Date(now.getTime() + CONFIRM_MINUTES * 60e3);
  await prisma.whatsAppPending.upsert({
    where: { phone: staff.phone },
    create: { phone: staff.phone, kind: "confirm", bookingIds: [b.id], amount, expiresAt },
    update: { kind: "confirm", bookingIds: [b.id], amount, minutes: null, expiresAt },
  });
  const warn = recent.length
    ? `\n⚠️ This card was already charged recently: ${recent.map((c) => `${money(c.amount)} on ${when(c.created)}`).join(", ")}. Check Launch27 before saying YES.`
    : "";
  return `Charge ${name} ${money(amount)} on ${card.brand.toUpperCase()} •••• ${card.last4}?${warn}\nReply YES to charge, NO to cancel (expires in ${CONFIRM_MINUTES} min).`;
}

/** Step 2: the staff member said YES. */
async function doCharge(bookingId: string, amount: number, staff: Staff): Promise<string> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { customer: true, lead: true } });
  if (!b) return "That booking is gone.";
  const name = b.customer?.name ?? b.lead?.name ?? "this customer";
  if (b.stripePaidAt) return `${name} was already charged. Not charging again.`;
  const email = b.customer?.email ?? b.lead?.email;
  const card = email ? await findCard(email) : null;
  if (!card) return `No saved card in Stripe for ${name}. Nothing charged.`;
  try {
    const day = b.serviceDate ? b.serviceDate.toISOString().slice(0, 10) : "";
    const pi = await chargeCard(card, amount, { bookingId: b.id, description: `Next Day Cleaning ${day} – ${name}` });
    if (pi.status !== "succeeded") return `✗ Not charged: the bank wants the customer to approve this payment (${pi.status}). Send them an invoice instead.`;
    await prisma.booking.update({ where: { id: b.id }, data: { stripePaymentId: pi.id, stripeAmount: amount, stripePaidAt: new Date(), stripePaidBy: staff.name } });
    return `✓ Charged ${name} ${money(amount)} on ${card.brand.toUpperCase()} •••• ${card.last4}. Please mark the booking paid in Launch27.`;
  } catch (e) {
    if (e instanceof StripeError) return `✗ Card declined / error: ${e.message}. Nothing charged.`;
    throw e;
  }
}

async function run(kind: string, bookingId: string, p: { minutes?: number; amount?: number }, staff: Staff, now: Date) {
  return kind === "otw" ? sendOtw(bookingId, p.minutes, staff) : prepareCharge(bookingId, p.amount, staff, now);
}

/** Answers one message from a staff member. Returns the reply text. */
export async function handleStaffMessage(staff: Staff, text: string, now = new Date()): Promise<string> {
  const cmd = parseCommand(text);
  if (cmd.kind === "help" || cmd.kind === "unknown") return (cmd.kind === "unknown" ? "Sorry, I didn't get that.\n\n" : "") + HELP;

  if (cmd.kind === "pick" || cmd.kind === "yes" || cmd.kind === "no") {
    const found = await prisma.whatsAppPending.findUnique({ where: { phone: staff.phone } });
    const p = found && found.expiresAt >= now ? found : null;
    if (cmd.kind === "no") {
      if (found) await prisma.whatsAppPending.delete({ where: { phone: staff.phone } });
      return p?.kind === "confirm" ? "Cancelled. Nothing was charged." : "OK.";
    }
    if (cmd.kind === "yes") {
      if (!p || p.kind !== "confirm" || p.amount == null) return "Nothing to confirm right now (a charge question expires after 5 minutes).";
      await prisma.whatsAppPending.delete({ where: { phone: staff.phone } });
      if (!staff.canCharge) return "You are not allowed to charge customers.";
      return doCharge(p.bookingIds[0], p.amount, staff);
    }
    if (!p || p.kind === "confirm") return "Nothing to choose right now. Send 'today' or 'help'.";
    const id = p.bookingIds[cmd.n - 1];
    if (!id) return `Please reply with a number from 1 to ${p.bookingIds.length}.`;
    await prisma.whatsAppPending.delete({ where: { phone: staff.phone } });
    return run(p.kind, id, { minutes: p.minutes ?? undefined, amount: p.amount ?? undefined }, staff, now);
  }

  const today = await todaysBookings(now);
  if (cmd.kind === "today") {
    if (!today.length) return "No bookings today.";
    return `Today's bookings (${today.length}):\n` + today.map((x, i) => `${i + 1}. ${describe(x.row)}`).join("\n");
  }

  if (cmd.kind === "charge" && !staff.canCharge) return "You are not allowed to charge customers. Ask the office manager.";
  const found = matchBookings(today.map((x) => x.row), cmd.query);
  if (!found.length) return `No booking today matches "${cmd.query}". Send 'today' to see the list.`;
  const minutes = cmd.kind === "otw" ? cmd.minutes : undefined;
  const amount = cmd.kind === "charge" ? cmd.amount : undefined;
  if (found.length === 1) return run(cmd.kind, found[0].id, { minutes, amount }, staff, now);
  await prisma.whatsAppPending.upsert({
    where: { phone: staff.phone },
    create: { phone: staff.phone, kind: cmd.kind, bookingIds: found.map((r) => r.id), minutes, amount, expiresAt: new Date(now.getTime() + 15 * 60e3) },
    update: { kind: cmd.kind, bookingIds: found.map((r) => r.id), minutes: minutes ?? null, amount: amount ?? null, expiresAt: new Date(now.getTime() + 15 * 60e3) },
  });
  return `Which one? Reply with the number:\n` + found.map((r, i) => `${i + 1}. ${describe(r)}`).join("\n");
}
