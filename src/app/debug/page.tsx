import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;
const cell = { padding: "4px 8px", borderBottom: "1px solid #eee", fontSize: 13 };

/** One row per Zoom record, showing just the fields used for agent matching. */
function rows(e: { event: string | null; body: unknown; createdAt: Date }) {
  const obj: Rec = (e.body as Rec)?.payload?.object ?? {};
  const list: Rec[] = obj.call_logs ?? obj.call_history ?? obj.recordings ?? [obj];
  return list.map((r) => ({
    time: e.createdAt.toLocaleTimeString("en-US", { timeZone: "America/New_York" }),
    event: (e.event ?? "").replace("phone.", ""),
    user: [obj.user_id, obj.user_name].filter(Boolean).join(" "),
    owner: r.owner ? `${r.owner.type}:${r.owner.name}` : "",
    dir: r.direction ?? "",
    caller: [r.caller_name, r.caller_ext_id, r.caller_number ?? r.caller_did_number].filter(Boolean).join(" / "),
    callee: [r.callee_name, r.callee_ext_id, r.callee_number ?? r.callee_did_number].filter(Boolean).join(" / "),
    dur: r.duration ?? "",
    result: r.call_result ?? r.result ?? "",
  }));
}

/** Last raw webhook payloads, for troubleshooting integrations. */
export default async function DebugPage() {
  const events = await prisma.webhookEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
  const zoom = events.filter((e) => e.source === "zoom").flatMap(rows);
  const cols = ["time", "event", "user", "owner", "dir", "caller", "callee", "dur", "result"] as const;
  return (
    <>
      <h1>Zoom events (summary)</h1>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{cols.map((c) => <th key={c} style={{ ...cell, textAlign: "left" }}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {zoom.map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c} style={cell}>{String(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <h2>Raw payloads</h2>
      {events.slice(0, 10).map((e) => (
        <details key={e.id} style={{ marginBottom: 12 }}>
          <summary>
            {e.createdAt.toLocaleString("en-US", { timeZone: "America/New_York" })} · {e.source} · {e.event}
          </summary>
          <pre style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>{JSON.stringify(e.body, null, 2)}</pre>
        </details>
      ))}
    </>
  );
}
