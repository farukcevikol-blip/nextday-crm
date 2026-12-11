import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { cancelBooking, completeBooking, rateBooking } from "@/lib/bookings";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { addDays, todayEastern } from "@/lib/calendar";
import { forecastDates, frequencyWeeks } from "@/lib/recurring";
import { qbConnection } from "@/lib/quickbooks";
import { refreshBookingInvoice, resendBookingInvoice, sendBookingInvoice } from "@/lib/invoiceActions";

export const dynamic = "force-dynamic";

const money = (v: unknown) => (v == null ? "–" : `$${Number(v).toFixed(2)}`);

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invoice?: string; invoiceError?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const b = await prisma.booking.findUnique({ where: { id }, include: { lead: true, customer: true, agent: true, team: true } });
  if (!b) notFound();
  const qb = await qbConnection();
  const billEmail = b.customer?.email ?? b.lead?.email ?? "";
  const who = b.lead ?? b.customer;
  const requested = b.requestedTeamId ? await prisma.team.findUnique({ where: { id: b.requestedTeamId } }) : null;
  const day = b.serviceDate ? dateToDay(b.serviceDate) : null;
  const repeatWeeks = frequencyWeeks(b.frequency);
  const rows: [string, React.ReactNode][] = [
    ["Customer", <>{b.customerId ? <a href={`/customers/${b.customerId}`}>{who?.name ?? "–"}</a> : who?.name ?? "–"}<br />{who?.phone ? formatPhone(who.phone) : ""} {who?.email ?? ""}</>],
    ["Address", [b.address, b.city, [b.state, b.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"],
    ["When", day ? `${label(day, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}${b.startMin != null ? `, ${minutesLabel(b.startMin)}${b.durationMin ? ` – ${minutesLabel(b.startMin + b.durationMin)}` : ""}` : ""}` : "–"],
    ["Frequency", <>{b.frequency ?? "–"}{repeatWeeks && b.status !== "CANCELLED" && day ? <><br /><small>Repeats until the service is cancelled. Next visits: {forecastDates(day, repeatWeeks, todayEastern(), addDays(todayEastern(), repeatWeeks * 7 * 4)).slice(0, 4).map((d) => label(d, { month: "short", day: "numeric" })).join(", ")}</small></> : null}</>],
    ["Service", [b.serviceType, b.package].filter(Boolean).join(" · ") || "–"],
    ["Extra labor hours", b.extraHours != null ? String(Number(b.extraHours)) : "–"],
    ["Team", `${b.team?.name ?? "Not assigned"}${requested ? ` (requested: ${requested.name})` : ""}${b.teamHasKey ? " · has key" : ""}`],
    ["Payment", b.paymentMethod ?? "–"],
    ["Booked by", b.agent?.name ?? "–"],
    ["Text reminders", b.smsReminders ? "Yes" : "No"],
    ["Notes by staff", b.notes ?? "–"],
    ["Notes by customer", b.customerNotes ?? "–"],
  ];
  return (
    <>
      <h1>
        Booking · {who?.name ?? "Customer"}{" "}
        {b.status === "CANCELLED" && <span className="badge LOST">Cancelled</span>}
        {b.status === "COMPLETED" && <span className="badge BOOKED">Completed</span>}
      </h1>
      <div style={{ display: "flex", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
        <table className="card" style={{ maxWidth: 640, flex: 1 }}>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}><td style={{ color: "var(--muted)", width: 170 }}>{k}</td><td style={{ whiteSpace: "pre-wrap" }}>{v}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="bk-side" style={{ position: "static" }}>
          <div className="bk-summary">
            <h3>Summary</h3>
            <dl>
              <dt>Service</dt><dd>{money(b.servicePrice ?? b.amount)}</dd>
              <dt>Extras</dt><dd>{money(b.extrasAmount ?? 0)}</dd>
              <dt>Discount</dt><dd>({money(b.discountAmount ?? 0)})</dd>
              <dt>Adjustment</dt><dd>{money(b.adjustment ?? 0)}</dd>
              <dt>Tip</dt><dd>{money(b.tip ?? 0)}</dd>
            </dl>
            <div className="bk-total"><span>TOTAL</span><span>{money(b.amount)}</span></div>
          </div>
          {day && <a href={`/scheduler?view=day&date=${day}`} className="bk-btn back">Open scheduler</a>}
          {b.quoteId && <a href={`/quotes/${b.quoteId}`} className="bk-btn back">Open quote</a>}
          <div className="card invoice-card" style={{ margin: 0 }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Invoice (QuickBooks)</div>
            {sp.invoice === "sent" && <p className="ok-s">✓ Invoice emailed to the customer.</p>}
            {sp.invoice === "resent" && <p className="ok-s">✓ Invoice sent again.</p>}
            {sp.invoiceError && <p style={{ color: "#b42318", fontSize: 13 }}>⚠️ {sp.invoiceError}</p>}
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
              <p className="muted-s"><a href="/settings/quickbooks">Connect QuickBooks</a> to send an invoice for this booking.</p>
            ) : b.status === "CANCELLED" ? (
              <p className="muted-s">Booking is cancelled.</p>
            ) : (
              <form action={sendBookingInvoice}>
                <input type="hidden" name="id" value={b.id} />
                <label className="muted-s">Amount<input name="amount" inputMode="decimal" defaultValue={b.amount != null ? Number(b.amount).toFixed(2) : ""} required style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <label className="muted-s">Customer email<input name="email" type="email" defaultValue={billEmail} required style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <button className="bk-btn" style={{ width: "100%", marginTop: 8 }}>Send invoice</button>
                <p className="muted-s" style={{ marginTop: 6 }}>QuickBooks emails it with a Pay now link.</p>
              </form>
            )}
          </div>
          {b.status === "ACTIVE" && (
            <form action={completeBooking}>
              <input type="hidden" name="id" value={b.id} />
              <button className="bk-btn" style={{ width: "100%", background: "var(--brand)" }}>Mark as completed</button>
            </form>
          )}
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
          {b.status !== "CANCELLED" && (
            <form action={cancelBooking}>
              <input type="hidden" name="id" value={b.id} />
              <button className="bk-btn danger" style={{ width: "100%" }}>{repeatWeeks ? "Cancel recurring service" : "Cancel booking"}</button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
