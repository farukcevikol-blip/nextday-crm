import { SELF_BOOKING, ensureSelfBooking } from "./selfBooking";
import { prisma } from "./db";
import { scrubPayload } from "./scrub";
import { normalizeLaunch27Body, parseLaunch27Event } from "./launch27";
import { ingestLaunch27Event } from "./ingest";
import { applyLaunch27Status, scheduleFields, syncLaunch27Booking } from "./launch27Schedule";
import { addDays, todayEastern } from "./calendar";
import { EXISTING_GAP_MS, RETURNING_AFTER_MS } from "./leadStatus";

/**
 * Launch27 → CRM without Zapier: the CRM signs in to Launch27's own API (Automaid API,
 * /v1/docs) as an office-staff user and reads the bookings every 15 minutes.
 * Each change is turned into the same record the Zapier webhooks used to send, so the
 * dashboard, scheduler and lead logic work exactly as before.
 *
 * Env: LAUNCH27_EMAIL, LAUNCH27_PASSWORD (a Launch27 staff login without 2FA),
 * optional LAUNCH27_SUBDOMAIN (default nextdaycleaning), LAUNCH27_SYNC_SINCE (ISO time;
 * bookings created before it are never counted as new; default: when Zapier stopped).
 */
type Obj = Record<string, any>;

const SUBDOMAIN = () => process.env.LAUNCH27_SUBDOMAIN || "nextdaycleaning";
const BASE = () => `https://${SUBDOMAIN()}.launch27.com/v1`;
// Zapier's task limit stopped the webhooks on Dec 19, 2026 at 9:50 AM New York time.
const SINCE = () => new Date(process.env.LAUNCH27_SYNC_SINCE || "2026-12-19T14:45:00Z");

export const launch27ApiConfigured = () => !!(process.env.LAUNCH27_EMAIL && process.env.LAUNCH27_PASSWORD);

async function login(): Promise<string> {
  const r = await fetch(`${BASE()}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: process.env.LAUNCH27_EMAIL, password: process.env.LAUNCH27_PASSWORD }),
  });
  const j = (await r.json().catch(() => ({}))) as Obj;
  if (!r.ok || !j.bearer) throw new Error(`Launch27 sign-in failed (${r.status}): ${String(j.error ?? "").slice(0, 120)}`);
  return j.bearer;
}

async function listBookings(token: string, params: Record<string, string>): Promise<Obj[]> {
  const out: Obj[] = [];
  for (let offset = 0; offset < 20000; offset += 100) {
    const q = new URLSearchParams({ ...params, limit: "100", offset: String(offset), sort: "asc" });
    const r = await fetch(`${BASE()}/staff/bookings?${q}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (!r.ok) throw new Error(`Launch27 bookings ${r.status}`);
    const page = (await r.json()) as Obj[] | Obj;
    const list = Array.isArray(page) ? page : ((page.items ?? page.data ?? page.bookings ?? []) as Obj[]);
    out.push(...list);
    if (list.length < 100) break;
  }
  return out;
}

const NY = "America/New_York";
function nyParts(iso: string) {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-CA", { timeZone: NY }); // YYYY-MM-DD
  const [h, m] = d.toLocaleTimeString("en-GB", { timeZone: NY, hour12: false, hour: "2-digit", minute: "2-digit" }).split(":").map(Number);
  return { date, min: (h % 24) * 60 + m };
}
const clock = (min: number) => {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
};
const money = (v: unknown) => (v === null || v === undefined || v === "" ? undefined : String(v));

