import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/messaging";
import { APP_URL, COMPANY } from "@/lib/quoteTemplates";
import { addDays, dateToDay, dayToDate, label, todayEastern } from "@/lib/calendar";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const first = (n: string | null | undefined) => n?.trim().split(/\s+/)[0] || "there";

/** The "How was your cleaning?" email. Pure, so it can be unit-tested. */
export function ratingEmail(o: { name: string | null; teamName: string | null; date: string | null; link: string }) {
  const when = o.date ? ` on ${label(o.date, { weekday: "long", month: "long", day: "numeric" })}` : "";
  const subject = `How was your cleaning${when}?`;
  const star = (n: number) =>
    `<a href="${esc(o.link)}?stars=${n}" style="font-size:34px;color:#f5a623;text-decoration:none;padding:0 2px" title="${n} star${n > 1 ? "s" : ""}">★</a>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:560px">
<p>Hi ${esc(first(o.name))},</p>
<p>Thank you for choosing ${COMPANY.name}! How did ${o.teamName ? `our team (${esc(o.teamName)})` : "we"} do${esc(when)}?</p>
<p style="margin:18px 0">${[1, 2, 3, 4, 5].map(star).join("")}</p>
<p>Tap a star to rate us. It takes 10 seconds and helps our cleaners a lot.</p>
<p>If anything wasn't right, reply to this email or call ${esc(COMPANY.phone)} and we will make it right.</p>
<p>${COMPANY.name}</p>
</div>`;
  const text = [
    `Hi ${first(o.name)},`,
    "",
    `Thank you for choosing ${COMPANY.name}! How did we do${when}?`,
    `Rate your cleaning (1-5 stars): ${o.link}`,
    "",
    `If anything wasn't right, reply to this email or call ${COMPANY.phone}.`,
    "",
    COMPANY.name,
  ].join("\n");
  return { subject, html, text };
}

/** Send the rating email for one booking, once. Returns true if an email was sent (or logged in test mode). */
export async function requestRating(bookingId: string): Promise<boolean> {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { lead: true, customer: true, team: true } });
  if (!b || b.ratingRequestedAt || b.rating != null || b.status === "CANCELLED") return false;
  const who = b.customer ?? b.lead;
  const email = b.customer?.email ?? b.lead?.email;
  if (!email || /noemail/i.test(email)) return false;
  const token = b.ratingToken ?? randomBytes(12).toString("base64url");
  // Claim it first so two runs never send twice.
  const claimed = await prisma.booking.updateMany({ where: { id: b.id, ratingRequestedAt: null }, data: { ratingRequestedAt: new Date(), ratingToken: token } });
  if (claimed.count === 0) return false;
  const m = ratingEmail({ name: who?.name ?? null, teamName: b.team?.name ?? null, date: b.serviceDate ? dateToDay(b.serviceDate) : null, link: `${APP_URL}/r/${token}` });
  await sendEmail({ leadId: b.leadId, bookingId: b.id, to: email, ...m });
  return true;
}

/**
 * Hourly job: rating emails for cleanings that ended at least an hour ago (today or yesterday),
 * sent only 9am–8pm Eastern. Bookings marked completed get theirs right away (see completeBooking).
 */
export async function sendDueRatingRequests(now = new Date()): Promise<number> {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
  if (hour < 9 || hour >= 20) return 0;
  const today = todayEastern(now);
  const minutesNow = hour * 60 + Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", minute: "numeric" }).format(now));
  const due = await prisma.booking.findMany({
    where: {
      status: { in: ["ACTIVE", "COMPLETED"] },
      ratingRequestedAt: null,
      rating: null,
      // Existing customers' Launch27 bookings: Launch27 sends its own feedback email.
      OR: [{ createdBy: null }, { createdBy: { not: "launch27" } }],
      serviceDate: { gte: dayToDate(addDays(today, -1)), lte: dayToDate(today) },
    },
    select: { id: true, serviceDate: true, startMin: true, durationMin: true },
  });
  let sent = 0;
  for (const b of due) {
    const end = (b.startMin ?? 9 * 60) + (b.durationMin ?? 180);
    const isToday = dateToDay(b.serviceDate!) === today;
    if (isToday && end + 60 > minutesNow) continue; // not finished (+1 hour) yet
    if (await requestRating(b.id)) sent++;
  }
  return sent;
}
