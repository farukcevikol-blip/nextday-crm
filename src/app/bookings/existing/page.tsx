import { laterOf, leadsSince } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";
import { existingCustomerBookings } from "@/lib/existingBookings";
import { markReschedule, unmarkReschedule } from "@/lib/rescheduleActions";

export const dynamic = "force-dynamic";

const time = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Dashboard drill-down: Launch27 bookings for existing customers (not leads). */
export default async function ExistingBookingsPage({ searchParams }: { searchParams: Promise<{ agent?: string; days?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp);
  const { until, days, qs } = range;
  const since = laterOf(range.since, await leadsSince()); // same as the dashboard
  const agents = new Map((await prisma.agent.findMany({ select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  const everything = await existingCustomerBookings(since, until, { includeMarked: true });
  const all = everything.filter((b) => !b.marked);
  const moved = everything.filter((b) => b.marked && (!sp.agent || b.agentId === sp.agent));
  const rows = sp.agent ? all.filter((b) => b.agentId === sp.agent) : all;
  const kept = rows.filter((b) => !b.cancelled);
  const revenue = kept.reduce((s, b) => s + (b.amount ?? 0), 0);
  const agentQ = sp.agent ? `&agent=${sp.agent}` : "";
  return (
    <>
      <p><a href={`/?${qs}`}>← Dashboard</a></p>
      <h1>Existing customer bookings{sp.agent ? ` · ${agents.get(sp.agent) ?? ""}` : ""}</h1>
      <p className="muted-s">Bookings made in Launch27 for customers who are not new leads. The agent comes from Launch27 &quot;Created by&quot;. Not counted: date changes (the customer has a cancelled booking near the same date, or cancelled within 3 days before) and any booking of a customer who already has a recurring plan (weekly, biweekly, every 3 weeks, monthly), also a changed visit or a one-time cleaning. If a booking was only a date change, press &quot;Date change&quot;.</p>
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([d, l]) => (
            <a key={d} href={`/bookings/existing?days=${d}${agentQ}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <form action="/bookings/existing" method="get" className="range-form">
          {sp.agent && <input type="hidden" name="agent" value={sp.agent} />}
          <label>From <input type="date" name="from" defaultValue={range.from ?? ""} required /></label>
          <label>To <input type="date" name="to" defaultValue={range.to ?? ""} required /></label>
          <button type="submit" className="primary">Show</button>
        </form>
      </div>
      <div className="stats">
        <div className="stat"><div className="label">Bookings</div><div className="value">{kept.length}</div></div>
        <div className="stat"><div className="label">Revenue</div><div className="value">${Math.round(revenue).toLocaleString("en-US")}</div></div>
        <div className="stat"><div className="label">Cancelled</div><div className="value">{rows.length - kept.length}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Booked on</th>
            <th style={{ textAlign: "left" }}>Customer</th>
            <th style={{ textAlign: "left" }}>Service date</th>
            <th style={{ textAlign: "left" }}>Created by</th>
            <th style={{ textAlign: "right" }}>Total</th>
            <th style={{ textAlign: "left" }}>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td style={{ whiteSpace: "nowrap" }}>{time(b.at)}</td>
              <td>
                {b.customer ?? "–"}
                {b.phone && <div className="muted-s">{formatPhone(b.phone)}</div>}
              </td>
              <td>{b.serviceDate ?? "–"}</td>
              <td>
                {b.agentId ? agents.get(b.agentId) : (b.createdBy ?? "–")}
                {b.agentId && b.createdBy && b.createdBy !== agents.get(b.agentId) ? <div className="muted-s">{b.createdBy}</div> : null}
              </td>
              <td style={{ textAlign: "right", fontWeight: 600 }}>{b.amount != null ? `$${b.amount.toFixed(2)}` : "–"}</td>
              <td><span className={`badge ${b.cancelled ? "LOST" : "BOOKED"}`}>{b.cancelled ? "cancelled" : "active"}</span></td>
              <td>
                {!b.cancelled && (
                  <form action={markReschedule}>
                    <input type="hidden" name="id" value={b.id} />
                    <button type="submit" title="Only the day changed: don't count it as a booking">Date change</button>
                  </form>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7}>No existing-customer bookings in this period.</td></tr>}
        </tbody>
      </table>
      {moved.length > 0 && (
        <>
          <h2 style={{ marginTop: 24 }}>Marked as date change (not counted)</h2>
          <table>
            <tbody>
              {moved.map((b) => (
                <tr key={b.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{time(b.at)}</td>
                  <td>{b.customer ?? "–"}</td>
                  <td>{b.serviceDate ?? "–"}</td>
                  <td>{b.agentId ? agents.get(b.agentId) : (b.createdBy ?? "–")}</td>
                  <td style={{ textAlign: "right" }}>{b.amount != null ? `$${b.amount.toFixed(2)}` : "–"}</td>
                  <td>
                    <form action={unmarkReschedule}>
                      <input type="hidden" name="id" value={b.id} />
                      <button type="submit">Undo</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
