import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/currentUser";
import { formatPhone, normalizePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const COLORS = ["var(--brand)", "#2e90fa", "#f79009", "#9e77ed", "#ee46bc", "#15b79e", "#f04438", "#667085"];
const val = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

async function guard(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") redirect("/teams?error=duplicate");
    throw e;
  }
}

async function addTeam(form: FormData) {
  "use server";
  await requireStaff();
  const name = val(form, "name");
  if (!name) return;
  const count = await prisma.team.count();
  await guard(() =>
    prisma.team.create({ data: { name, color: val(form, "color") ?? COLORS[count % COLORS.length], sortOrder: count } }),
  );
  revalidatePath("/teams");
  redirect("/teams");
}

async function saveTeam(form: FormData) {
  "use server";
  await requireStaff();
  const name = val(form, "name");
  if (!name) return;
  await guard(() =>
    prisma.team.update({
      where: { id: String(form.get("id")) },
      data: { name, color: val(form, "color") ?? undefined, sortOrder: Number(form.get("sortOrder") ?? 0) || 0 },
    }),
  );
  revalidatePath("/teams");
  redirect("/teams");
}

async function toggleTeam(form: FormData) {
  "use server";
  await requireStaff();
  const t = await prisma.team.findUnique({ where: { id: String(form.get("id")) } });
  if (t) await prisma.team.update({ where: { id: t.id }, data: { active: !t.active } });
  revalidatePath("/teams");
  redirect("/teams");
}

async function addMember(form: FormData) {
  "use server";
  await requireStaff();
  const name = val(form, "name");
  if (!name) return;
  await prisma.teamMember.create({
    data: { name, phone: normalizePhone(val(form, "phone")), teamId: String(form.get("teamId")) },
  });
  revalidatePath("/teams");
  redirect("/teams");
}

async function removeMember(form: FormData) {
  "use server";
  await requireStaff();
  await prisma.teamMember.delete({ where: { id: String(form.get("id")) } }).catch(() => null);
  revalidatePath("/teams");
  redirect("/teams");
}

export default async function TeamsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const teams = await prisma.team.findMany({
    include: { members: { orderBy: { name: "asc" } } },
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return (
    <>
      <h1>Teams</h1>
      <div className="pills">
        <a href="/teams/performance">Performance</a>
        <a href="/teams" className="active">Manage teams</a>
      </div>
      {error === "duplicate" && <p style={{ color: "var(--danger)" }}>A team with that name already exists.</p>}
      <p style={{ color: "var(--muted)", maxWidth: 720, marginTop: -8 }}>
        Each team is a column on the Scheduler. Order controls the column order. Inactive teams are hidden from the Scheduler.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
        {teams.map((t) => {
          const f = `team-${t.id}`;
          return (
            <div key={t.id} className="card" style={{ marginBottom: 0, opacity: t.active ? 1 : 0.55, borderTop: `4px solid ${t.color}` }}>
              <form id={f} action={saveTeam} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="hidden" name="id" value={t.id} />
                <input type="color" name="color" defaultValue={t.color} style={{ width: 40, height: 36, padding: 2 }} title="Color" />
                <input name="name" defaultValue={t.name} required style={{ flex: 1, minWidth: 0, fontWeight: 600 }} />
                <input name="sortOrder" type="number" defaultValue={t.sortOrder} title="Order" style={{ width: 56, flex: "none", minWidth: 0 }} />
              </form>
              <div style={{ display: "flex", gap: 8, margin: "10px 0 14px" }}>
                <button form={f} type="submit">Save</button>
                <form action={toggleTeam}>
                  <input type="hidden" name="id" value={t.id} />
                  <button className="secondary" style={{ background: "#fff", color: "var(--text)", borderColor: "#d0d5dd" }}>
                    {t.active ? "Deactivate" : "Activate"}
                  </button>
                </form>
              </div>

              <div style={{ color: "var(--muted)", fontSize: 12, fontWeight: 600, textTransform: "uppercase", marginBottom: 6 }}>
                Members ({t.members.length})
              </div>
              {t.members.length === 0 && <p style={{ color: "var(--muted)", margin: "4px 0 10px" }}>No members yet.</p>}
              {t.members.map((m) => (
                <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                  <span>
                    <strong>{m.name}</strong>
                    {m.phone && <span style={{ color: "var(--muted)", marginLeft: 8 }}>{formatPhone(m.phone)}</span>}
                  </span>
                  <form action={removeMember}>
                    <input type="hidden" name="id" value={m.id} />
                    <button title="Remove" style={{ background: "none", border: 0, color: "var(--muted)", padding: 4 }}>✕</button>
                  </form>
                </div>
              ))}
              <form action={addMember} style={{ display: "flex", gap: 6, marginTop: 10 }}>
                <input type="hidden" name="teamId" value={t.id} />
                <input name="name" placeholder="Member name" required style={{ flex: 1, minWidth: 0 }} />
                <input name="phone" placeholder="Phone" style={{ width: 120 }} />
                <button type="submit">Add</button>
              </form>
            </div>
          );
        })}
      </div>

      <h2>Add team</h2>
      <form action={addTeam} className="card" style={{ display: "flex", gap: 8, maxWidth: 520 }}>
        <input type="color" name="color" defaultValue={COLORS[teams.length % COLORS.length]} style={{ width: 40, height: 36, padding: 2 }} />
        <input name="name" placeholder="Team name, e.g. Team 1" required style={{ flex: 1 }} />
        <button type="submit">Add team</button>
      </form>
    </>
  );
}
