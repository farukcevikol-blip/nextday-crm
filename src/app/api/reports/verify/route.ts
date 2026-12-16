import { getZoomToken } from "@/lib/zoomApi";
import { prisma } from "@/lib/db";
import { addDays } from "@/lib/calendar";
import { easternDay } from "@/lib/callReport";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Rec = Record<string, unknown>;

/**
 * Logged-in only (middleware). Zoom's own account call log for one day (?day=YYYY-MM-DD), counted
 * by direction / line / result, to double-check the Reports page against Zoom.
 */
export async function GET(req: Request) {
  const day = new URL(req.url).searchParams.get("day") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: "day=YYYY-MM-DD" }, { status: 400 });
  const token = await getZoomToken();
  const out: Rec = { day };
  // ?agents=1: each agent's own Zoom call log (GET /phone/users/{id}/call_logs), a different Zoom
  // API from the call history the report is built from, so the per-agent numbers can be checked.
  if (new URL(req.url).searchParams.get("agents")) {
    const agents = await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { name: true, zoomExtId: true } });
    const per: Rec[] = [];
    for (const a of agents) {
      const rows: Rec[] = [];
      let next = "";
      let error: string | null = null;
      for (let page = 0; page < 20; page++) {
        const qs = new URLSearchParams({ from: day, to: addDays(day, 1), page_size: "300", type: "all", ...(next ? { next_page_token: next } : {}) });
        const res = await fetch(`https://api.zoom.us/v2/phone/users/${encodeURIComponent(a.zoomExtId!)}/call_logs?${qs}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 1500));
          page--;
          continue;
        }
        if (!res.ok) {
          error = `${res.status} ${(await res.text()).slice(0, 120)}`;
          break;
        }
        const data = (await res.json()) as Rec;
        rows.push(...(((data.call_logs as Rec[] | undefined) ?? []).filter((r) => r.date_time && easternDay(new Date(String(r.date_time))) === day)));
        next = String(data.next_page_token ?? "");
        if (!next) break;
      }
      const inbound = rows.filter((r) => r.direction === "inbound");
      const outbound = rows.filter((r) => r.direction === "outbound");
      const results: Record<string, number> = {};
      for (const r of rows) results[`${r.direction} ${r.result}`] = (results[`${r.direction} ${r.result}`] ?? 0) + 1;
      per.push({
        name: a.name,
        error,
        inboundAll: inbound.length,
        inboundConnected: inbound.filter((r) => Number(r.duration) > 0).length,
        outbound: outbound.length,
        minutes: Math.round(rows.reduce((n, r) => n + (Number(r.duration) || 0), 0) / 60),
        results,
      });
    }
    return Response.json({ day, agents: per });
  }
  for (const path of ["/phone/call_history", "/phone/call_logs"]) {
    const rows: Rec[] = [];
    let next = "";
    let error: string | null = null;
    for (let page = 0; page < 30; page++) {
      const qs = new URLSearchParams({ from: day, to: day, page_size: "300", timezone: "America/New_York", ...(next ? { next_page_token: next } : {}) });
      const res = await fetch(`https://api.zoom.us/v2${path}?${qs}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500));
        page--;
        continue;
      }
      if (!res.ok) {
        error = `${res.status} ${(await res.text()).slice(0, 200)}`;
        break;
      }
      const data = (await res.json()) as Rec;
      rows.push(...(((data.call_logs ?? data.call_history) as Rec[] | undefined) ?? []));
      next = String(data.next_page_token ?? "");
      if (!next) break;
    }
    const count = (key: (r: Rec) => string) => {
      const m: Record<string, number> = {};
      for (const r of rows) m[key(r)] = (m[key(r)] ?? 0) + 1;
      return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]));
    };
    const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
    out[path] = {
      error,
      rows: rows.length,
      keys: rows[0] ? Object.keys(rows[0]) : [],
      byDirection: count((r) => s(r.direction)),
      inboundByLine: count((r) => (s(r.direction) === "inbound" ? `${s(r.callee_name)} ${s(r.callee_ext_number)} ${s(r.callee_did_number ?? r.callee_number)} | ${s(r.call_result ?? r.result)}` : "-")),
      outboundByCaller: count((r) => (s(r.direction) === "outbound" ? `${s(r.caller_name)} ${s(r.caller_ext_number)} | ${s(r.call_result ?? r.result)}` : "-")),
    };
  }
  return Response.json(out);
}