/** One Launch27 API booking as the webhook record Zapier used to send (pure). */
export function apiBookingToRaw(b: Obj): Obj {
  const { date, min } = nyParts(b.service_date);
  const win = Number(b.arrival_window) || 0;
  const dur = Number(b.duration) || 0;
  const svc = (b.services ?? [])[0] ?? {};
  const category = (svc.tags_info ?? []).find((t: Obj) => t.type === "service_category")?.name;
  const s = b.summary ?? {};
  return {
    id: String(b.id),
    first_name: b.user?.first_name ?? undefined,
    last_name: b.user?.last_name ?? undefined,
    name: b.user?.name ?? undefined,
    email: b.user?.email ?? undefined,
    phone: b.phone ?? undefined,
    service_date: date,
    service_time: win > 0 ? `${clock(min)} - ${clock(min + win)}` : clock(min),
    time_estimate: dur > 0 ? `${Math.floor(dur / 60)} hours ${dur % 60} minutes` : undefined,
    assigned_teams: (b.teams ?? []).map((t: Obj) => t.title).filter(Boolean).join(", ") || undefined,
    address: b.address?.street ?? undefined,
    city: b.address?.city ?? undefined,
    state: b.address?.state ?? undefined,
    zip: b.address?.zip ?? undefined,
    frequency: b.frequency?.name ?? undefined,
    service: svc.name ?? undefined,
    service_type: category ?? undefined,
    service_price: money(s.services),
    extras_price: money(s.extras),
    discount_amount: money(s.discount),
    adjustment: money(s.adjustment),
    tip: money(s.tip),
    final_price: money(s.total),
    payment_method: b.payment_method_info?.code ?? undefined,
    // The customer's own login = booked online by themselves. Nobody = Launch27 made the next visit of a plan.
    created_by: b.created_by?.role === "Customer" ? SELF_BOOKING : (b.created_by?.name ?? undefined),
    auto_visit: b.created_by ? undefined : "true",
    is_new_customer: b.user?.is_new_customer === true ? "true" : "false",
    created_at: b.created_at ?? undefined,
    user_id: b.user?.id != null ? String(b.user.id) : undefined,
    staff_notes: typeof b.staff_notes === "string" && b.staff_notes.trim() ? b.staff_notes : undefined,
    customer_notes: typeof b.customer_notes === "string" && b.customer_notes.trim() ? b.customer_notes : undefined,
    via: "launch27_api",
  };
}

/**
 * Launch27's API turns is_new_customer off as soon as the booking exists, so it cannot be
 * used. A customer is new when their Launch27 account was made with this booking (up to
 * 14 days before it, e.g. after a quote). Recurring customers have much older accounts.
 */
