import { PEOPLE } from "@/lib/selfBooking";
import { laterOf, leadsSince } from "@/lib/leadReset";
import { NOT_LEAD_STATUSES } from "@/lib/leadStatus";
import type { LeadStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { MissedCount } from "@/components/MissedCount";
import { missedByCaller, missedCalls } from "@/lib/missedCalls";
import { todayEastern, addDays } from "@/lib/calendar";
import { easternMidnight } from "@/lib/dateRange";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { statusLabel } from "@/lib/leadStatus";
import { markRequestHandled } from "@/lib/portalStaff";

export const dynamic = "force-dynamic";

/** Leads still being worked: not booked, lost or spam. */
const OPEN: LeadStatus[] = ["NEW", "QUOTED", "FOLLOW_UP", "FOLLOW_UP_1", "FOLLOW_UP_2", "FOLLOW_UP_3"];
/** Open leads older than this drop off the list. */
const FOLLOW_UP_DAYS = 30;

const time = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const ago = (d: Date | null, now: Date) => {
  if (!d) return "Never";
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  return days <= 0 ? `Today ${time(d)}` : days === 1 ? "Yesterday" : `${days} days ago`;
};

/** One page for agents: who to call today. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ agent?: string }> }) {
  const sp = await searchParams;
  const now = new Date();
  const today = todayEastern(now);
  const start = easternMidnight(today);
  const agents = await prisma.agent.findMany({ where: { active: true, ...PEOPLE }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const agentId = agents.some((a) => a.id === sp.agent) ? sp.agent : undefined;
  const mine = agentId ? { agentId } : {};

  // Leads hidden by "start Leads fresh" are not on the lists.
  const reset = await leadsSince();
  const [openLeads, newLeads, calls] = await Promise.all([
    prisma.lead.findMany({
      where: { status: { in: OPEN }, createdAt: { gte: laterOf(easternMidnight(addDays(today, -FOLLOW_UP_DAYS)), reset), lt: start }, ...mine },
      include: {
        agent: { select: { name: true } },
        calls: { orderBy: { startedAt: "desc" }, take: 1, select: { startedAt: true } },
        messages: { where: { direction: "out" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    }),
    prisma.lead.findMany({ where: { createdAt: { gte: laterOf(start, reset) }, status: { notIn: NOT_LEAD_STATUSES }, ...mine }, orderBy: { createdAt: "desc" }, include: { agent: { select: { name: true } } } }),
    prisma.call.findMany({ where: { startedAt: { gte: start } } }),
  ]);

  // Follow-ups: open leads nobody has contacted today, longest wait first.
  const followUps = openLeads
    .map((l) => {
      const last = [l.calls[0]?.startedAt, l.messages[0]?.createdAt].filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      return { ...l, last };
    })
    .filter((l) => !l.last || l.last < start)
    .sort((a, b) => (a.last?.getTime() ?? 0) - (b.last?.getTime() ?? 0));

  // Missed calls today, one row per caller; not called back yet first.
  const missed = missedByCaller(missedCalls(calls)).sort((a, b) => Number(!!a.calledBackAt) - Number(!!b.calledBackAt) || b.startedAt.getTime() - a.startedAt.getTime());
  const missedLeadIds = [...new Set(missed.map((m) => m.leadId).filter((x): x is string => !!x))];
  const missedLeads = new Map((await prisma.lead.findMany({ where: { id: { in: missedLeadIds } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
  const openMissed = missed.filter((m) => !m.calledBackAt).length;

  const requests = await prisma.portalRequest.findMany({
    where: { handledAt: null, createdAt: { gte: new Date(now.getTime() - 30 * 864e5) } },
    orderBy: { createdAt: "asc" },
    include: { lead: { select: { id: true, name: true, phone: true } } },
  });

  const tel = (p: string | null) => {
    const e = normalizePhone(p);
    return e ? <a href={`tel:${e}`}>{formatPhone(e)}</a> : "–";
  };

  return (
    <>
      <h1>Today<span className="h1-sub">{new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}</span></h1>
      <div className="pills">
        <a href="/today" className={!agentId ? "active" : ""}>Everyone</a>
        {agents.map((a) => <a key={a.id} href={`/today?agent=${a.id}`} className={agentId === a.id ? "active" : ""}>{a.name}</a>)}
      </div>

      <div className="stats">
        <a href="#follow-ups" className="stat stat-link"><div className="label">To follow up</div><div className="value">{followUps.length}</div></a>
        <a href="#missed" className="stat stat-link"><div className="label">Missed calls not called back</div><div className="value" style={{ color: openMissed ? "var(--danger)" : undefined }}>{openMissed}</div></a>
        <a href="#new" className="stat stat-link"><div className="label">New leads today</div><div className="value">{newLeads.length}</div></a>
      </div>

      {requests.length > 0 && (
        <>
          <h2 id="requests">Customer requests <span className="count">{requests.length}</span></h2>
          <p className="muted-s" style={{ marginTop: -6 }}>Sent by customers from their quote page: new requests and referred friends.</p>
          <table>
            <thead><tr><th>Sent</th><th>Customer</th><th>Request</th><th></th></tr></thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{ago(r.createdAt, now)}</td>
                  <td><a href={`/leads/${r.lead.id}`}>{r.lead.name ?? "Customer"}</a><div>{tel(r.lead.phone)}</div></td>
                  <td>
                    {r.kind === "referral"
                      ? <><strong>Referred a friend:</strong> {r.name} · {tel(r.phone)}{r.email ? ` · ${r.email}` : ""}</>
                      : <><strong>{r.service ?? "Request"}</strong>{r.preferred ? ` · wants ${r.preferred}` : ""}</>}
                    {r.details && <div className="muted-s" style={{ whiteSpace: "pre-wrap" }}>{r.details}</div>}
                  </td>
                  <td><form action={markRequestHandled}><input type="hidden" name="id" value={r.id} /><button type="submit">Done</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2 id="missed">Missed calls today <span className="count">{missed.length}</span></h2>
      {missed.length === 0 ? <div className="card empty">No missed calls today.</div> : (
        <table>
          <thead><tr><th>Last call</th><th>Caller</th><th>Phone</th><th>Called back</th></tr></thead>
          <tbody>
            {missed.map((m) => (
              <tr key={m.key} className={m.calledBackAt ? "row-done" : ""}>
                <td>{time(m.startedAt)}</td>
                <td>{m.leadId ? <a href={`/leads/${m.leadId}`}>{missedLeads.get(m.leadId) ?? "Lead"}</a> : <span className="muted-s">Unknown</span>}</td>
                <td>{tel(m.fromNumber)}<MissedCount times={m.times} format={time} /></td>
                <td>{m.calledBackAt ? <span className="badge BOOKED">✓ {time(m.calledBackAt)}</span> : <span className="badge LOST">Call back</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 id="follow-ups">To follow up <span className="count">{followUps.length}</span></h2>
      <p className="muted-s" style={{ marginTop: -6 }}>Open leads from the last {FOLLOW_UP_DAYS} days that nobody called or texted today. Longest wait first.</p>
      {followUps.length === 0 ? <div className="card empty">Everyone has been contacted today.</div> : (
        <table>
          <thead><tr><th>Name</th><th>Phone</th><th>Status</th><th>Last contact</th><th>Agent</th></tr></thead>
          <tbody>
            {followUps.map((l) => (
              <tr key={l.id}>
                <td><a href={`/leads/${l.id}`}><strong>{l.name ?? "No name"}</strong></a></td>
                <td>{tel(l.phone)}</td>
                <td><span className={`badge ${l.status}`}>{statusLabel(l.status)}</span></td>
                <td>{ago(l.last, now)}</td>
                <td>{l.agent?.name ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 id="new">New leads today <span className="count">{newLeads.length}</span></h2>
      {newLeads.length === 0 ? <div className="card empty">No new leads yet today.</div> : (
        <table>
          <thead><tr><th>Time</th><th>Name</th><th>Phone</th><th>Status</th><th>Agent</th></tr></thead>
          <tbody>
            {newLeads.map((l) => (
              <tr key={l.id}>
                <td>{time(l.createdAt)}</td>
                <td><a href={`/leads/${l.id}`}><strong>{l.name ?? "No name"}</strong></a></td>
                <td>{tel(l.phone)}</td>
                <td><span className={`badge ${l.status}`}>{statusLabel(l.status)}</span></td>
                <td>{l.agent?.name ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
