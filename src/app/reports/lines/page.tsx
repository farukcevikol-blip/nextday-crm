import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/currentUser";
import { formatPhone } from "@/lib/phone";
import { backfillCallLegs, COMPANIES, KINDS, syncZoomCallHistory, syncZoomSms } from "@/lib/callReport";
import { addDays, todayEastern } from "@/lib/calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function saveLine(form: FormData) {
  "use server";
  await requireStaff();
  const key = String(form.get("key") ?? "");
  const company = String(form.get("company") ?? "").trim() || null;
  const kind = String(form.get("kind") ?? "") || null;
  if (key) await prisma.phoneLine.update({ where: { key }, data: { company, kind } });
  revalidatePath("/reports/lines");
}

async function loadPast() {
  "use server";
  await requireStaff();
  let msg: string;
  try {
    msg = `Loaded ${await backfillCallLegs()} past call legs`;
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/reports/lines?done=${encodeURIComponent(msg)}`);
}

async function syncZoom() {
  "use server";
  await requireStaff();
  let msg: string;
  try {
    const today = todayEastern();
    const r = await syncZoomCallHistory(addDays(today, -29), today);
    msg = r.error ? `Error from Zoom: ${r.error}` : `Synced ${r.stored} call legs from Zoom (last 30 days)`;
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/reports/lines?done=${encodeURIComponent(msg)}`);
}

async function syncTexts() {
  "use server";
  await requireStaff();
  let msg: string;
  try {
    const today = todayEastern();
    const r = await syncZoomSms(addDays(today, -29), today);
    msg = r.error ? `Error from Zoom: ${r.error}` : `Synced ${r.stored} sent texts from Zoom (${r.sessionsRead} of ${r.sessions} conversations${r.finished ? "" : " — press again to continue"})`;
  } catch (e) {
    msg = `Error: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`;
  }
  redirect(`/reports/lines?done=${encodeURIComponent(msg)}`);
}

/** Map each Zoom call queue / phone number to a company and customer type for the Reports page. */
export default async function LinesPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const lines = await prisma.phoneLine.findMany({ orderBy: [{ company: "asc" }, { key: "asc" }] });
  const counts = await prisma.callLeg.groupBy({ by: ["lineKey"], _count: { _all: true } });
  const countBy = new Map(counts.map((c) => [c.lineKey, c._count._all]));
  const owners = await prisma.callLeg.groupBy({ by: ["lineKey", "ownerName"], _count: { _all: true } });
  const ownersBy = new Map<string, string[]>();
  for (const o of owners.sort((a, b) => b._count._all - a._count._all)) {
    if (!o.ownerName) continue;
    const list = ownersBy.get(o.lineKey) ?? [];
    if (list.length < 3) list.push(o.ownerName);
    ownersBy.set(o.lineKey, list);
  }
  const companies = [...new Set([...COMPANIES, ...lines.map((l) => l.company).filter((c): c is string => !!c)])];
  const total = counts.reduce((s, c) => s + c._count._all, 0);
  const shown = lines.filter((l) => l.key !== "internal");

  return (
    <>
      <p><a href="/reports">← Reports</a></p>
      <h1>Lines &amp; companies</h1>
      <p className="muted-s" style={{ marginTop: -8 }}>
        Every Zoom call queue and phone number seen in calls. Choose the company and the type for each one; the Reports page counts calls by these.
        New lines appear here by themselves with a first guess. Agent direct lines are shared by all companies: such a call counts for the company whose
        New/Existing line that customer called before (or Next Day when the transcript says “Next Day”).
      </p>
      <form action={loadPast} style={{ margin: "12px 0 18px" }}>
        <button type="submit" className="primary">Load past calls</button>{" "}
        <span className="muted-s">Reads the stored Zoom events once (safe: changes no leads). {total} call legs stored.</span>
      </form>
      <form action={syncZoom} style={{ margin: "-8px 0 18px" }}>
        <button type="submit">Sync from Zoom (last 30 days)</button>{" "}
        <span className="muted-s">Fills calls Zoom did not send. Also runs every night.</span>
      </form>
      <form action={syncTexts} style={{ margin: "-8px 0 18px" }}>
        <button type="submit">Sync texts from Zoom (last 30 days)</button>{" "}
        <span className="muted-s">Fills texts sent from Zoom Phone. Also runs every night.</span>
        {done && <div style={{ marginTop: 8, color: done.startsWith("Error") ? "var(--danger)" : "#027a48", fontWeight: 600 }}>{done}</div>}
      </form>
      <datalist id="companies">{companies.map((c) => <option key={c} value={c} />)}</datalist>
      {shown.length === 0 ? (
        <p className="muted-s">No lines yet. Press “Load past calls”.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Queue / number</th>
              <th style={{ textAlign: "left" }}>Used by</th>
              <th style={{ textAlign: "right" }}>Calls</th>
              <th style={{ textAlign: "left" }}>Company</th>
              <th style={{ textAlign: "left" }}>Type</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.key} style={!l.company && l.kind !== "direct" && l.kind !== "ignore" ? { background: "#fffaeb" } : undefined}>
                <td>
                  <strong>{l.key.startsWith("n:") ? formatPhone(l.key.slice(2)) : l.name}</strong>
                  <div className="muted-s" style={{ fontSize: 12 }}>{l.key.startsWith("q:") ? "Call queue" : "Phone number"}</div>
                </td>
                <td className="muted-s" style={{ whiteSpace: "normal", maxWidth: 260 }}>{(ownersBy.get(l.key) ?? []).join(", ")}</td>
                <td style={{ textAlign: "right" }}>{countBy.get(l.key) ?? 0}</td>
                <td colSpan={3}>
                  <form action={saveLine} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input type="hidden" name="key" value={l.key} />
                    <input name="company" list="companies" defaultValue={l.company ?? ""} placeholder={l.kind === "direct" ? "Shared (any company)" : "Company"} style={{ width: 190 }} />
                    <select name="kind" defaultValue={l.kind ?? ""}>
                      <option value="">Not set</option>
                      {KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                    <button type="submit">Save</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