const NEW_WINDOW_MS = 14 * 864e5;
/** The 12-month rule applies to bookings made from Dec 29, 2026 (New York) on. */
const RETURNING_SINCE = new Date("2026-12-29T05:00:00Z");
async function customerCreatedAt(token: string, userId: string, cache: Map<string, Date | null>) {
  if (cache.has(userId)) return cache.get(userId)!;
  let at: Date | null = null;
  try {
    const r = await fetch(`${BASE()}/staff/customers/${encodeURIComponent(userId)}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (r.ok) {
      const j = (await r.json()) as Obj;
      const d = j.created_at ? new Date(j.created_at) : null;
      at = d && !Number.isNaN(d.getTime()) ? d : null;
    }
  } catch {
    at = null;
  }
  cache.set(userId, at);
  return at;
}
export const newCustomerByDates = (customerCreated: Date | null, bookingMade: Date) =>
  !!customerCreated && customerCreated.getTime() >= bookingMade.getTime() - NEW_WINDOW_MS;
async function isNewCustomer(token: string, userId: unknown, bookingMade: Date, cache: Map<string, Date | null>) {
  if (userId == null || userId === "") return false;
  if (newCustomerByDates(await customerCreatedAt(token, String(userId), cache), bookingMade)) return true;
  // Back after 12 months: counted like a new customer, so their lead becomes Booked. Older bookings keep their numbers.
  if (bookingMade < RETURNING_SINCE) return false;
  try {
    const visits = await listBookings(token, { customers: String(userId), options: "exclude_forecasted" });
    return customerStatus(visits, bookingMade) === "returning";
  } catch (e) {
    console.error("launch27 returning customer check", e);
    return false;
  }
}

/**
 * One-time repair of the first direct read (Dec 22, 2026): it stamped "booked on" with the
 * read time, used Launch27's always-false is_new_customer, and linked existing customers'
 * bookings to leads. Fixes the logged records, the bookings' dates and those lead links.
 */
export async function repairLaunch27Backfill(opts: { flagsOnly?: boolean } = {}) {
  const token = await login();
  const cache = new Map<string, Date | null>();
  const readAt = new Date("2026-12-22T17:00:00Z");
  const out = { flags: 0, dates: 0, unlinked: 0, bookedDates: 0 };
  // 1. Correct is_new_customer on the records the direct read logged.
  const today = todayEastern();
  const window = { from: addDays(today, -40), to: addDays(today, 120) };
  const [active, cancelled] = await Promise.all([
    listBookings(token, { ...window, options: "exclude_forecasted" }),
    listBookings(token, { ...window, filter: "cancelled" }),
  ]);
  const byId = new Map(active.concat(cancelled).map((x) => [String(x.id), x]));
  const events = await prisma.webhookEvent.findMany({ where: { source: "launch27", event: "booking_created", body: { path: ["via"], equals: "launch27_api" } } });
  const made = new Map<string, { at: Date; isNew: boolean }>();
  for (const w of events) {
    const b = { ...((w.body ?? {}) as Obj) };
    const isNew = await isNewCustomer(token, b.user_id, w.createdAt, cache);
    made.set(String(b.id), { at: w.createdAt, isNew });
    const src = byId.get(String(b.id));
    const repeat = !isNew && !!src && isRepeatVisit(src, active, cancelled);
    if (String(b.is_new_customer) !== String(isNew) || (b.repeat_visit === "true") !== repeat) {
      b.is_new_customer = String(isNew);
      if (repeat) b.repeat_visit = "true";
      else delete b.repeat_visit;
      await prisma.webhookEvent.update({ where: { id: w.id }, data: { body: b } });
      out.flags++;
    }
  }
  if (opts.flagsOnly) return out;
  // 2. Bookings the read created: booked on = Launch27 created time; existing customers off the leads.
  const bookings = await prisma.booking.findMany({ where: { launch27Id: { not: null }, createdAt: { gte: readAt } } });
  for (const bk of bookings) {
    const m = made.get(bk.launch27Id!);
    if (!m) continue;
    await prisma.booking.update({ where: { id: bk.id }, data: { createdAt: m.at, ...(bk.leadId && !m.isNew ? { leadId: null } : {}) } });
    out.dates++;
    if (bk.leadId && !m.isNew) {
      out.unlinked++;
      const others = await prisma.booking.count({ where: { leadId: bk.leadId, status: { not: "CANCELLED" } } });
      if (others === 0) await prisma.lead.update({ where: { id: bk.leadId }, data: { status: "NEW", bookedAt: null } });
    }
  }
  // 3. Leads marked Booked by the read: booked on = their booking's real time.
  const leads = await prisma.lead.findMany({ where: { bookedAt: { gte: readAt } }, include: { bookings: { orderBy: { createdAt: "asc" }, take: 1 } } });
  for (const l of leads) {
    const first = l.bookings[0];
    if (first && first.createdAt < readAt) {
      await prisma.lead.update({ where: { id: l.id }, data: { bookedAt: first.createdAt } });
      out.bookedDates++;
    }
  }
  return out;
}

/**
 * Not a real new booking of an existing customer (pure):
 * - another visit of a recurring plan the customer already has (staff often re-create the next
 *   weekly visit by hand, e.g. Tina Hochberg's Dec 29 visit), or
 * - a date change: the customer has a cancelled booking within 14 days of this service date.
 */
export function isRepeatVisit(b: Obj, active: Obj[], cancelled: Obj[]): boolean {
  const uid = b.user?.id;
  if (uid == null) return false;
  const day = (x: Obj) => new Date(x.service_date).getTime();
  const made = (x: Obj) => new Date(x.created_at ?? 0).getTime();
  const freq = String(b.frequency?.name ?? "");
  const recurring = !!freq && !/one\s*time/i.test(freq);
  if (recurring && active.some((x) => x.id !== b.id && x.user?.id === uid && x.frequency?.name === freq && made(x) < made(b) && Math.abs(day(x) - day(b)) <= 40 * 864e5))
    return true;
  return cancelled.some((x) => x.id !== b.id && x.user?.id === uid && made(x) < made(b) && Math.abs(day(x) - day(b)) <= 14 * 864e5);
}

const DAY = 864e5;
const isRecurringFreq = (f: unknown) => !!String(f ?? "").trim() && !/one[\s-]*time/i.test(String(f));

/**
 * Did this customer already have a recurring plan (weekly, biweekly, every 3 weeks, monthly…) when
 * the booking was made? Then a changed visit, a new frequency or an extra one-time cleaning is not
 * counted as an existing-customer booking (user rule, Dec 29, 2026). Pure.
 * `visits`: the customer's Launch27 bookings around that time, forecasted ones included. Launch27
 * gives forecasted visits the created time "0001-01-01", so when their plan started is not known.
 */
export function hadRecurringPlan(b: { id: string; userId: string; frequency?: string | null; made: Date }, visits: Obj[]): boolean {
  const madeAt = b.made.getTime();
  const plan = visits.filter((x) => String(x.user?.id ?? "") === b.userId && String(x.id ?? "") !== b.id && isRecurringFreq(x.frequency?.name));
  const made = (x: Obj) => new Date(x.created_at ?? 0).getTime();
  const real = plan.filter((x) => made(x) > Date.UTC(2000, 0, 1));
  // Visits of one plan are made at the same second, so a new plan does not count against itself.
  if (real.some((x) => made(x) < madeAt - 60_000 && new Date(x.service_date).getTime() >= madeAt - 45 * DAY)) return true;
  // Forecasted visits that follow from this booking itself are its own plan.
  const forecast = plan.filter((x) => !real.includes(x) && String(x.forecasted_from_booking?.id ?? "") !== b.id);
  // A new plan's own forecasted visits have its frequency; another frequency is an older plan.
  if (isRecurringFreq(b.frequency)) return forecast.some((x) => x.frequency.name !== b.frequency);
  // A changed visit can split the plan: the rest is made again at the same time as the one-time visit.
  // Then an older visit (up to 100 days back) shows that the plan was there before.
  const day = (x: Obj) => new Date(x.service_date).getTime();
  if (real.some((x) => made(x) < madeAt - 60_000 && day(x) >= madeAt - 100 * DAY) && plan.some((x) => day(x) >= madeAt)) return true;
  // One-time booking: the forecast is an older plan, unless staff made the plan after this booking.
  const planCameLater = real.some((x) => made(x) >= madeAt - 60_000 && !/^system$/i.test(String(x.created_by?.name ?? "")));
  return forecast.length > 0 && !planCameLater;
}

/** One customer's bookings from 100 days before `made` to 120 days after it, forecasted ones included. */
async function customerVisits(token: string, userId: string, made: Date): Promise<Obj[]> {
  const day = made.toLocaleDateString("en-CA", { timeZone: NY });
  return listBookings(token, { from: addDays(day, -100), to: addDays(day, 120), customers: userId });
}

/**
 * Look once at each logged booking of an existing customer and flag the ones whose customer already
 * had a recurring plan. Runs after every read, so bookings logged before this rule are fixed too.
 */
async function flagRecurringCustomers(token: string, late: () => boolean) {
  const events = await prisma.webhookEvent.findMany({
    where: { source: "launch27", event: "booking_created", createdAt: { gte: new Date(Date.now() - 45 * DAY) }, body: { path: ["via"], equals: "launch27_api" } },
    orderBy: { createdAt: "desc" },
  });
  let flagged = 0;
  for (const w of events) {
    if (late()) break;
    const b = (w.body ?? {}) as Obj;
    if (b.plan_checked === "2" || b.recurring_customer === "true" || b.is_new_customer === "true" || !b.user_id) continue;
    try {
      const had = hadRecurringPlan({ id: String(b.id), userId: String(b.user_id), frequency: b.frequency, made: w.createdAt }, await customerVisits(token, String(b.user_id), w.createdAt));
      await prisma.webhookEvent.update({ where: { id: w.id }, data: { body: { ...b, plan_checked: "2", ...(had ? { recurring_customer: "true" } : {}) } } });
      if (had) flagged++;
    } catch (e) {
      console.error("launch27 recurring plan check", e); // tried again at the next read
      break;
    }
  }
  return flagged;
}

/** Booking ids already logged per event (from the webhook log, Zapier's and ours). */
async function loggedIds(event: string, since: Date) {
  const rows = await prisma.webhookEvent.findMany({ where: { source: "launch27", event, createdAt: { gte: since } }, select: { body: true } });
  const ids = new Set<string>(), series = new Set<string>();
  for (const r of rows) {
    const b = (r.body ?? {}) as Obj;
    if (b.id) ids.add(String(b.id));
    if (b.user_id && b.created_at) series.add(seriesKey(b.user_id, b.created_at));
  }
  return Object.assign(ids, { series });
}

/** A recurring booking's visits share the customer and the moment they were made. */
const seriesKey = (userId: unknown, createdAt: unknown) => `${userId}|${String(createdAt).slice(0, 19)}`;

async function log(event: string, raw: Obj, at?: Date) {
  await prisma.webhookEvent.create({ data: { source: "launch27", event, body: scrubPayload(raw) as object, ...(at ? { createdAt: at } : {}) } });
}

async function handle(event: "booking_created" | "booking_cancelled" | "booking_completed", raw: Obj) {
  const p = parseLaunch27Event(normalizeLaunch27Body(raw, event));
  if (!p.ok) return;
  const made = raw.created_at ? new Date(raw.created_at) : null;
  await ingestLaunch27Event(p.event, made && !Number.isNaN(made.getTime()) ? made : undefined);
  if (event === "booking_created") await syncLaunch27Booking(raw);
  else await applyLaunch27Status(event, p.event.id);
}

/**
 * Read Launch27 and apply what changed: new bookings, team / date / time changes,
 * cancellations and completions. Safe to run again: everything is matched by Launch27 id.
 */
export async function syncLaunch27FromApi(opts: { deadlineMs?: number } = {}) {
  const started = Date.now();
  const late = () => opts.deadlineMs != null && Date.now() - started > opts.deadlineMs;
  await ensureSelfBooking();
  const token = await login();
  const today = todayEastern();
  const window = { from: addDays(today, -3), to: addDays(today, 120) };
  const [active, cancelled] = await Promise.all([
    listBookings(token, { ...window, options: "exclude_forecasted" }),
    listBookings(token, { ...window, filter: "cancelled" }),
  ]);
  const since = SINCE();
  const logSince = new Date(Date.now() - 150 * 864e5);
  const [created, cancels, completes] = await Promise.all([
    loggedIds("booking_created", logSince),
    loggedIds("booking_cancelled", logSince),
    loggedIds("booking_completed", logSince),
  ]);
  const newCache = new Map<string, Date | null>();
  const counts = { checked: active.length + cancelled.length, created: 0, updated: 0, cancelled: 0, completed: 0, recurringCustomers: 0 };

  for (const b of active) {
    if (late()) break;
    const raw = apiBookingToRaw(b);
    const id = raw.id as string;
    const madeAt = b.created_at ? new Date(b.created_at) : null;
    // "System" = Launch27 making the next visits of a recurring booking itself.
    if (/^system$/i.test(String(raw.created_by ?? ""))) continue;
    if (!created.has(id)) {
      // Only bookings made after the sync start count as new (older ones were sent by Zapier or are history).
      if (!madeAt || madeAt < since) continue;
      // A new recurring booking arrives as several visits made at once: only the first one is the booking.
      const key = raw.user_id ? seriesKey(raw.user_id, raw.created_at) : null;
      if (key && created.series.has(key)) continue;
      if (key) created.series.add(key);
      // A visit Launch27 made by itself is on the scheduler, but it is nobody's new booking.
      raw.is_new_customer = !raw.auto_visit && (await isNewCustomer(token, raw.user_id, madeAt, newCache)) ? "true" : "false";
      if (raw.auto_visit || (raw.is_new_customer === "false" && isRepeatVisit(b, active, cancelled))) raw.repeat_visit = "true";
      await log("booking_created", raw, madeAt);
      await handle("booking_created", raw);
      created.add(id);
      counts.created++;
    } else {
      // Team, date or time changed in Launch27?
      const crm = await prisma.booking.findUnique({ where: { launch27Id: id }, include: { team: { select: { name: true } } } });
      if (crm && crm.status !== "CANCELLED") {
        const f = scheduleFields(raw);
        const team = String(raw.assigned_teams ?? "").split(",")[0]?.trim() || null;
        const changed =
          (f.serviceDate && crm.serviceDate?.getTime() !== f.serviceDate.getTime()) ||
          (f.startMin != null && crm.startMin !== f.startMin) ||
          (f.durationMin != null && crm.durationMin !== f.durationMin) ||
          (team && crm.team?.name.toLowerCase() !== team.toLowerCase()) ||
          (f.notes != null && crm.notes !== f.notes) ||
          (f.customerNotes != null && crm.customerNotes !== f.customerNotes);
        if (changed) {
          await syncLaunch27Booking(raw, { updateOnly: true });
          counts.updated++;
        }
      }
    }
    if (b.completed === true && !completes.has(id) && created.has(id)) {
      await log("booking_completed", raw);
      await handle("booking_completed", raw);
      completes.add(id);
      counts.completed++;
    }
  }
  for (const b of cancelled) {
    if (late()) break;
    const raw = apiBookingToRaw(b);
    const id = raw.id as string;
    if (!created.has(id) || cancels.has(id)) continue;
    await log("booking_cancelled", raw);
    await handle("booking_cancelled", raw);
    cancels.add(id);
    counts.cancelled++;
  }
  counts.recurringCustomers = await flagRecurringCustomers(token, late);
  return counts;
}

export const launch27Login = () => login();

/** +17032269171 → "(703) 226-9171", the form Launch27's booking search matches (pure). */
export function launch27PhoneQuery(e164: string | null | undefined): string | null {
  const d = String(e164 ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null;
}

export type CustomerStatus = "none" | "returning" | "current";

/**
 * Was this person a customer when they got in touch at `before`? Only bookings made EXISTING_GAP_MS
 * or more before it count. "returning": the last cleaning was over 12 months ago, so they are a lead
 * again. Pure.
 */
export function customerStatus(bookings: Obj[], before: Date): CustomerStatus {
  const old = bookings.filter((b) => {
    const made = b.created_at ? new Date(b.created_at).getTime() : NaN;
    // Launch27's forecasted visits of a recurring booking carry created_at "0001-01-01": not a real time.
    if (Number.isNaN(made) || made < Date.UTC(2000, 0, 1)) return false;
    return made <= before.getTime() - EXISTING_GAP_MS;
  });
  if (old.length === 0) return "none";
  const recent = old.some((b) => {
    const day = new Date(b.service_date ?? b.created_at).getTime();
    return Number.isNaN(day) || day >= before.getTime() - RETURNING_AFTER_MS;
  });
  return recent ? "current" : "returning";
}

async function searchBookings(token: string, query: string): Promise<Obj[]> {
  const q = new URLSearchParams({ query, limit: "100", options: "exclude_forecasted" });
  const r = await fetch(`${BASE()}/staff/bookings?${q}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (!r.ok) throw new Error(`Launch27 search ${r.status}`);
  const page = (await r.json()) as Obj[] | Obj;
  return Array.isArray(page) ? page : ((page.items ?? page.data ?? page.bookings ?? []) as Obj[]);
}

/** Did the person with this phone / email already have a recurring plan in Launch27 at `at`? */
export async function launch27RecurringClient(token: string, who: { phone?: string | null; email?: string | null }, at: Date) {
  const phone = launch27PhoneQuery(who.phone);
  const email = who.email?.trim().toLowerCase();
  const users = new Set<string>();
  for (const query of [phone, phone?.replace(/\D/g, ""), email?.includes("@") ? email : null]) {
    if (!query) continue;
    for (const b of await searchBookings(token, query)) {
      // The search also finds a number written in someone else's booking notes: that is not this person.
      const same = (phone && launch27PhoneQuery(b.phone) === phone) || (email && String(b.user?.email ?? "").toLowerCase() === email);
      if (same && b.user?.id != null) users.add(String(b.user.id));
    }
  }
  for (const userId of users) if (hadRecurringPlan({ id: "", userId, made: at }, await customerVisits(token, userId, at))) return true;
  return false;
}

/** Launch27 bookings of this phone / email, looked at together: is this a customer, a returning one, or neither? */
export async function launch27CustomerStatus(token: string, who: { phone?: string | null; email?: string | null }, before: Date): Promise<CustomerStatus> {
  const phone = launch27PhoneQuery(who.phone);
  const email = who.email?.trim();
  let status: CustomerStatus = "none";
  // Some customers' numbers are saved in Launch27 as plain digits (7038610823), which the "(703) …" form does not find.
  for (const query of [phone, phone?.replace(/\D/g, ""), email?.includes("@") ? email : null]) {
    if (!query) continue;
    const s = customerStatus(await searchBookings(token, query), before); // newest visits first
    if (s === "current") return s;
    if (s === "returning") status = s;
  }
  return status;
}
