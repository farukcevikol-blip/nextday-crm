import { prisma } from "@/lib/db";
import { missedCalls } from "@/lib/missedCalls";
import { isDate, label } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const time = (d: Date) =>
  d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function MissedCallsPage({ searchParams }: { searchParams: Promise<{ days?: string; day?: string }> }) {
  const sp = await searchParams;
  const day = isDate(sp.day) ? sp.day : undefined;
  const days = Math.min(Math.max(Number(sp.days ?? 7) || 7, 1), 365);
  // A day filter still loads later calls so that call-backs on the next days are seen.
  const since = day ? new Date(`${day}T00:00:00-05:00`) : new Date(Date.now() - days * 864e5);
  const calls = await prisma.call.findMany({ where: { startedAt: { gte: new Date(since.getTime() - 6 * 36e5) } } });
  const missed = missedCalls(calls).filter((m) => (day ? m.day === day : m.startedAt >= since));
  const leadIds = [...new Set(missed.map((m) => m.leadId).filter((x): x is string => !!x))];
  const leads = new Map((await prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
  const agentIds = [...new Set(missed.map((m) => m.calledBackBy).filter((x): x is string => !!x))];
  const agents = new Map((await prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  const backIds = missed.map((m) => m.calledBackCallId).filter((x): x is string => !!x);
  const recs = await prisma.recording.findMany({ where: { zoomCallId: { in: backIds } }, select: { id: true, zoomCallId: true }, orderBy: { startedAt: "asc" } });
  const recBy = new Map(recs.map((r) => [r.zoomCallId, r.id]));
  const open = missed.filter((m) => !m.calledBackAt).length;

  return (
    <>
      <p><a href={`/?days=${days}`}>← Dashboard</a></p>
      <h1>Missed calls {day ? `· ${label(day, { weekday: "long", month: "long", day: "numeric" })}` : ""}</h1>
      <div className="pills">
        {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"]].map(([d, l]) => (
          <a key={d} href={`/calls/missed?days=${d}`} className={!day && days === d ? "active" : ""}>{l}</a>
        ))}
      </div>
      <p className="muted-s">
        Calls to the NextDay New line that no agent answered: <strong>{missed.length}</strong>, not called back yet: <strong style={{ color: open ? "#c62828" : undefined }}>{open}</strong>.
      </p>
      {missed.length === 0 ? (
        <p className="muted-s">No missed calls.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Time</th>
              <th style={{ textAlign: "left" }}>Caller</th>
              <th style={{ textAlign: "left" }}>Lead</th>
              <th style={{ textAlign: "left" }}>Called back?</th>
              <th style={{ textAlign: "left" }}>Called back by</th>
              <th style={{ textAlign: "left" }}>Call back recording</th>
            </tr>
          </thead>
          <tbody>
            {missed.map((m) => (
              <tr key={m.key}>
                <td style={{ whiteSpace: "nowrap" }}>{time(m.startedAt)}</td>
                <td>{m.fromNumber ? <a href={`tel:${m.fromNumber}`}>{formatPhone(m.fromNumber)}</a> : "Unknown"}</td>
                <td>{m.leadId ? <a href={`/leads/${m.leadId}/texts`}>{leads.get(m.leadId) || "Lead"}</a> : "–"}</td>
                <td>{m.calledBackAt ? <span style={{ color: "#00a758" }}>✓ {time(m.calledBackAt)}</span> : <strong style={{ color: "#c62828" }}>Not yet</strong>}</td>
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
