import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/currentUser";
import { importLaunch27Rows, type L27Row } from "@/lib/launch27Import";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function runImport(form: FormData) {
  "use server";
  await requireStaff();
  const file = form.get("file");
  let rows: L27Row[] = [];
  try {
    const text = file instanceof File ? await file.text() : String(form.get("json") ?? "");
    const parsed = JSON.parse(text);
    rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bookings) ? parsed.bookings : [];
  } catch {
    redirect(`/bookings/import?error=${encodeURIComponent("The file is not a Launch27 bookings file (JSON).")}`);
  }
  if (!rows.length) redirect(`/bookings/import?error=${encodeURIComponent("No bookings in the file.")}`);
  const r = await importLaunch27Rows(rows);
  for (const p of ["/scheduler", "/bookings", "/customers"]) revalidatePath(p);
  const msg = `${rows.length} in file: ${r.created} added, ${r.updated} updated, ${r.alreadyInCrm} already in the CRM, ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} errors (${r.errors.slice(0, 3).join("; ")})` : ""}`;
  redirect(`/bookings/import?done=${encodeURIComponent(msg)}`);
}

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <h1>Import bookings from Launch27</h1>
      <div className="card" style={{ maxWidth: 640 }}>
        <p className="muted-s" style={{ marginTop: 0 }}>
          Upload the Launch27 bookings file (.json) Claude made. Each customer goes on the scheduler once; recurring customers repeat
          automatically. Bookings already in the CRM are updated, not doubled. Company placeholder slots are skipped.
        </p>
        {sp.done && <p className="ok-s">✓ {sp.done}</p>}
        {sp.error && <p style={{ color: "var(--danger)" }}>⚠️ {sp.error}</p>}
        <form action={runImport} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input type="file" name="file" accept=".json,application/json" required />
          <button className="bk-btn" style={{ padding: "9px 18px" }}>Import</button>
        </form>
        <p className="muted-s"><a href="/scheduler?view=week">Open scheduler →</a></p>
      </div>
    </>
  );
}
