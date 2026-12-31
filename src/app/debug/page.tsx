import { checkLeadsAgainstLaunch27, markExistingCustomerLeadsAll, recheckExistingLeads } from "@/lib/existingLeads";
import { linkEarlierCallsAll } from "@/lib/earlierCalls";
import { repairEmailLeads } from "@/lib/repairEmailLeads";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/currentUser";
import { callScope } from "@/lib/zoom";
import { reprocessZoomEvents } from "@/lib/ingest";
import { recoverMissedCalls } from "@/lib/recoverCalls";
import { backfillDirectCalls, retryDirectCalls } from "@/lib/directCalls";
import { backfillLaunch27Schedule } from "@/lib/launch27Schedule";
import { easternMidnight } from "@/lib/dateRange";
import { todayEastern } from "@/lib/calendar";
import { normalizeLaunch27Body } from "@/lib/launch27";
import { linkAllLaunch27Bookings } from "@/lib/leadBookings";
import { launch27ApiConfigured, repairLaunch27Backfill, syncLaunch27FromApi } from "@/lib/launch27Api";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;
const cell = { fontSize: 13 };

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
    handler: [r.handler_name, r.handler_ext_number].filter(Boolean).join(" / "),
    operator: [r.operator_name, r.operator_ext_number].filter(Boolean).join(" / "),
    crm: r.owner ? "" : callScope(r, r.direction === "outbound" ? "outbound" : "inbound"),
  }));
}

