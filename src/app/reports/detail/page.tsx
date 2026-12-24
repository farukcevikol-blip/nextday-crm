import { parseRange } from "@/lib/dateRange";
import { addDays, label, todayEastern } from "@/lib/calendar";
import { formatPhone } from "@/lib/phone";
import { calls, loadReport, talkSec, zero, type Totals } from "@/lib/callReport";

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
      <td style={{ ...r, color: t.missed ? "var(--danger)" : undefined }}>{t.missed}</td>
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
  const today = todayEastern();
  const yesterday = addDays(today, -1);
  // Default: today (like the daily sheet).
  const range = parseRange(sp.from || sp.to || sp.days ? sp : { days: "1" });
  const { since, until, days, qs } = range;
  const { legs, lines, names, exts, texts, agg } = await loadReport(since, until, sp.agent || undefined);
  const agentQs = sp.agent ? `&agent=${encodeURIComponent(sp.agent)}` : "";
  const agentName = sp.agent ? names.get(sp.agent) ?? "Agent" : null;

  const agents = [...agg.byAgent].sort((a, b) => talkSec(b[1]) - talkSec(a[1]) || calls(b[1]) - calls(a[1]));
  const groups = [...agg.byGroup].sort((a, b) => a[0].localeCompare(b[0]));
  const dayKeys = [...agg.byDay.keys()].sort().reverse();
  const unset = [...lines.entries()].filter(([k, l]) => !l.company && l.kind !== "ignore" && l.kind !== "direct" && k !== "internal").length;
  const t = agg.total;
  const legById = new Map(legs.map((l) => [l.id, l]));

  // Main table: per agent, per company: New calls, Existing calls, (Other calls), Texts.
  const MAIN = ["Next Day Cleaning", "Fast Maid", "Noble"];
  const seen = new Set<string>([...agg.merged.map((m) => m.company), ...[...texts.keys()].map((k) => k.split("|")[1])]);
  const companies = [...MAIN, ...[...seen].filter((c) => !MAIN.includes(c)).sort((a, b) => Number(a.startsWith("Direct")) - Number(b.startsWith("Direct")) || a.localeCompare(b))];
  const cell = (agent: string, company: string, kind: string) => agg.byAgentCompanyKind.get(`${agent}|${company}|${kind}`);
  const otherKinds = ["general", "direct"];
  const other = (agent: string, company: string) => {
    const t = otherKinds.map((k) => cell(agent, company, k)).filter((x): x is Totals => !!x);
    return t.length ? t.reduce((a, b) => ({ inCalls: a.inCalls + b.inCalls, inSec: a.inSec + b.inSec, outCalls: a.outCalls + b.outCalls, outConnected: a.outConnected + b.outConnected, outSec: a.outSec + b.outSec, missed: a.missed + b.missed })) : undefined;
  };
  const allAgents = [...new Set([...agg.byAgent.keys(), ...[...texts.keys()].map((k) => k.split("|")[0])])].sort((a, b) => (names.get(a) ?? "").localeCompare(names.get(b) ?? ""));
  const unknownCompany = (c: string) => c.startsWith("Direct line");
  const hasOther = new Map(companies.map((c) => [c, !unknownCompany(c) && allAgents.some((a) => other(a, c))]));
  const textCount = (agent: string, company: string) => texts.get(`${agent}|${company}`) ?? 0;

  // Daily sheet: agents as columns, ordered by extension number.
  const textsByAgent = (a: string) => [...texts].filter(([k]) => k.startsWith(`${a}|`)).reduce((n, [, v]) => n + v, 0);
  const agentCols = [...allAgents].sort((a, b) => (Number(exts.get(a)) || 9999) - (Number(exts.get(b)) || 9999) || (names.get(a) ?? "").localeCompare(names.get(b) ?? ""));
  const singleDay = days === 1 ? today : range.from && range.from === range.to ? range.from : null;
  const fmtDay = (d: string) => label(d, { month: "numeric", day: "numeric", year: "numeric" });
  const periodTitle = singleDay ? fmtDay(singleDay) : range.from ? `${fmtDay(range.from)} – ${fmtDay(range.to!)}` : `Last ${days} days`;
  const COLORS: Record<string, string> = { "Fast Maid": "#dbe8fb", "Next Day Cleaning": "#dcf1dc", Noble: "#f9d9d9", Shiny: "#fdf0c8" };
  const companyCards = companies
    .map((c) => [c, agg.companyIn.get(c) ?? { inbound: new Set<string>(), newAns: new Set<string>(), existingAns: new Set<string>(), calls: 0 }] as const)
    .filter(([c, ci]) => MAIN.includes(c) || ci.inbound.size > 0);

  return (
    <>
      <h1>Reports (detail){agentName ? ` · ${agentName}` : ""}</h1>
      <p className="muted-s" style={{ marginTop: -8 }}>
        Every Zoom call of every company (Next Day Cleaning, Fast Maid, Noble, …), per agent and day. Separate from the dashboard: it does not create leads or change dashboard numbers.
      </p>
      <div className="range-bar">
        <div className="pills">
          {singleDay && <a href={`/reports/detail?from=${addDays(singleDay, -1)}&to=${addDays(singleDay, -1)}${agentQs}`} title="Previous day">←</a>}
          <a href={`/reports/detail?days=1${agentQs}`} className={days === 1 ? "active" : ""}>Today</a>
          <a href={`/reports/detail?from=${yesterday}&to=${yesterday}${agentQs}`} className={range.from === yesterday && range.to === yesterday ? "active" : ""}>Yesterday</a>
          {[[7, "Last 7 days"], [30, "Last 30 days"]].map(([d, l]) => (
            <a key={d} href={`/reports/detail?days=${d}${agentQs}`} className={days === d ? "active" : ""}>{l}</a>
          ))}
          {singleDay && singleDay < today && <a href={`/reports/detail?from=${addDays(singleDay, 1)}&to=${addDays(singleDay, 1)}${agentQs}`} title="Next day">→</a>}
        </div>
        <form action="/reports/detail" method="get" className="range-form">
          {sp.agent && <input type="hidden" name="agent" value={sp.agent} />}
          <label>From <input type="date" name="from" defaultValue={range.from ?? ""} required /></label>
          <label>To <input type="date" name="to" defaultValue={range.to ?? ""} required /></label>
          <button type="submit" className="primary">Show</button>
        </form>
      </div>
      <div className="pills">
        {agentName && <a href={`/reports/detail?${qs}`}>← All agents</a>}
        <a href="/reports/lines">Lines &amp; companies{unset ? ` (${unset} not set)` : ""}</a>
        <a href={`/reports/export?${qs}${agentQs}`}>Download CSV</a>
      </div>

      <h2 style={{ textAlign: "center", fontSize: 26, margin: "6px 0 14px" }}>{periodTitle}</h2>
      <div style={{ overflowX: "auto", marginBottom: 18 }}>
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }} />
              {agentCols.map((a) => <th key={a} style={{ textAlign: "center", color: "#101828", fontSize: 13 }}>{names.get(a)}<div style={{ fontWeight: 400, color: "var(--muted)" }}>{exts.get(a) ?? ""}</div></th>)}
              <th style={{ textAlign: "center", color: "#101828", fontSize: 13 }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {([
              ["Inbound calls (answered)", (x: Totals) => x.inCalls, true],
              ["Inbound minutes", (x: Totals) => x.inSec, false],
              ["Outbound calls", (x: Totals) => x.outCalls, true],
              ["Outbound minutes", (x: Totals) => x.outSec, false],
              ["Total talk time", (x: Totals) => talkSec(x), true],
              ["Sent texts", null, true],
              ["Missed rings", (x: Totals) => x.missed, false],
            ] as [string, ((x: Totals) => number) | null, boolean][]).map(([rowLabel, f, bold]) => {
              const val = (a: string) => (f ? f(agg.byAgent.get(a) ?? zero()) : textsByAgent(a));
              const isTime = rowLabel.includes("minutes") || rowLabel.includes("talk time");
              const fmt = (v: number) => (isTime ? (v ? (rowLabel.includes("minutes") ? `${mins(v)} min` : hm(v)) : "–") : v || "–");
              const sumAll = agentCols.reduce((n, a) => n + val(a), 0);
              return (
                <tr key={rowLabel}>
                  <td style={{ fontWeight: bold ? 600 : 400, color: rowLabel === "Missed rings" ? "var(--muted)" : undefined }}>{rowLabel}</td>
                  {agentCols.map((a) => <td key={a} style={{ textAlign: "center", fontWeight: bold ? 700 : 400, fontSize: bold ? 16 : 14, color: rowLabel === "Missed rings" ? "var(--muted)" : undefined }}>{fmt(val(a))}</td>)}
                  <td style={{ textAlign: "center", fontWeight: 700, background: "#f9fafb" }}>{fmt(sumAll)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14, marginBottom: 28 }}>
        {companyCards.map(([c, ci]) => (
          <div key={c} className="card" style={{ margin: 0, padding: 0, overflow: "hidden" }}>
            <div style={{ background: COLORS[c] ?? "#f2f4f7", padding: "10px 16px", fontWeight: 700 }}>{c}</div>
            <div style={{ padding: "8px 16px 12px" }}>
              {[["Inbound calls", ci.inbound.size, true], ["New calls (answered)", ci.newAns.size, false], ["Existing calls (answered)", ci.existingAns.size, false]].map(([l, v, big]) => (
                <div key={String(l)} style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ fontWeight: big ? 600 : 400 }}>{l}</span>
                  <strong style={{ fontSize: big ? 20 : 16 }}>{v}</strong>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", padding: "5px 0" }}>
                <span>Sent texts</span>
                <strong style={{ fontSize: 16 }}>{[...texts].filter(([k]) => k.endsWith(`|${c}`)).reduce((n, [, v]) => n + v, 0)}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      {legs.length === 0 && texts.size === 0 ? (
        <p className="muted-s">No calls in this period. If this is the first time, open <a href="/reports/lines">Lines &amp; companies</a> and press “Load past calls”.</p>
      ) : (
        <>
      <h2>Calls and texts per agent</h2>
          <p className="muted-s" style={{ marginTop: -8 }}>Calls = answered incoming + outgoing; the small number under it is minutes talked. Hover for incoming/outgoing. "Main line (type unknown)" = calls on the company's main number with a customer who never called its New or Existing line, so we can't tell new from existing.</p>
          <div style={{ overflowX: "auto", marginBottom: 28 }}>
            <table>
              <thead>
                <tr>
                  <th rowSpan={2} style={{ textAlign: "left", verticalAlign: "bottom" }}>Agent</th>
                  {companies.map((c) => (
                    <th key={c} colSpan={unknownCompany(c) ? 2 : hasOther.get(c) ? 4 : 3} style={{ textAlign: "center", borderLeft: "2px solid var(--line)", color: "#101828", fontSize: 13 }}>{c}</th>
                  ))}
                </tr>
                <tr>
                  {companies.flatMap((c) =>
                    (unknownCompany(c) ? ["Calls", "Texts"] : ["New calls", "Existing calls", ...(hasOther.get(c) ? ["Main line (type unknown)"] : []), "Texts"]).map((h, i) => (
                      <th key={`${c}${h}`} style={{ ...r, ...(i === 0 ? { borderLeft: "2px solid var(--line)" } : {}) }}>{h}</th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {[...allAgents, "__total"].map((a) => {
                  const isTotal = a === "__total";
                  const sum = (f: (agent: string) => Totals | undefined) => {
                    const list = (isTotal ? allAgents : [a]).map(f).filter((x): x is Totals => !!x);
                    return list.length ? list.reduce((x, y) => ({ inCalls: x.inCalls + y.inCalls, inSec: x.inSec + y.inSec, outCalls: x.outCalls + y.outCalls, outConnected: x.outConnected + y.outConnected, outSec: x.outSec + y.outSec, missed: x.missed + y.missed })) : undefined;
                  };
                  const tx = (c: string) => (isTotal ? allAgents : [a]).reduce((n, ag) => n + textCount(ag, c), 0);
                  const Num = ({ t, first }: { t?: Totals; first?: boolean }) => (
                    <td style={{ ...r, ...(first ? { borderLeft: "2px solid var(--line)" } : {}), ...(t && calls(t) ? {} : { color: "#c0c5cc" }) }}
                      title={t ? `Incoming ${t.inCalls} (${mins(t.inSec)} min) · Outgoing ${t.outCalls}, ${t.outConnected} connected (${mins(t.outSec)} min)` : undefined}>
                      {t && calls(t) ? <><strong>{calls(t)}</strong><div className="muted-s" style={{ fontSize: 12 }}>{mins(talkSec(t))} min</div></> : 0}
                    </td>
                  );
                  return (
                    <tr key={a} style={isTotal ? { background: "#f9fafb" } : undefined}>
                      <td>{isTotal ? <strong>Total</strong> : <a href={`/reports/detail?${qs}&agent=${encodeURIComponent(a)}`}>{names.get(a)}</a>}</td>
                      {companies.flatMap((c) =>
                        unknownCompany(c)
                          ? [<Num key={`${c}calls`} first t={sum((ag) => cell(ag, c, "direct"))} />, <td key={`${c}tx`} style={r}>{tx(c) || <span style={{ color: "#c0c5cc" }}>0</span>}</td>]
                          : [
                              <Num key={`${c}new`} first t={sum((ag) => cell(ag, c, "new"))} />,
                              <Num key={`${c}ex`} t={sum((ag) => cell(ag, c, "existing"))} />,
                              ...(hasOther.get(c) ? [<Num key={`${c}o`} t={sum((ag) => other(ag, c))} />] : []),
                              <td key={`${c}tx`} style={r}>{tx(c) ? <strong>{tx(c)}</strong> : <span style={{ color: "#c0c5cc" }}>0</span>}</td>,
                            ],
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <details>
          <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: 16 }}>More detail: minutes, day by day, every line</summary>
          {!agentName && (
            <>
              <h2>Agents</h2>
              <table>
                <thead><tr><th style={{ textAlign: "left" }}>Agent</th>{HEAD.map((h) => <th key={h} style={r}>{h}</th>)}</tr></thead>
                <tbody>
                  {agents.map(([k, tt]) => (
                    <tr key={k}><td><a href={`/reports/detail?${qs}&agent=${encodeURIComponent(k)}`}>{names.get(k)}</a></td><Cells t={tt} /></tr>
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

          </details>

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
