import { parseRange } from "@/lib/dateRange";
import { label } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { calls, loadReport, talkSec, type Totals } from "@/lib/callReport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const mins = (s: number) => Math.round(s / 60);
const hm = (s: number) => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
const mmss = (s: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "–");
const avg = (t: Totals) => {
  const n = t.inCalls + t.outConnected;
  return n ? mmss(Math.round(talkSec(t) / n)) : "–";
};
const r = { textAlign: "right" as const };
const time = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const HEAD = ["Calls", "Incoming", "In min", "Outgoing", "Connected", "Out min", "Talk time", "Avg call", "Missed rings"];
function Cells({ t }: { t: Totals }) {
  return (
    <>
      <td style={r}><strong>{calls(t)}</strong></td>
      <td style={r}>{t.inCalls}</td>
      <td style={r}>{mins(t.inSec)}</td>
      <td style={r}>{t.outCalls}</td>
      <td style={r}>{t.outConnected}</td>
      <td style={r}>{mins(t.outSec)}</td>
      <td style={r}><strong>{hm(talkSec(t))}</strong></td>
      <td style={r}>{avg(t)}</td>
      <td style={{ ...r, color: t.missed ? "#c62828" : undefined }}>{t.missed}</td>
    </>
  );
}

/** Small "in / out · minutes" cell for the wide tables. */
function Mini({ t }: { t?: Totals }) {
  if (!t || (calls(t) === 0 && t.missed === 0)) return <td style={{ ...r, color: "#c0c5cc" }}>–</td>;
  return (
    <td style={r} title={`Incoming ${t.inCalls} (${mins(t.inSec)} min) · Outgoing ${t.outCalls} (${mins(t.outSec)} min) · Missed rings ${t.missed}`}>
      <span style={{ color: "#027a48" }}>↓{t.inCalls}</span> <span style={{ color: "#175cd3" }}>↑{t.outCalls}</span>
      <div className="muted-s" style={{ fontSize: 12 }}>{mins(talkSec(t))} min</div>
    </td>
  );
}

