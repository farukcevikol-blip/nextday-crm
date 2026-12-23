import { laterOf, leadsSince } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";
import { RangeForm } from "@/components/RangeForm";
import { zoomTextsToLeads } from "@/lib/zoomTexts";

export const dynamic = "force-dynamic";

const time = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Dashboard drill-down: texts sent to leads in the period (same rule as the "Texts sent" card). */
export default async function TextsPage({ searchParams }: { searchParams: Promise<{ agent?: string; days?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp);
  const { until, days, qs } = range;
  const since = laterOf(range.since, await leadsSince()); // same as the dashboard
  const all = await prisma.message.findMany({
    where: { channel: "sms", direction: "out", via: null, status: { in: ["sent", "test"] }, createdAt: { gte: since, lt: until }, leadId: { not: null } },
    orderBy: { createdAt: "desc" },
    include: { lead: { select: { id: true, name: true, agent: { select: { id: true, name: true } } } }, quote: { select: { agent: { select: { id: true, name: true } } } } },
  });
  // Same attribution as the dashboard: the quote's agent, else the lead's agent.
  const crm = all.map((m) => ({ id: m.id, at: m.createdAt, to: m.to, lead: m.lead, agent: m.quote?.agent ?? m.lead?.agent ?? null, body: m.body as string | null, status: m.status === "test" ? "Test mode" : "Sent (CRM)" }));
  // Texts sent from Zoom Phone to Next Day leads.
  const zoomSent = await zoomTextsToLeads(since, until);
  // The message text, from the copy saved on the lead's Texts page (older Zoom texts may have none).
  const bodies = new Map(
    (await prisma.message.findMany({ where: { via: "zoom", providerId: { in: zoomSent.map((t) => t.id) } }, select: { providerId: true, body: true } })).map((m) => [m.providerId!, m.body]),
  );
  const zoom = zoomSent.map((t) => ({ id: t.id, at: t.sentAt, to: t.to, lead: t.lead, agent: t.agent, body: bodies.get(t.id) ?? null, status: "Sent (Zoom)" }));
  const rows = [...crm, ...zoom].sort((a, b) => b.at.getTime() - a.at.getTime()).filter((r) => !sp.agent || r.agent?.id === sp.agent);
  return (
    <>
      <p><a href={`/?${qs}`}>← Dashboard</a></p>
      <h1>Texts sent{sp.agent && rows[0]?.agent ? ` · ${rows[0].agent.name}` : ""}</h1>
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([d, l]) => (
            <a key={d} href={`/texts?days=${d}${sp.agent ? `&agent=${sp.agent}` : ""}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <RangeForm action="/texts" from={range.from} to={range.to} />
      </div>
      <p className="muted-s"><strong>{rows.length}</strong> texts</p>
      {rows.length === 0 ? <p className="muted-s">No texts in this period.</p> : (
        <table>
          <thead><tr><th style={{ textAlign: "left" }}>Time</th><th style={{ textAlign: "left" }}>Agent</th><th style={{ textAlign: "left" }}>To</th><th style={{ textAlign: "left" }}>Lead</th><th style={{ textAlign: "left" }}>Message</th><th style={{ textAlign: "left" }}>Status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: "nowrap" }}>{time(r.at)}</td>
                <td>{r.agent?.name ?? "–"}</td>
                <td style={{ whiteSpace: "nowrap" }}>{formatPhone(r.to)}</td>
                <td>{r.lead ? <a href={`/leads/${r.lead.id}/texts`}>{r.lead.name || "Lead"}</a> : "–"}</td>
                <td style={{ maxWidth: 420 }}>{r.body ?? <span className="muted-s">–</span>}</td>
                <td>{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
