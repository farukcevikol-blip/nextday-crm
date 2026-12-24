import { laterOf, leadsSince } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { missedByCaller, missedCalls, type MissedCaller } from "@/lib/missedCalls";
import { isDate, label } from "@/lib/calendar";
import { L27_SYNC } from "@/lib/launch27Schedule";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";
import { MissedCount } from "@/components/MissedCount";
import { RangeForm } from "@/components/RangeForm";

export const dynamic = "force-dynamic";

const time = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function MissedCallsPage({ searchParams }: { searchParams: Promise<{ days?: string; day?: string; from?: string; to?: string; booked?: string }> }) {
  const sp = await searchParams;
  const day = isDate(sp.day) ? sp.day : undefined;
  const range = parseRange(day ? { from: day, to: day } : sp);
  const { until, days, qs } = range;
  // Same start as the dashboard; a single ?day= shows the whole day.
  const since = day ? range.since : laterOf(range.since, await leadsSince());
  // Later calls are loaded too, so call-backs after the range are still seen.
  const calls = await prisma.call.findMany({ where: { startedAt: { gte: since } } });
  const missed = missedCalls(calls).filter((m) => m.startedAt >= since && m.startedAt < until);
  const leadIds = [...new Set(missed.map((m) => m.leadId).filter((x): x is string => !!x))];
  const leads = new Map((await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true, status: true, bookedAt: true, agent: { select: { name: true } } } })).map((l) => [l.id, l]));
  const isBooked = (id: string | null) => {
    const l = id ? leads.get(id) : undefined;
    return !!l && (l.status === "BOOKED" || l.status === "RECURRING");
  };
  // One row per caller, however many times they called.
  const callers = missedByCaller(missed);
  // Existing customers' bookings are not on their lead: match them by phone, made after the first missed call.
  const phones = [...new Set(callers.map((c) => normalizePhone(c.fromNumber)).filter((x): x is string => !!x))];
  const theirs = await prisma.booking.findMany({
    where: { customer: { phone: { in: phones } }, createdBy: L27_SYNC, status: { not: "CANCELLED" }, createdAt: { gte: since } },
    select: { createdAt: true, agent: { select: { name: true } }, customer: { select: { phone: true } } },
    orderBy: { createdAt: "asc" },
  });
  const bookingOf = (c: MissedCaller) => {
    const l = c.leadId ? leads.get(c.leadId) : undefined;
    if (l && isBooked(c.leadId)) return { at: l.bookedAt, agent: l.agent?.name, existing: false };
    const b = theirs.find((x) => x.customer?.phone === normalizePhone(c.fromNumber) && x.createdAt >= c.times[c.times.length - 1]);
    return b ? { at: b.createdAt, agent: b.agent?.name, existing: true } : null;
  };
  const rows = callers.map((c) => ({ ...c, booking: bookingOf(c) }));
  const bookedCount = rows.filter((r) => r.booking).length;
  const onlyBooked = sp.booked === "1";
  const shown = onlyBooked ? rows.filter((m) => m.booking) : rows;
  const agentIds = [...new Set(missed.map((m) => m.calledBackBy).filter((x): x is string => !!x))];
  const agents = new Map((await prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  const backIds = missed.map((m) => m.calledBackCallId).filter((x): x is string => !!x);
  const recs = await prisma.recording.findMany({ where: { zoomCallId: { in: backIds } }, select: { id: true, zoomCallId: true }, orderBy: { startedAt: "asc" } });
  const recBy = new Map(recs.map((r) => [r.zoomCallId, r.id]));
  const open = callers.filter((m) => !m.calledBackAt).length;

  return (
    <>
      <p><a href={`/?${qs}`}>← Dashboard</a></p>
      <h1>Missed calls {day ? `· ${label(day, { weekday: "long", month: "long", day: "numeric" })}` : ""}</h1>
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"]].map(([d, l]) => (
            <a key={d} href={`/calls/missed?days=${d}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <RangeForm action="/calls/missed" from={range.from} to={range.to} />
      </div>
      <p className="muted-s">
        Calls to the NextDay New line that no agent answered: <strong>{missed.length}</strong> from <strong>{callers.length}</strong> {callers.length === 1 ? "caller" : "callers"}. Callers not called back yet: <strong style={{ color: open ? "var(--danger)" : undefined }}>{open}</strong>.
        {" "}Callers who booked: <strong style={{ color: "var(--brand)" }}>{bookedCount}</strong> of {callers.length}.
        {" "}
        {onlyBooked ? (
          <a href={`/calls/missed?${day ? `day=${day}` : qs}`}>Show all</a>
        ) : (
          <a href={`/calls/missed?${day ? `day=${day}` : qs}&booked=1`}>Show only booked</a>
        )}
      </p>
      {shown.length === 0 ? (
        <p className="muted-s">No missed calls.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Last call</th>
              <th style={{ textAlign: "left" }}>Caller</th>
              <th style={{ textAlign: "left" }}>Lead</th>
              <th style={{ textAlign: "left" }}>Booked?</th>
              <th style={{ textAlign: "left" }}>Called back?</th>
              <th style={{ textAlign: "left" }}>Called back by</th>
              <th style={{ textAlign: "left" }}>Call back recording</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => (
              <tr key={m.key}>
                <td style={{ whiteSpace: "nowrap" }}>{time(m.startedAt)}</td>
                <td>{m.fromNumber ? <a href={`tel:${m.fromNumber}`}>{formatPhone(m.fromNumber)}</a> : "Unknown"}<MissedCount times={m.times} format={time} /></td>
                <td>{m.leadId ? <a href={`/leads/${m.leadId}/texts`}>{leads.get(m.leadId)?.name || "Lead"}</a> : "–"}</td>
                <td>
                  {m.booking ? (
                    <span style={{ color: "var(--brand)", fontWeight: 600 }}>
                      ✓ Booked{m.booking.at ? ` ${time(m.booking.at).split(",")[0]}` : ""}
                      {m.booking.agent ? <span className="muted-s" style={{ fontWeight: 400 }}> · {m.booking.agent}</span> : null}
                      {m.booking.existing ? <span className="muted-s" style={{ fontWeight: 400 }}> · existing customer</span> : null}
                    </span>
                  ) : "–"}
                </td>
                <td>{m.calledBackAt ? <span style={{ color: "var(--brand)" }}>✓ {time(m.calledBackAt)}</span> : <strong style={{ color: "var(--danger)" }}>Not yet</strong>}</td>
                <td>{m.calledBackAt ? (m.calledBackBy ? agents.get(m.calledBackBy) ?? "–" : "Unknown") : "–"}</td>
                <td>
                  {m.calledBackCallId && recBy.get(m.calledBackCallId) ? (
                    <audio controls preload="none" src={`/api/recordings/${recBy.get(m.calledBackCallId)}`} style={{ height: 32, width: 220 }} />
                  ) : m.calledBackAt ? <span className="muted-s">No recording</span> : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
