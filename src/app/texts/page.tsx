import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";
import { RangeForm } from "@/components/RangeForm";

export const dynamic = "force-dynamic";

const time = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Dashboard drill-down: texts sent to leads in the period (same rule as the "Texts sent" card). */
export default async function TextsPage({ searchParams }: { searchParams: Promise<{ agent?: string; days?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp);
  const { since, until, days, qs } = range;
  const all = await prisma.message.findMany({
    where: { channel: "sms", direction: "out", status: { in: ["sent", "test"] }, createdAt: { gte: since, lt: until }, leadId: { not: null } },
    orderBy: { createdAt: "desc" },
    include: { lead: { select: { id: true, name: true, agent: { select: { id: true, name: true } } } }, quote: { select: { agent: { select: { id: true, name: true } } } } },
  });
  // Same attribution as the dashboard: the quote's agent, else the lead's agent.
  const rows = all.map((m) => ({ m, agent: m.quote?.agent ?? m.lead?.agent ?? null })).filter((r) => !sp.agent || r.agent?.id === sp.agent);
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
            {rows.map(({ m, agent }) => (
              <tr key={m.id}>
                <td style={{ whiteSpace: "nowrap" }}>{time(m.createdAt)}</td>
                <td>{agent?.name ?? "–"}</td>
                <td style={{ whiteSpace: "nowrap" }}>{formatPhone(m.to)}</td>
                <td>{m.lead ? <a href={`/leads/${m.lead.id}/texts`}>{m.lead.name || "Lead"}</a> : "–"}</td>
                <td style={{ maxWidth: 420 }}>{m.body}</td>
                <td>{m.status === "test" ? "Test mode" : "Sent"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