/** Last raw webhook payloads, for troubleshooting integrations. */
async function reprocess() {
  "use server";
  await requireAdmin();
  let msg: string;
  try {
    const r = await reprocessZoomEvents();
    msg = `Done: ${r.calls} call legs, ${r.recordings} recordings`;
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

async function retryDirect() {
  "use server";
  await requireAdmin();
  const n = await retryDirectCalls();
  redirect(`/debug?done=${encodeURIComponent(`Checked ${n} direct-line calls`)}`);
}

/** After the CRM was down: calls Zoom could not deliver. "find" only counts them, "add" puts them in. */
async function missedCalls(form: FormData) {
  "use server";
  await requireAdmin();
  const add = form.get("do") === "add";
  let msg: string;
  try {
    const r = await recoverMissedCalls({ add });
    const at = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" });
    msg =
      `${r.read} Zoom calls read (last 3 days), ${r.nextDay} are Next Day calls, ${r.missing} of them were missing` +
      (r.first && r.last ? ` (${at(r.first)} to ${at(r.last)})` : "") +
      (add ? `: ${r.added} added, ${r.newLeads} new leads` : ". Nothing was changed") +
      (r.errors.length ? `. Problems: ${r.errors.slice(0, 2).join("; ")}` : "");
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

async function backfillDirect() {
  "use server";
  await requireAdmin();
  const n = await backfillDirectCalls();
  redirect(`/debug?done=${encodeURIComponent(`Checked ${n} past direct-line calls (last 7 days)`)}`);
}

async function scheduleSinceDec14() {
  "use server";
  await requireAdmin();
  const r = await backfillLaunch27Schedule(new Date("2026-12-14T05:00:00Z"));
  redirect(`/debug?done=${encodeURIComponent(`Launch27 bookings since Dec 14 re-read (prices, times, teams): ${r.created} added, ${r.updated} updated, ${r.skipped} skipped`)}`);
}

async function repairBackfill() {
  "use server";
  await requireAdmin();
  let msg: string;
  try {
    const r = await repairLaunch27Backfill();
    msg = `Fixed: ${r.flags} new/existing flags, ${r.dates} booked-on dates, ${r.unlinked} existing customers taken off leads, ${r.bookedDates} lead booked dates`;
  } catch (err) {
    msg = `Repair failed: ${err instanceof Error ? err.message : String(err)}`;
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

async function recheckRepeats() {
  "use server";
  await requireAdmin();
  let msg: string;
  try {
    const r = await repairLaunch27Backfill({ flagsOnly: true });
    msg = `Re-checked Launch27 bookings: ${r.flags} changed (new customer / repeat visit / date change)`;
  } catch (err) {
    msg = `Re-check failed: ${err instanceof Error ? err.message : String(err)}`;
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

async function readLaunch27Now() {
  "use server";
  await requireAdmin();
  let msg: string;
  if (!launch27ApiConfigured()) msg = "Launch27 login not set: add LAUNCH27_EMAIL and LAUNCH27_PASSWORD in Vercel, then redeploy";
  else {
    try {
      const r = await syncLaunch27FromApi({ deadlineMs: 240_000 });
      const l = await linkAllLaunch27Bookings();
      msg = `Launch27 read: ${r.checked} bookings checked, ${r.created} new, ${r.updated} changed, ${r.cancelled} cancelled, ${r.completed} completed, ${r.recurringCustomers} of recurring customers no longer counted; ${l.linked} leads → Booked`;
    } catch (e) {
      msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
    }
  }
  redirect(`/debug?done=${encodeURIComponent(msg)}`);
}

async function linkBookedLeads() {
  "use server";
  await requireAdmin();
  const r = await linkAllLaunch27Bookings();
  redirect(`/debug?done=${encodeURIComponent(`Checked ${r.checked} leads: ${r.linked} were booked in Launch27 → now Booked`)}`);
}

async function markExisting() {
  "use server";
  await requireAdmin();
  const r = await markExistingCustomerLeadsAll();
  redirect(`/debug?done=${encodeURIComponent(`Checked ${r.bookings} existing-customer bookings: ${r.leads} leads → Booked, source Existing`)}`);
}

async function checkExisting() {
  "use server";
  await requireAdmin();
  const r = await checkLeadsAgainstLaunch27({ deadlineMs: 240_000 });
  redirect(`/debug?done=${encodeURIComponent(`Checked ${r.checked} leads in Launch27: ${r.existing} existing customers${r.left ? `, ${r.left} left (press again)` : ""}${r.errors ? `, ${r.errors} errors` : ""}`)}`);
}

async function recheckExisting() {
  "use server";
  await requireAdmin();
  const r = await recheckExistingLeads({ deadlineMs: 240_000 });
  redirect(`/debug?done=${encodeURIComponent(`Re-checked ${r.checked} Existing customer leads: ${r.restored} were not → status given back, ${r.stillExisting} still existing${r.left ? `, ${r.left} left (press again)` : ""}`)}`);
}

async function linkCalls() {
  "use server";
  await requireAdmin();
  const r = await linkEarlierCallsAll();
  redirect(`/debug?done=${encodeURIComponent(`Earlier Zoom calls put on ${r.leads} leads (${r.calls} calls)`)}`);
}

async function fixEmailLeads() {
  "use server";
  await requireAdmin();
  const r = await repairEmailLeads();
  redirect(`/debug?done=${encodeURIComponent(`Read ${r.emails} lead emails again: ${r.merged} duplicate leads merged, ${r.fixed} leads corrected, ${r.replies} own replies marked as sent`)}`);
}

/** Show the leads hidden by "start Leads fresh" again, or hide them again. */
async function toggleLeadReset() {
  "use server";
  await requireAdmin();
  const r = await prisma.leadReset.findUnique({ where: { id: "default" } });
  if (r) await prisma.leadReset.update({ where: { id: "default" }, data: { active: !r.active } });
  redirect(`/debug?done=${encodeURIComponent(!r ? "No Leads start date is set" : r.active ? "Old leads are shown again" : "Old leads are hidden again")}`);
}

async function scheduleToday() {
  "use server";
  await requireAdmin();
  const r = await backfillLaunch27Schedule(easternMidnight(todayEastern()));
  redirect(`/debug?done=${encodeURIComponent(`Launch27 bookings today: ${r.created} added to scheduler, ${r.updated} updated, ${r.skipped} skipped`)}`);
}

export const maxDuration = 300;

export default async function DebugPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const leadReset = await prisma.leadReset.findUnique({ where: { id: "default" } });
  const events = await prisma.webhookEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 });
  const zoom = events.filter((e) => e.source === "zoom").flatMap(rows);
  const l27 = await prisma.webhookEvent.findMany({ where: { source: "launch27" }, orderBy: { createdAt: "desc" }, take: 20 });
  const direct = await prisma.zoomPending.groupBy({ by: ["status"], _count: { _all: true } });
  const directErr = await prisma.zoomPending.findFirst({ where: { status: "waiting", error: { not: null } }, orderBy: { updatedAt: "desc" }, select: { error: true } });
  const matched = await prisma.zoomPending.findMany({ where: { status: "matched" }, orderBy: { updatedAt: "desc" }, take: 10, select: { callId: true, snippet: true, updatedAt: true } });
  const cols = ["time", "event", "user", "owner", "dir", "caller", "callee", "dur", "result", "handler", "operator", "crm"] as const;
  return (
    <>
      <form action={reprocess} style={{ marginBottom: 16 }}>
        <button type="submit" style={{ padding: "8px 16px", fontSize: 16 }}>Reprocess Zoom events</button>
        {done && (
          <span style={{ marginLeft: 12, color: done.startsWith("Error") ? "red" : "green", fontSize: 18 }}>{done}</span>
        )}
      </form>
      <h1>Agents&apos; direct-line calls</h1>
      <p style={{ color: "var(--muted)", marginTop: -8 }}>
        Calls an agent made or took on a non-Next-Day line. The recording is transcribed; if the agent says &quot;Next Day&quot; the call is added to the CRM.
        {" "}{direct.map((d) => `${d.status}: ${d._count._all}`).join(" · ") || "None yet."}
        {directErr?.error ? ` · Last problem: ${directErr.error}` : ""}
      </p>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <form action={retryDirect}><button type="submit">Check waiting calls again</button></form>
        <form action={backfillDirect}><button type="submit">Find past direct-line calls (7 days)</button></form>
        <form action={missedCalls}><button type="submit" name="do" value="find">Find missed Next Day calls (last 3 days)</button></form>
        <form action={missedCalls}><button type="submit" name="do" value="add">Add missed Next Day calls to Leads</button></form>
        <form action={scheduleToday}><button type="submit">Put today&apos;s Launch27 bookings on the scheduler</button></form>
        <form action={readLaunch27Now}><button type="submit">Read Launch27 now (no Zapier)</button></form>
        <form action={recheckRepeats}><button type="submit">Re-check Launch27 bookings (repeat visits, date changes)</button></form>
        <form action={repairBackfill}><button type="submit">Fix Dec 22 Launch27 read (booked dates, new vs existing)</button></form>
        <form action={linkBookedLeads}><button type="submit">Mark leads booked in Launch27 as Booked</button></form>
        <form action={recheckExisting}><button type="submit">Re-check Existing customer leads (fix wrong ones)</button></form>
        <form action={checkExisting}><button type="submit">Check all lead numbers in Launch27 (existing customers)</button></form>
        <form action={markExisting}><button type="submit">Mark leads of existing customers who booked (last 30 days)</button></form>
        <form action={toggleLeadReset}><button type="submit">{leadReset?.active ? "Show old leads again" : "Hide old leads (start fresh)"}</button></form>
        <form action={linkCalls}><button type="submit">Put earlier Zoom calls on leads (last 3 weeks)</button></form>
        <form action={fixEmailLeads}><button type="submit">Fix email leads (merge duplicates, last 30 days)</button></form>
        <form action={scheduleSinceDec14}><button type="submit">Re-read Launch27 bookings since Dec 14 (prices, times)</button></form>
      </div>
      {matched.length > 0 && (
        <table style={{ marginBottom: 24 }}>
          <tbody>{matched.map((m) => <tr key={m.callId}><td style={{ whiteSpace: "nowrap" }}>{m.updatedAt.toLocaleString("en-US", { timeZone: "America/New_York" })}</td><td>{m.snippet}</td></tr>)}</tbody>
        </table>
      )}
      {(() => {
        // Field names of the latest Launch27 booking (scheduling fields shown with values).
        const b = l27.find((w) => w.event === "booking_created" && w.body && typeof w.body === "object");
        if (!b) return null;
        const body = b.body as Record<string, unknown>;
        const show = /date|time|team|freq|hour|duration|length|arriv|city|state|zip|service|extra|status|crew|provider|staff|assign|price|adjust|discount|tip|total|amount|subtotal|estimate/i;
        const hide = /card|cc_|cvv|cvc|note|comment|token|secret|password/i;
        return (
          <details>
            <summary>Launch27 booking fields (latest booking)</summary>
            <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
              {Object.entries(body).map(([k, v]) => `${k}: ${show.test(k) && !hide.test(k) ? JSON.stringify(v)?.slice(0, 300) : typeof v}`).join("\n")}
            </pre>
          </details>
        );
      })()}
      <h1>Launch27 events</h1>
      <p style={{ color: "var(--muted)", marginTop: -8 }}>
        "Created by" must match an agent's "Name in Launch27" (Agents page) for the booking to count for that agent.
        If it doesn't match, the booking goes to the agent who handled the lead.
      </p>
      <table>
        <thead>
          <tr>{["Time", "Event", "Customer", "Created by", "Amount"].map((h) => <th key={h} style={{ textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {l27.map((e) => {
            const b = normalizeLaunch27Body(e.body, e.event) as Record<string, unknown>;
            return (
              <tr key={e.id}>
                <td>{e.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" })}</td>
                <td>{e.event}</td>
                <td>{String(b.customer_name ?? "")}</td>
                <td><strong>{String(b.created_by ?? "–")}</strong></td>
                <td>{b.amount != null ? `$${String(b.amount)}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h1 style={{ marginTop: 28 }}>Zoom events (summary)</h1>
      <table>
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
