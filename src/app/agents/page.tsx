import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requireStaff } from "@/lib/currentUser";

export const dynamic = "force-dynamic";

/** Turn duplicate-value errors into a message on the page instead of a crash. */
async function guard(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect("/agents?error=duplicate");
    }
    throw e;
  }
}

const val = (form: FormData, k: string) => String(form.get(k) ?? "").trim() || null;

async function addAgent(form: FormData) {
  "use server";
  await requireStaff();
  const name = val(form, "name");
  if (!name) return;
  await guard(() =>
    prisma.agent.create({
      data: { name, email: val(form, "email"), launch27Name: val(form, "launch27Name") },
    }),
  );
  revalidatePath("/agents");
  redirect("/agents");
}

async function saveAgent(form: FormData) {
  "use server";
  await requireStaff();
  const id = String(form.get("id"));
  const name = val(form, "name");
  if (!name) return;
  await guard(() =>
    prisma.agent.update({
      where: { id },
      data: { name, email: val(form, "email"), launch27Name: val(form, "launch27Name") },
    }),
  );
  revalidatePath("/agents");
  redirect("/agents");
}

async function toggleAgent(form: FormData) {
  "use server";
  await requireStaff();
  const id = String(form.get("id"));
  const a = await prisma.agent.findUnique({ where: { id } });
  if (a) await prisma.agent.update({ where: { id }, data: { active: !a.active } });
  revalidatePath("/agents");
  redirect("/agents");
}

/** Delete only agents with no calls, bookings or leads; others should be deactivated to keep history. */
async function deleteAgent(form: FormData) {
  "use server";
  await requireStaff();
  const id = String(form.get("id"));
  const a = await prisma.agent.findUnique({
    where: { id },
    include: { _count: { select: { calls: true, bookings: true, leads: true } } },
  });
  if (!a) return;
  if (a._count.calls + a._count.bookings + a._count.leads > 0) {
    await prisma.agent.update({ where: { id }, data: { active: false } });
  } else {
    await prisma.agent.delete({ where: { id } });
  }
  revalidatePath("/agents");
  redirect("/agents");
}

const cell = {};

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const agents = await prisma.agent.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  return (
    <>
      <h1>Agents</h1>
      {error === "duplicate" && (
        <p style={{ color: "var(--danger)" }}>Not saved: another agent already uses that email or Launch27 name. Change it and press Save again.</p>
      )}
      <p style={{ maxWidth: 800 }}>
        Enter each agent&apos;s name exactly as it appears in Zoom Phone. Calls are matched by that name and the Zoom
        extension id is saved automatically. Fill &quot;Name in Launch27&quot; only if Launch27 shows the name differently.
        Edit a row and press Save. Delete removes an agent with no activity; an agent with calls or bookings is
        deactivated instead so their history stays.
      </p>
      <table>
        <thead>
          <tr>
            {["Name (as in Zoom)", "Email", "Name in Launch27", "Zoom ext id", "Active", ""].map((h) => (
              <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {agents.map((a) => {
            const f = `agent-${a.id}`;
            return (
              <tr key={a.id} style={{ opacity: a.active ? 1 : 0.5 }}>
                <td style={cell}><input form={f} name="name" defaultValue={a.name} required /></td>
                <td style={cell}><input form={f} name="email" defaultValue={a.email ?? ""} /></td>
                <td style={cell}><input form={f} name="launch27Name" defaultValue={a.launch27Name ?? ""} /></td>
                <td style={cell}>{a.zoomExtId ? "saved" : "–"}</td>
                <td style={cell}>{a.active ? "yes" : "no"}</td>
                <td style={{ ...cell, whiteSpace: "nowrap" }}>
                  <form id={f} action={saveAgent} style={{ display: "inline" }}>
                    <input type="hidden" name="id" value={a.id} />
                    <button>Save</button>{" "}
                    <button formAction={toggleAgent}>{a.active ? "Deactivate" : "Activate"}</button>{" "}
                    <button formAction={deleteAgent}>Delete</button>
                  </form>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h2>Add agent</h2>
      <form action={addAgent} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input name="name" placeholder="Name (as in Zoom)" required />
        <input name="email" placeholder="Email" />
        <input name="launch27Name" placeholder="Name in Launch27" />
        <button>Add</button>
      </form>
    </>
  );
}
