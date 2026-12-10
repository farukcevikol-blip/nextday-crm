import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

async function addAgent(form: FormData) {
  "use server";
  const val = (k: string) => String(form.get(k) ?? "").trim() || null;
  const name = val("name");
  if (!name) return;
  await prisma.agent.create({
    data: { name, email: val("email"), zoomExtId: val("zoomExtId"), launch27Name: val("launch27Name") },
  });
  revalidatePath("/agents");
}

async function toggleAgent(form: FormData) {
  "use server";
  const id = String(form.get("id"));
  const a = await prisma.agent.findUnique({ where: { id } });
  if (a) await prisma.agent.update({ where: { id }, data: { active: !a.active } });
  revalidatePath("/agents");
}

const cell = { padding: "6px 12px", borderBottom: "1px solid #eee" };

export default async function AgentsPage() {
  const agents = await prisma.agent.findMany({ orderBy: { name: "asc" } });
  return (
    <>
      <h1>Agents</h1>
      <p>Enter each agent's name exactly as it appears in Zoom Phone. Calls are matched by that name and the Zoom extension id is saved automatically. Fill "Name in Launch27" only if Launch27 shows the name differently.</p>
      <table style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>{["Name", "Email", "Zoom extension id", "Launch27 name", "Active", ""].map((h) => <th key={h} style={{ ...cell, textAlign: "left" }}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {agents.map((a) => (
            <tr key={a.id}>
              <td style={cell}>{a.name}</td>
              <td style={cell}>{a.email ?? "–"}</td>
              <td style={cell}>{a.zoomExtId ?? "–"}</td>
              <td style={cell}>{a.launch27Name ?? "–"}</td>
              <td style={cell}>{a.active ? "yes" : "no"}</td>
              <td style={cell}>
                <form action={toggleAgent}>
                  <input type="hidden" name="id" value={a.id} />
                  <button>{a.active ? "Deactivate" : "Activate"}</button>
                </form>
              </td>
            </tr>
          ))}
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