/** Raporlama: every agent's calls and talk time per day, company and line (all companies on Zoom). */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string; from?: string; to?: string; agent?: string }> }) {
  const sp = await searchParams;
  const range = parseRange(sp);
  const { since, until, days, qs } = range;
  const { legs, lines, names, agg } = await loadReport(since, until, sp.agent || undefined);
  const agentQs = sp.agent ? `&agent=${encodeURIComponent(sp.agent)}` : "";
  const agentName = sp.agent ? names.get(sp.agent) ?? "Agent" : null;

  const agents = [...agg.byAgent].sort((a, b) => talkSec(b[1]) - talkSec(a[1]) || calls(b[1]) - calls(a[1]));
  const groups = [...agg.byGroup].sort((a, b) => a[0].localeCompare(b[0]));
  const dayKeys = [...agg.byDay.keys()].sort().reverse();
  const unset = [...lines.entries()].filter(([k, l]) => !l.company && l.kind !== "ignore" && l.kind !== "direct" && k !== "internal").length;
  const t = agg.total;
  const legById = new Map(legs.map((l) => [l.id, l]));

  return (
    <>
      <h1>Reports{agentName ? ` · ${agentName}` : ""}</h1>
      <p className="muted-s" style={{ marginTop: -8 }}>
        Every Zoom call of every company (Next Day Cleaning, Fast Maid, Noble, …), per agent and day. Separate from the dashboard: it does not create leads or change dashboard numbers.
      </p>
      <div className="range-bar">
        <div className="pills">
          {[[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"], [90, "Last 90 days"]].map(([d, l]) => (
            <a key={d} href={`/reports?days=${d}${agentQs}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
        </div>
        <form action="/reports" method="get" className="range-form">
          {sp.agent && <input type="hidden" name="agent" value={sp.agent} />}
          <label>From <input type="date" name="from" defaultValue={range.from ?? ""} required /></label>
          <label>To <input type="date" name="to" defaultValue={range.to ?? ""} required /></label>
          <button type="submit" className="primary">Show</button>
        </form>
      </div>
      <div className="pills">
        {agentName && <a href={`/reports?${qs}`}>← All agents</a>}
        <a href="/reports/lines">Lines &amp; companies{unset ? ` (${unset} not set)` : ""}</a>
        <a href={`/reports/export?${qs}${agentQs}`}>Download CSV</a>
      </div>

      <div className="stats">
        <div className="stat"><div className="label">Calls</div><div className="value">{calls(t)}</div></div>
        <div className="stat"><div className="label">Incoming (answered)</div><div className="value">{t.inCalls}</div><div className="muted-s">{hm(t.inSec)}</div></div>
        <div className="stat"><div className="label">Outgoing</div><div className="value">{t.outCalls}</div><div className="muted-s">{t.outConnected} connected · {hm(t.outSec)}</div></div>
        <div className="stat"><div className="label">Talk time</div><div className="value">{hm(talkSec(t))}</div><div className="muted-s">avg {avg(t)}</div></div>
        <div className="stat"><div className="label">Missed rings</div><div className="value" style={{ color: t.missed ? "#c62828" : undefined }}>{t.missed}</div></div>
      </div>

      {legs.length === 0 ? (
        <p className="muted-s">No calls in this period. If this is the first time, open <a href="/reports/lines">Lines &amp; companies</a> and press “Load past calls”.</p>
      ) : (
        <>
          {!agentName && (
            <>
              <h2>Agents</h2>
              <table>
                <thead><tr><th style={{ textAlign: "left" }}>Agent</th>{HEAD.map((h) => <th key={h} style={r}>{h}</th>)}</tr></thead>
                <tbody>
                  {agents.map(([k, tt]) => (
                    <tr key={k}><td><a href={`/reports?${qs}&agent=${encodeURIComponent(k)}`}>{names.get(k)}</a></td><Cells t={tt} /></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <h2 style={{ marginTop: 28 }}>By company and line</h2>
          <table>
            <thead><tr><th style={{ textAlign: "left" }}>Company · line</th>{HEAD.map((h) => <th key={h} style={r}>{h}</th>)}</tr></thead>
            <tbody>{groups.map(([g, tt]) => <tr key={g}><td>{g}</td><Cells t={tt} /></tr>)}</tbody>
          </table>

          {!agentName && (
            <>
              <h2 style={{ marginTop: 28 }}>Agents × company</h2>
              <p className="muted-s" style={{ marginTop: -8 }}>↓ incoming answered · ↑ outgoing · minutes talked. Hover a cell for details.</p>
              <div style={{ overflowX: "auto" }}>
                <table>
                  <thead><tr><th style={{ textAlign: "left" }}>Agent</th>{groups.map(([g]) => <th key={g} style={{ ...r, whiteSpace: "normal", minWidth: 110 }}>{g}</th>)}</tr></thead>
                  <tbody>
                    {agents.map(([k]) => (
                      <tr key={k}><td>{names.get(k)}</td>{groups.map(([g]) => <Mini key={g} t={agg.byAgentGroup.get(`${k}|${g}`)} />)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h2 style={{ marginTop: 28 }}>Day by day</h2>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Day</th>
                  <th style={{ textAlign: "left" }}>Agent</th>
                  {HEAD.map((h) => <th key={h} style={r}>{h}</th>)}
                  {groups.map(([g]) => <th key={g} style={{ ...r, whiteSpace: "normal", minWidth: 110 }}>{g}</th>)}
                </tr>
              </thead>
              <tbody>
                {dayKeys.flatMap((day) => {
                  const rows = agents.filter(([k]) => agg.byDayAgent.has(`${day}|${k}`));
                  return [
                    ...rows.map(([k], i) => (
                      <tr key={`${day}|${k}`}>
                        <td style={{ fontWeight: 600 }}>{i === 0 ? label(day, { weekday: "short", month: "short", day: "numeric" }) : ""}</td>
                        <td>{names.get(k)}</td>
                        <Cells t={agg.byDayAgent.get(`${day}|${k}`)!} />
                        {groups.map(([g]) => <Mini key={g} t={agg.byDayAgentGroup.get(`${day}|${k}|${g}`)} />)}
                      </tr>
                    )),
                    ...(rows.length > 1
                      ? [
                          <tr key={`${day}|total`} style={{ background: "#f9fafb" }}>
                            <td />
                            <td><strong>Day total</strong></td>
                            <Cells t={agg.byDay.get(day)!} />
                            {groups.map(([g]) => <td key={g} />)}
                          </tr>,
                        ]
                      : []),
                  ];
                })}
              </tbody>
            </table>
          </div>

          {agentName && (
            <>
              <h2 style={{ marginTop: 28 }}>Calls</h2>
              <table>
                <thead>
                  <tr>
                    <th style={{ textAlign: "left" }}>Time</th>
                    <th style={{ textAlign: "left" }}>Direction</th>
                    <th style={{ textAlign: "left" }}>Company · line</th>
                    <th style={{ textAlign: "left" }}>Customer</th>
                    <th style={{ textAlign: "left" }}>Result</th>
                    <th style={r}>Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {agg.merged
                    .sort((a, b) => b.leg.startedAt.getTime() - a.leg.startedAt.getTime())
                    .slice(0, 500)
                    .map((m) => {
                      const leg = legById.get(m.leg.id)!;
                      return (
                        <tr key={leg.id}>
                          <td>{time(leg.startedAt)}</td>
                          <td>{leg.direction === "outbound" ? "↑ Outgoing" : m.answered ? "↓ Incoming" : "Missed ring"}</td>
                          <td>{m.group}<div className="muted-s" style={{ fontSize: 12 }}>{lines.get(leg.lineKey)?.name ?? leg.lineName}</div></td>
                          <td>{formatPhone(leg.customerNumber)}</td>
                          <td>{leg.result ?? ""}</td>
                          <td style={r}>{mmss(m.sec)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </>
  );
}
