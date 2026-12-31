import { SELF_BOOKING_ID } from "@/lib/selfBooking";
import { laterOf, leadsSince } from "@/lib/leadReset";
import { NOT_LEAD_STATUSES } from "@/lib/leadStatus";
import { prisma } from "@/lib/db";
import { computeAgentKpis, conversionBySource } from "@/lib/kpi";
import { callersPerDay, missedCalls } from "@/lib/missedCalls";
import { parseRange } from "@/lib/dateRange";
import { RangeForm } from "@/components/RangeForm";
import { launch27OnlyBookings } from "@/lib/existingBookings";
import { zoomTextsToLeads } from "@/lib/zoomTexts";

export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const usd = (v: number | null) => (v === null ? "–" : `$${v.toLocaleString("en-US")}`);
const cell = { textAlign: "right" as const };

export default async function KpiPage({ searchParams }: { searchParams: Promise<{ denied?: string; days?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  // The dashboard opens on Today (user); other ranges via the buttons.
  const range = parseRange({ ...sp, days: sp.days ?? "1" });
  const { until, days, qs } = range;
  // "Start Leads fresh": every number on the dashboard starts at the reset at the earliest.
  const reset = await leadsSince();
  const since = laterOf(range.since, reset);
  const when = { gte: since, lt: until };

  const [agents, calls, leads, bookings, texts, allCalls] = await Promise.all([
    prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    // Missed queue rings are not counted as an agent's calls; outbound attempts are.
    prisma.call.findMany({ where: { startedAt: when, OR: [{ answered: true }, { direction: "outbound" }] } }),
    // Spam is not a lead: left out of lead counts and conversion.
    prisma.lead.findMany({ where: { createdAt: when, status: { notIn: NOT_LEAD_STATUSES } } }),
    // Only new-customer bookings (with a lead); bookings for existing customers do not count.
    prisma.booking.findMany({ where: { createdAt: when, leadId: { not: null } } }),
    // Texts sent to customers (test mode counts too until Twilio is live).
    prisma.message.findMany({
      where: { channel: "sms", direction: "out", via: null, status: { in: ["sent", "test"] }, createdAt: when, leadId: { not: null } },
      select: { quote: { select: { agentId: true } }, lead: { select: { agentId: true } } },
    }),
    // Every leg, to find inbound calls that no agent answered (missed calls).
    prisma.call.findMany({ where: { startedAt: { gte: since } } }),
  ]);
  // Later calls are loaded too, so call-backs after the range are still seen.
  const missed = missedCalls(allCalls).filter((m) => m.startedAt < until);
  // One shared login, so a text counts for the agent of its quote, else the lead's agent.
  const textsBy = new Map<string, number>();
  for (const t of texts) {
    const a = t.quote?.agentId ?? t.lead?.agentId;
    if (a) textsBy.set(a, (textsBy.get(a) ?? 0) + 1);
  }
  // Plus texts agents sent from Zoom Phone to Next Day leads.
  const zoomTexts = await zoomTextsToLeads(since, until);
  for (const t of zoomTexts) if (t.agent) textsBy.set(t.agent.id, (textsBy.get(t.agent.id) ?? 0) + 1);
  const textsTotal = texts.length + zoomTexts.length;
  // Leads an agent marked Booked / Recurring on the Leads page with no booking record behind them
  // count as a booking too (on the day they were marked), at the quoted price.
  const marked = await prisma.lead.findMany({
    where: { status: { in: ["BOOKED", "RECURRING"] }, bookedAt: when, bookings: { none: {} } },
    select: { id: true, agentId: true, quotedPrice: true },
  });
  // Launch27 bookings with no lead in the CRM: Launch27 says whether the customer is new.
  const l27Only = (await launch27OnlyBookings(since, until)).filter((x) => !x.cancelled);
  const l27New = l27Only.filter((x) => x.isNew);
  const b = [
    ...l27New.map((x) => ({ agentId: x.agentId, leadId: null, amount: x.amount, status: "ACTIVE" as const })),
    ...bookings.map((x) => ({ ...x, amount: x.amount === null ? null : Number(x.amount) })),
    ...marked.map((l) => ({ agentId: l.agentId, leadId: l.id, amount: l.quotedPrice === null ? null : Number(l.quotedPrice), status: "ACTIVE" as const })),
  ];
  // A new Launch27 customer with no CRM lead is still a prospect the agent converted.
  const prospects = [...leads, ...l27New.map((x) => ({ id: `l27:${x.id}`, agentId: x.agentId, source: "OTHER" }))];
  // Calls with leads hidden by the reset, existing customers or spam still count as calls, not as leads handled.
  const callLeadIds = [...new Set(calls.map((c) => c.leadId).filter((x): x is string => !!x))];
  const hidden = new Set(
    (await prisma.lead.findMany({
      where: { id: { in: callLeadIds }, OR: [{ status: { in: NOT_LEAD_STATUSES } }, ...(reset ? [{ createdAt: { lt: reset } }] : [])] },
      select: { id: true },
    })).map((l) => l.id),
  );
  const kpiCalls = calls.map((c) => (c.leadId && hidden.has(c.leadId) ? { ...c, leadId: null } : c));
  const kpis = computeAgentKpis(agents.map((a) => a.id), kpiCalls, prospects, b)
    // Nobody handled a self booking: no conversion rate, and the row stays under the agents.
    .map((k) => (k.agentId === SELF_BOOKING_ID ? { ...k, conversionRate: null } : k))
    .sort((x, y) => Number(x.agentId === SELF_BOOKING_ID) - Number(y.agentId === SELF_BOOKING_ID) || (y.conversionRate ?? -1) - (x.conversionRate ?? -1));
  const name = new Map(agents.map((a) => [a.id, a.name]));
  // Incoming = answered calls on the NextDay New line; outgoing = calls agents made to leads.
  const incoming = calls.filter((c) => c.direction === "inbound");
  const outgoing = calls.filter((c) => c.direction === "outbound");
  // Cards count a customer who calls several times in a day once (user rule); agents' rows count every call.
  const incomingCallers = callersPerDay(incoming.map((c) => ({ key: c.id, phone: c.fromNumber, startedAt: c.startedAt })));
  const missedCallers = callersPerDay(missed.map((m) => ({ key: m.key, phone: m.fromNumber, startedAt: m.startedAt })));
  const countBy = (list: typeof calls) => {
    const m = new Map<string, number>();
    for (const c of list) if (c.agentId) m.set(c.agentId, (m.get(c.agentId) ?? 0) + 1);
    return m;
  };
  const inBy = countBy(incoming);
  const outBy = countBy(outgoing);
  const bySource = conversionBySource(leads, b);
  const existing = l27Only.filter((x) => !x.isNew);
  const existingBy = new Map<string, number>();
  for (const x of existing) if (x.agentId) existingBy.set(x.agentId, (existingBy.get(x.agentId) ?? 0) + 1);
  const existingRevenue = existing.reduce((sum, x) => sum + (x.amount ?? 0), 0);
  const active = b.filter((x) => x.status !== "CANCELLED");
  const totalBookings = active.length;
  const totalRevenue = active.reduce((sum, x) => sum + (x.amount ?? 0), 0);

  return (
    <>
      <h1>Dashboard</h1>
      {sp.denied && <p style={{ color: "var(--danger)", fontWeight: 600 }}>Your login can't open that page. Ask an admin if you need it.</p>}
      {reset && reset > range.since && (
        <p className="muted-s">
          Counting from {reset.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.
        </p>
      )}
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([d, l]) => (
            <a key={d} href={`/?days=${d}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <RangeForm action="/" from={range.from} to={range.to} />
      </div>
      <div className="stats">
        <a href={`/leads?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">New leads</div><div className="value">{leads.length}</div></a>
        <a href={`/agents/all/bookings?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">New customer bookings</div><div className="value">{totalBookings}</div></a>
        <a href={`/agents/all/bookings?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Conversion</div><div className="value">{pct(prospects.length ? totalBookings / prospects.length : null)}</div></a>
        <a href={`/agents/all/bookings?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Revenue (new customers)</div><div className="value">{usd(totalRevenue)}</div></a>
        <a href={`/bookings/existing?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Existing customer bookings</div><div className="value">{existing.length}</div><div className="muted-s">{usd(Math.round(existingRevenue))}</div></a>
        <a href={`/calls?dir=in&${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Incoming calls (answered)</div><div className="value">{incomingCallers}</div>{incoming.length > incomingCallers && <div className="muted-s">{incoming.length} calls in total</div>}</a>
        <a href={`/calls?dir=out&${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Outgoing calls</div><div className="value">{outgoing.length}</div></a>
        <a href={`/calls/missed?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Missed calls</div><div className="value" style={{ color: missed.length ? "var(--danger)" : undefined }}>{missedCallers}</div>{missed.length > missedCallers && <div className="muted-s">{missed.length} calls in total</div>}</a>
        <a href={`/texts?${qs}`} className="stat" style={{ color: "inherit", textDecoration: "none" }}><div className="label">Texts sent</div><div className="value">{textsTotal}</div></a>
      </div>
      <h2>Agent performance</h2>
      <table>
        <thead>
          <tr>
            {["Agent", "Conversion", "New bookings", "Existing bookings", "Revenue", "Avg ticket", "Leads", "Incoming", "Outgoing", "Talk min", "Texts"].map((h) => (
              <th key={h} style={{ ...cell, textAlign: h === "Agent" ? "left" : "right" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {kpis.map((k) => (
            <tr key={k.agentId}>
              <td style={{ ...cell, textAlign: "left" }}>{name.get(k.agentId)}</td>
              <td style={cell}><strong>{pct(k.conversionRate)}</strong></td>
              <td style={cell}><a href={`/agents/${k.agentId}/bookings?${qs}`} className="num-link" title="See bookings">{k.bookings}</a></td>
              <td style={cell}><a href={`/bookings/existing?agent=${k.agentId}&${qs}`} className="num-link">{existingBy.get(k.agentId) ?? 0}</a></td>
              <td style={cell}>{usd(k.revenue)}</td>
              <td style={cell}>{usd(k.avgTicket)}</td>
              <td style={cell}>{k.leadsHandled}</td>
              <td style={cell}><a href={`/calls?dir=in&agent=${k.agentId}&${qs}`} className="num-link">{inBy.get(k.agentId) ?? 0}</a></td>
              <td style={cell}><a href={`/calls?dir=out&agent=${k.agentId}&${qs}`} className="num-link">{outBy.get(k.agentId) ?? 0}</a></td>
              <td style={cell}>{k.talkMinutes}</td>
              <td style={cell}><a href={`/texts?agent=${k.agentId}&${qs}`} className="num-link">{textsBy.get(k.agentId) ?? 0}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Conversion by lead source</h2>
      <table>
        <tbody>
          {Object.entries(bySource).map(([src, r]) => (
            <tr key={src}>
              <td style={{ ...cell, textAlign: "left" }}>{src}</td>
              <td style={cell}>{r.booked} / {r.leads}</td>
              <td style={cell}>{pct(r.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
