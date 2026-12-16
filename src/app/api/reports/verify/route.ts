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
  // ?sms=1: who sent each text. Stored SmsLog rows per sender, and Zoom's raw sender data per agent.
  if (new URL(req.url).searchParams.get("sms")) {
    const since = new Date(`${day}T00:00:00-05:00`);
    const until = new Date(`${addDays(day, 1)}T00:00:00-05:00`);
    const logs = await prisma.smsLog.findMany({ where: { sentAt: { gte: since, lt: until } }, select: { id: true, ownerId: true, ownerName: true, lineKey: true } });
    const storedBy: Record<string, number> = {};
    for (const l of logs) storedBy[`${l.ownerId} | ${l.ownerName} | ${l.lineKey}`] = (storedBy[`${l.ownerId} | ${l.ownerName} | ${l.lineKey}`] ?? 0) + 1;
    const storedOwner = new Map(logs.map((l) => [l.id, l.ownerId]));
    const get = async (path: string, qs: Record<string, string>): Promise<Rec> => {
      for (let attempt = 0; ; attempt++) {
        const res = await fetch(`https://api.zoom.us/v2${path}?${new URLSearchParams(qs)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
        if (res.status === 429 && attempt < 6) {
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
          continue;
        }
        if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 160)}`);
        return (await res.json()) as Rec;
      }
    };
    const agents = await prisma.agent.findMany({ where: { zoomExtId: { not: null } }, select: { name: true, zoomExtId: true } });
    const per: Rec[] = [];
    for (const a of agents) {
      const r: Rec = { name: a.name, zoomId: a.zoomExtId };
      try {
        const sessions: Rec[] = [];
        let next = "";
        for (let page = 0; page < 10; page++) {
          const data = await get(`/phone/users/${encodeURIComponent(a.zoomExtId!)}/sms/sessions`, { from: day, to: day, page_size: "50", ...(next ? { next_page_token: next } : {}) });
          sessions.push(...((data.sms_sessions as Rec[] | undefined) ?? []));
          next = String(data.next_page_token ?? "");
          if (!next) break;
        }
        r.sessions = sessions.length;
        r.sessionSample = sessions.slice(0, 2);
        let out = 0;
        let storedAsThem = 0;
        const storedAsOther: Record<string, number> = {};
        const senders: Record<string, number> = {};
        const rawSenders: Rec[] = [];
        for (const s of sessions.slice(0, 40)) {
          const data = await get(`/phone/sms/sessions/${encodeURIComponent(String(s.session_id))}`, { from: day, to: addDays(day, 1), page_size: "100" });
          for (const h of (data.sms_histories as Rec[] | undefined) ?? []) {
            if (String(h.direction ?? "").toLowerCase() !== "out") continue;
            if (easternDay(new Date(String(h.date_time))) !== day) continue;
            out++;
            const snd = (h.sender ?? {}) as Rec;
            const so = (snd.owner ?? {}) as Rec;
            const key = `${so.type}:${so.id === a.zoomExtId ? "SELF" : so.id} ${snd.display_name}`;
            senders[key] = (senders[key] ?? 0) + 1;
            if (rawSenders.length < 3) rawSenders.push({ ...h, message: undefined });
            const st = storedOwner.get(String(h.message_id));
            if (st === a.zoomExtId) storedAsThem++;
            else storedAsOther[String(st)] = (storedAsOther[String(st)] ?? 0) + 1;
          }
        }
        Object.assign(r, { outInTheirSessions: out, storedAsThem, storedAsOther, senders, rawSenders });
      } catch (e) {
        r.error = (e as Error).message;
      }
      per.push(r);
    }
    return Response.json({ day, storedTotal: logs.length, storedBy, agents: per });
  }
  // ?diff=1: Zoom's inbound call log for the day vs the stored ZoomCall rows the company boxes use.
  if (new URL(req.url).searchParams.get("diff")) {
    const zoom: Rec[] = [];
    let next = "";
    for (let page = 0; page < 20; page++) {
      const qs = new URLSearchParams({ from: addDays(day, -1), to: addDays(day, 1), page_size: "300", type: "all", ...(next ? { next_page_token: next } : {}) });
      const res = await fetch(`https://api.zoom.us/v2/phone/call_logs?${qs}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
      if (!res.ok) return Response.json({ error: `${res.status} ${(await res.text()).slice(0, 200)}` });
      const data = (await res.json()) as Rec;
      zoom.push(...((data.call_logs as Rec[] | undefined) ?? []));
      next = String(data.next_page_token ?? "");
      if (!next) break;
    }
    const inDay = zoom.filter((r) => r.direction === "inbound" && easternDay(new Date(String(r.date_time))) === day);
    const stored = await prisma.zoomCall.findMany({ where: { direction: "inbound", startedAt: { gte: new Date(`${day}T00:00:00-05:00`), lt: new Date(`${addDays(day, 1)}T00:00:00-05:00`) } } });
    const storedIds = new Set(stored.map((x) => x.id));
    const zoomIds = new Set(inDay.map((r) => String(r.id)));
    return Response.json({
      day,
      zoomCount: inDay.length,
      storedCount: stored.length,
      sampleDateTime: inDay[0]?.date_time ?? null,
      missingInCrm: inDay.filter((r) => !storedIds.has(String(r.id))).map((r) => ({ id: r.id, at: r.date_time, to: r.callee_name, did: r.callee_did_number, result: r.result })),
      extraInCrm: stored.filter((x) => !zoomIds.has(x.id)).map((x) => ({ id: x.id, at: x.startedAt, line: x.lineKey, result: x.result })),
    });
  }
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
