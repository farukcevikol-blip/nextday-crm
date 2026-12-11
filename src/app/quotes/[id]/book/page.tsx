import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { convertToBooking } from "@/lib/bookings";
import { dateToDay, startTimes, todayEastern } from "@/lib/calendar";

export const dynamic = "force-dynamic";

const row = { display: "grid", gridTemplateColumns: "180px 1fr", gap: 12, alignItems: "center", marginBottom: 12 };

export default async function BookQuote({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const [q, teams] = await Promise.all([
    prisma.quote.findUnique({ where: { id }, include: { lead: true, booking: true } }),
    prisma.team.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  if (!q) notFound();
  if (q.booking && q.booking.status !== "CANCELLED") redirect(`/quotes/${id}`);
  const date = q.serviceDate ? dateToDay(q.serviceDate) : todayEastern();
  const hours = q.service.startsWith("Deep") || q.service.startsWith("Move") ? 4 : 3;

  return (
    <>
      <h1>Convert to booking</h1>
      <p>
        {q.lead.name ?? q.lead.phone ?? q.lead.email} · {q.service} · {q.frequency} · ${Number(q.price)}
      </p>
      {sp.error && <p style={{ color: "#b00020" }}>⚠️ {sp.error}</p>}
      <form action={convertToBooking} className="card" style={{ maxWidth: 600 }}>
        <input type="hidden" name="quoteId" value={q.id} />
        <label style={row}>Date <input name="date" type="date" required defaultValue={date} /></label>
        <label style={row}>
          Start time
          <select name="startMin" defaultValue={540}>
            {startTimes(6, 20).map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </select>
        </label>
        <label style={row}>Hours <input name="hours" type="number" min={0.5} max={12} step={0.5} defaultValue={hours} required /></label>
        <label style={row}>
          Team
          <select name="teamId" defaultValue="">
            <option value="">Not assigned yet</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label style={row}>Price ($) <input name="amount" inputMode="decimal" defaultValue={Number(q.price)} /></label>
        <label style={row}>Address <input name="address" placeholder="Street, city, ZIP" /></label>
        <label style={row}>Notes for the team <textarea name="notes" rows={3} defaultValue={q.notes ?? ""} /></label>
        <button type="submit" style={{ padding: "12px 24px", fontSize: 15, width: "100%" }}>Book &amp; put on schedule</button>
        <p style={{ fontSize: 13, color: "#667085", marginBottom: 0 }}>
          The lead becomes Booked and the job shows on the Scheduler. If the same booking is later created in Launch27, it is linked to this one (not counted twice).
        </p>
      </form>
    </>
  );
}
