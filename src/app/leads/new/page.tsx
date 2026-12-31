import { prisma } from "@/lib/db";
import { addLead } from "@/lib/addLead";
import { todayEastern } from "@/lib/calendar";
import { leadsSince } from "@/lib/leadReset";
import { LEAD_SOURCES } from "@/lib/leadStatus";
import { KeepForm } from "@/components/KeepForm";

export const dynamic = "force-dynamic";

const row = { display: "grid", gridTemplateColumns: "200px 1fr", gap: 12, alignItems: "center", marginBottom: 12 };

export default async function NewLead() {
  const [agents, reset] = await Promise.all([
    prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    leadsSince(),
  ]);
  const today = todayEastern();
  return (
    <>
      <h1>Add lead</h1>
      <p className="muted-s">For a lead the CRM missed. Enter a phone or an email; the rest is optional.</p>
      <KeepForm action={addLead} className="card" style={{ maxWidth: 640 }}>
        <label style={row}>Name <input name="name" maxLength={120} /></label>
        <label style={row}>Phone <input name="phone" type="tel" placeholder="(703) 555-0123" /></label>
        <label style={row}>Email <input name="email" type="email" /></label>
        <label style={row}>Date they contacted us <input name="date" type="date" defaultValue={today} min={reset ? todayEastern(reset) : undefined} max={today} required /></label>
        <label style={row}>
          Source
          <select name="source" defaultValue="OTHER">
            {LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <label style={row}>
          Agent
          <select name="agentId" defaultValue="">
            <option value="">No agent</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label style={row}>Note <textarea name="note" rows={3} maxLength={5000} /></label>
        <button type="submit" style={{ padding: "12px 24px", fontSize: 15, width: "100%" }}>Add lead</button>
      </KeepForm>
    </>
  );
}
