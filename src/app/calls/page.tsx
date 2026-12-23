import { laterOf, leadsSince } from "@/lib/leadReset";
import { prisma } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { parseRange } from "@/lib/dateRange";

export const dynamic = "force-dynamic";

const time = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const dur = (s: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "–");

/** Dashboard drill-down: answered incoming calls or outgoing calls in the period (same rules as the dashboard). */
export default async function CallsPage({ searchParams }: { searchParams: Promise<{ dir?: string; agent?: string; days?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const dir = sp.dir === "out" ? "out" : "in";
  const range = parseRange(sp);
  const { until, days, qs } = range;
  const since = laterOf(range.since, await leadsSince()); // same as the dashboard
  const agent = sp.agent ? await prisma.agent.findUnique({ where: { id: sp.agent }, select: { id: true, name: true } }) : null;
  const calls = await prisma.call.findMany({
    where: {
      startedAt: { gte: since, lt: until },
      ...(dir === "in" ? { direction: "inbound", answered: true } : { direction: "outbound" }),
      ...(agent ? { agentId: agent.id } : {}),
    },
    orderBy: { startedAt: "desc" },
    include: { agent: { select: { name: true } }, lead: { select: { id: true, name: true } } },
  });
  const recs = await prisma.recording.findMany({
    where: { zoomCallId: { in: calls.map((c) => c.callId).filter((x): x is string => !!x) } },
    select: { id: true, zoomCallId: true },
  });
  const recBy = new Map(recs.map((r) => [r.zoomCallId, r.id]));
  const link = (o: Record<string, string>) => `/calls?${new URLSearchParams({ dir, ...(agent ? { agent: agent.id } : {}), ...Object.fromEntries(new URLSearchParams(qs)), ...o })}`;
  const talk = Math.round(calls.reduce((s, c) => s + c.durationSec, 0) / 60);

  return (
    <>
      <p><a href={`/?${qs}`}>← Dashboard</a></p>
      <h1>{dir === "in" ? "Incoming calls (answered)" : "Outgoing calls"}{agent ? ` · ${agent.name}` : ""}</h1>
      <div className="pills">
        <a href={link({ dir: "in" })} className={dir === "in" ? "active" : ""}>Incoming</a>
        <a href={link({ dir: "out" })} className={dir === "out" ? "active" : ""}>Outgoing</a>
        {agent && <a href={`/calls?dir=${dir}&${qs}`}>All agents</a>}
      </div>
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([d, l]) => (
            <a key={d} href={`/calls?dir=${dir}${agent ? `&agent=${agent.id}` : ""}&days=${d}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <form action="/calls" method="get" className="range-form">
          <input type="hidden" name="dir" value={dir} />
          {agent && <input type="hidden" name="agent" value={agent.id} />}
          <label>From <input type="date" name="from" defaultValue={range.from ?? ""} required /></label>
          <label>To <input type="date" name="to" defaultValue={range.to ?? ""} required /></label>
          <button type="submit" className="primary">Show</button>
        </form>
      </div>
      <p className="muted-s"><strong>{calls.length}</strong> calls · {talk} talk minutes</p>
      {calls.length === 0 ? <p className="muted-s">No calls in this period.</p> : (
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Time</th>
              <th style={{ textAlign: "left" }}>Agent</th>
              <th style={{ textAlign: "left" }}>{dir === "in" ? "Caller" : "Called"}</th>
              <th style={{ textAlign: "left" }}>Lead</th>
              <th style={{ textAlign: "right" }}>Duration</th>
              <th style={{ textAlign: "left" }}>Recording</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((c) => {
              const num = dir === "in" ? c.fromNumber : c.toNumber;
              const rec = c.callId ? recBy.get(c.callId) : undefined;
              return (
                <tr key={c.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{time(c.startedAt)}</td>
                  <td>{c.agent?.name ?? "–"}</td>
                  <td>{num ? formatPhone(num) : "–"}</td>
                  <td>{c.lead ? <a href={`/leads/${c.lead.id}/texts`}>{c.lead.name || "Lead"}</a> : "–"}</td>
                  <td style={{ textAlign: "right" }}>{dur(c.durationSec)}</td>
                  <td>{rec ? <audio controls preload="none" src={`/api/recordings/${rec}`} style={{ height: 32, width: 220 }} /> : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
