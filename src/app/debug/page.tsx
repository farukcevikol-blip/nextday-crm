import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { reprocessZoomEvents } from "@/lib/ingest";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;
const cell = { padding: "4px 8px", borderBottom: "1px solid #eee", fontSize: 13 };

/** Every phone number / extension / queue-like name anywhere in the record (incl. nested call_path). */
function numbersIn(r: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, key = "") => {
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v as Rec)) walk(x, k);
    } else if (typeof v === "string" || typeof v === "number") {
      const t = String(v);
      if (/^\+?\d{3,15}$/.test(t) && /number|did|ext|phone/i.test(key)) out.add(t);
      else if (/queue|path|node|name/i.test(key) && /new|service|cleaning|maid/i.test(t)) out.add(`${key}=${t}`);
    }
  };
  walk(r);
  return [...out];
}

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
    numbers: numbersIn(r).join(" "),
    fields: Object.keys(r).join(", "),
  }));
}

/** Last raw webhook payloads, for troubleshooting integrations. */
async function reprocess() {
  "use server";
  let msg: string;
  try {
    const r = await reprocessZoomEvents();
    msg = `Done: ${r.calls} call legs, ${r.recordings} recordings`;
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

export default async function DebugPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const events = await prisma.webhookEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
  const zoom = events.filter((e) => e.source === "zoom").flatMap(rows);
  const cols = ["time", "event", "user", "owner", "dir", "caller", "callee", "dur", "result", "numbers", "fields"] as const;
  return (
    <>
      <form action={reprocess} style={{ marginBottom: 16 }}>
        <button type="submit" style={{ padding: "8px 16px", fontSize: 16 }}>Reprocess Zoom events</button>
        {done && (
          <span style={{ marginLeft: 12, color: done.startsWith("Error") ? "red" : "green", fontSize: 18 }}>{done}</span>
        )}
      </form>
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
