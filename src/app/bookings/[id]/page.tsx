import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { cancelBooking, completeBooking, rateBooking } from "@/lib/bookings";
import { dateToDay, label, minutesLabel } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { addDays, todayEastern } from "@/lib/calendar";
import { forecastDates, frequencyWeeks } from "@/lib/recurring";

export const dynamic = "force-dynamic";

const money = (v: unknown) => (v == null ? "–" : `$${Number(v).toFixed(2)}`);

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await prisma.booking.findUnique({ where: { id }, include: { lead: true, customer: true, agent: true, team: true } });
  if (!b) notFound();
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
