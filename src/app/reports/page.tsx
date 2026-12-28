import { addDays, isDate, label, todayEastern } from "@/lib/calendar";
import { parseRange } from "@/lib/dateRange";
import { agentTotalsMin, loadReport, MIN_REPORT_CALL_SEC, syncZoomAccountCalls, talkSec, zero } from "@/lib/callReport";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const COMPANIES: [string, string][] = [
  ["Fast Maid", "#dbe8fb"],
  ["Next Day Cleaning", "#dcf1dc"],
  ["Noble", "#f9d9d9"],
];

/** Daily report, like the office's Excel sheet: one day, agents as columns, three company boxes. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const sp = await searchParams;
  const today = todayEastern();
  const day = isDate(sp.day) && sp.day <= today ? sp.day : today;
  const { since, until } = parseRange({ from: day, to: day });
  // Company inbound boxes come from Zoom's account call log. Fetch it fresh for today (and for a
  // past day that was never fetched), so the boxes match Zoom without pressing a Sync button.
  const fetched = day === today ? 0 : await prisma.zoomCall.count({ where: { startedAt: { gte: since, lt: until }, customerNumber: { not: null } } });
  if (!fetched) {
    await Promise.race([
      syncZoomAccountCalls(day, addDays(day, 1)).catch((e) => console.error("reports: zoom call log", e)),
      new Promise((r) => setTimeout(r, 25_000)),
    ]);
  }
  const { names, exts, texts, agg, lines } = await loadReport(since, until);

  const textsOf = (a: string) => [...texts].filter(([k]) => k.startsWith(`${a}|`)).reduce((n, [, v]) => n + v, 0);
  const agents = [...new Set([...agg.byAgent.keys(), ...[...texts.keys()].map((k) => k.split("|")[0])])].sort(
    (a, b) => (Number(exts.get(a)) || 9999) - (Number(exts.get(b)) || 9999) || (names.get(a) ?? "").localeCompare(names.get(b) ?? ""),
  );
  // Office rule: calls under 30 seconds are spam and are not counted for agents.
  const byAgent = agentTotalsMin(agg.merged, MIN_REPORT_CALL_SEC);
  const rows: [string, (a: string) => number, (v: number) => string][] = [
    ["Inbound calls", (a) => (byAgent.get(a) ?? zero()).inCalls, String],
    ["Outbound calls", (a) => (byAgent.get(a) ?? zero()).outCalls, String],
    ["Talk minutes", (a) => talkSec(byAgent.get(a) ?? zero()), (s) => String(Math.round(s / 60))],
    ["Sent texts", textsOf, String],
  ];
  const cell = { textAlign: "center" as const, fontSize: 17, fontWeight: 700 };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, margin: "4px 0 22px" }}>
        <a href={`/reports?day=${addDays(day, -1)}`} style={{ fontSize: 24, textDecoration: "none" }} title="Previous day">←</a>
        <h1 style={{ margin: 0, fontSize: 30 }}>{label(day, { month: "numeric", day: "numeric", year: "numeric" })}</h1>
        {day < today ? <a href={`/reports?day=${addDays(day, 1)}`} style={{ fontSize: 24, textDecoration: "none" }} title="Next day">→</a> : <span style={{ width: 24 }} />}
        <form action="/reports" method="get" style={{ marginLeft: 12 }}>
          <input type="date" name="day" defaultValue={day} max={today} />
          <button type="submit" style={{ marginLeft: 6 }}>Go</button>
        </form>
      </div>

      {agents.length === 0 ? (
        <p className="muted-s" style={{ textAlign: "center" }}>No calls on this day.</p>
      ) : (
        <div style={{ overflowX: "auto", marginBottom: 28 }}>
          <table>
            <thead>
              <tr>
                <th />
                {agents.map((a) => (
                  <th key={a} style={{ textAlign: "center", color: "#101828", fontSize: 13, textTransform: "none" }}>
                    {names.get(a)}
                    <div style={{ fontWeight: 400, color: "var(--muted)" }}>{exts.get(a) ?? ""}</div>
                  </th>
                ))}
                <th style={{ textAlign: "center", color: "#101828", fontSize: 13 }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([rowLabel, val, fmt]) => (
                <tr key={rowLabel}>
                  <td style={{ fontWeight: 600 }}>{rowLabel}</td>
                  {agents.map((a) => {
                    const v = val(a);
                    return <td key={a} style={{ ...cell, color: v ? undefined : "#c0c5cc" }}>{v ? fmt(v) : "–"}</td>;
                  })}
                  <td style={{ ...cell, background: "#f9fafb" }}>{fmt(agents.reduce((n, a) => n + val(a), 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
        {COMPANIES.map(([c, color]) => {
          const ci = agg.companyIn.get(c);
          return (
            <div key={c} className="card" style={{ margin: 0, padding: 0, overflow: "hidden" }}>
              <div style={{ background: color, padding: "10px 16px", fontWeight: 700, fontSize: 16 }}>{c}</div>
              {([
                ["Inbound calls", ci?.inbound.size ?? 0],
                ["New calls", ci?.newAns.size ?? 0],
                ["Existing calls", ci?.existingAns.size ?? 0],
                ["No menu choice", (ci?.inbound.size ?? 0) - (ci?.newAns.size ?? 0) - (ci?.existingAns.size ?? 0)],
              ] as const)
                .map(([l, v]) => (
                <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "10px 16px", borderTop: "1px solid var(--line)" }}>
                  <span>
                    {l}
                    {l === "Inbound calls" && ci && ci.calls > v && <span className="muted-s" style={{ marginLeft: 8 }}>{ci.calls} calls in total</span>}
                  </span>
                  <strong style={{ fontSize: 20 }}>{v}</strong>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <p className="muted-s" style={{ marginTop: 28, textAlign: "center" }}>
        Company boxes: a customer who calls several times in a day is counted once, by the first line they reached. Someone who called the Existing line first is not a new call, even if the New line picked up.
        <br />
        Agent calls under {MIN_REPORT_CALL_SEC} seconds are not counted (spam).
        <br />
        <a href={`/reports/detail?from=${day}&to=${day}`}>Detailed report</a> · <a href={`/reports/export?from=${day}&to=${day}`}>Download CSV</a> · <a href="/reports/lines">Lines &amp; companies</a>
      </p>
    </>
  );
}
