import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { currentUser } from "@/lib/currentUser";
import { rateBooking } from "@/lib/bookings";
import { BookingForm } from "@/components/BookingForm";
import { bookingDefaults } from "@/lib/bookingDefaults";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { addDays, todayEastern } from "@/lib/calendar";
import { forecastDates, frequencyWeeks } from "@/lib/recurring";
import { qbConnection } from "@/lib/quickbooks";
import { refreshBookingInvoice, resendBookingInvoice, sendBookingInvoice } from "@/lib/invoiceActions";

export const dynamic = "force-dynamic";

const money = (v: unknown) => (v == null ? "–" : `$${Number(v).toFixed(2)}`);

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invoice?: string; invoiceError?: string; saved?: string }> }) {
  const isAgent = (await currentUser())?.role === "AGENT";
  const { id } = await params;
  const sp = await searchParams;
  const b = await prisma.booking.findUnique({ where: { id }, include: { lead: true, customer: true, agent: true, team: true } });
  if (!b) notFound();
  const qb = await qbConnection();
  const billEmail = b.customer?.email ?? b.lead?.email ?? "";
  const who = b.lead ?? b.customer;
  const day = b.serviceDate ? dateToDay(b.serviceDate) : null;
  const repeatWeeks = frequencyWeeks(b.frequency);
  const [teams, agents] = await Promise.all([
    prisma.team.findMany({ where: { OR: [{ active: true }, { id: { in: [b.teamId, b.requestedTeamId].filter((x): x is string => !!x) } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    prisma.agent.findMany({ where: { OR: [{ active: true }, ...(b.agentId ? [{ id: b.agentId }] : [])] }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const contact = b.customer ?? b.lead;
  const when = [
    day ? label(day, { month: "long", day: "numeric", year: "numeric" }) : null,
    b.startMin != null ? `${minutesLabel(b.startMin)}${b.durationMin ? ` - ${minutesLabel(b.startMin + b.durationMin)}` : ""}` : null,
    who?.name ?? null,
  ].filter(Boolean);
  const isNew = !!b.leadId;
  return (
    <>
      <h1 className="bk-head">
        Booking <small>/ {when.join(" / ")}</small>{" "}
        {isNew && <span className="badge BOOKED">new customer</span>}{" "}
        {b.status === "CANCELLED" && <span className="badge LOST">Cancelled{b.cancelFee != null ? ` · ${money(b.cancelFee)} fee` : ""}</span>}
        {b.status === "COMPLETED" && <span className="badge BOOKED">Completed</span>}
      </h1>
      {b.customerId && <p style={{ marginTop: -10 }}><a href={`/customers/${b.customerId}`}>Open customer page →</a></p>}
      {sp.saved && <p className="ok-s">✓ Changes saved.</p>}
      {b.launch27Id && (
        <p className="bk-note">
          This booking came from Launch27. Saving here changes the CRM only, not Launch27. If the booking is changed in Launch27 later, Launch27&apos;s date, time, team and prices replace these.
        </p>
      )}
      {repeatWeeks && b.status !== "CANCELLED" && day && (
        <p className="muted-s" style={{ marginTop: -8 }}>
          Repeats until the service is cancelled. Next visits: {forecastDates(day, repeatWeeks, todayEastern(), addDays(todayEastern(), repeatWeeks * 7 * 4)).slice(0, 4).map((d) => label(d, { month: "short", day: "numeric" })).join(", ")}
        </p>
      )}
      <BookingForm
        key={b.updatedAt.toISOString()}
        d={bookingDefaults(b, contact ?? null)}
        teams={teams}
        agents={agents}
        edit={{ id: b.id, status: b.status, recurring: !!repeatWeeks, updatedAt: b.updatedAt.toISOString() }}
      >
          {day && <a href={`/scheduler?view=day&date=${day}`} className="bk-btn back">Open scheduler</a>}
          {b.quoteId && <a href={`/quotes/${b.quoteId}`} className="bk-btn back">Open quote</a>}
          <div className="card invoice-card" style={{ margin: 0 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Invoice (QuickBooks)</div>
            {sp.invoice === "sent" && <p className="ok-s">✓ Invoice emailed to the customer.</p>}
            {sp.invoice === "resent" && <p className="ok-s">✓ Invoice sent again.</p>}
            {sp.invoiceError && <p style={{ color: "var(--danger)", fontSize: 13 }}>⚠️ {sp.invoiceError}</p>}
            {b.qbInvoiceId ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span>Invoice #{b.qbInvoiceNumber ?? b.qbInvoiceId}</span>
                  {b.qbPaidAt ? <span className="badge BOOKED">Paid</span> : <span className="badge QUOTED">Unpaid</span>}
                </div>
                <div className="muted-s" style={{ margin: "6px 0" }}>
                  Total {money(b.qbInvoiceTotal)} · Balance {money(b.qbInvoiceBalance)}
                  {b.qbInvoiceSentAt && <> · sent {b.qbInvoiceSentAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}</>}
                  {b.qbPaidAt && <> · paid {b.qbPaidAt.toLocaleDateString("en-US", { timeZone: "America/New_York" })}</>}
                </div>
                {b.qbInvoiceLink && <a href={b.qbInvoiceLink} target="_blank" rel="noreferrer">Open customer payment page ↗</a>}
                {!b.qbPaidAt && (
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <form action={refreshBookingInvoice}><input type="hidden" name="id" value={b.id} /><button>Check payment</button></form>
                    <form action={resendBookingInvoice}><input type="hidden" name="id" value={b.id} /><button>Send again</button></form>
                  </div>
                )}
              </>
            ) : !qb ? (
              <p className="muted-s">{isAgent ? "Ask the office to connect QuickBooks" : <a href="/settings/quickbooks">Connect QuickBooks</a>} to send an invoice for this booking.</p>
            ) : b.status === "CANCELLED" && b.cancelFee == null ? (
              <p className="muted-s">Booking is cancelled.</p>
            ) : (
              <form action={sendBookingInvoice}>
                <input type="hidden" name="id" value={b.id} />
                <label className="muted-s">Amount<input name="amount" inputMode="decimal" defaultValue={b.status === "CANCELLED" && b.cancelFee != null ? Number(b.cancelFee).toFixed(2) : b.amount != null ? Number(b.amount).toFixed(2) : ""} required style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <label className="muted-s">Customer email<input name="email" type="email" defaultValue={billEmail} required style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <button className="bk-btn" style={{ width: "100%", marginTop: 8 }}>Send invoice</button>
                <p className="muted-s" style={{ marginTop: 6 }}>QuickBooks emails it with a Pay now link.</p>
              </form>
            )}
          </div>
          {b.status !== "CANCELLED" && (
            <form action={rateBooking} className="card" style={{ margin: 0 }}>
              <input type="hidden" name="id" value={b.id} />
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Customer rating {b.rating ? <span className="stars">{"★".repeat(b.rating)}{"☆".repeat(5 - b.rating)}</span> : null}</div>
              <div className="star-pick">
                {[5, 4, 3, 2, 1].map((n) => (
                  <label key={n} title={`${n} star${n > 1 ? "s" : ""}`}>
                    <input type="radio" name="rating" value={n} defaultChecked={b.rating === n} required />★
                  </label>
                ))}
              </div>
              <textarea name="ratingComment" rows={2} placeholder="Customer feedback (optional)" defaultValue={b.ratingComment ?? ""} style={{ width: "100%", boxSizing: "border-box", marginTop: 8 }} />
              <button style={{ marginTop: 8, width: "100%" }}>Save rating</button>
            </form>
          )}
      </BookingForm>
    </>
  );
}
