import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { toCsv } from "@/lib/customerCsv";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim();
  const status = sp.get("status") ?? "active";
  const where: Prisma.CustomerWhereInput = {
    ...(status === "all" ? {} : { active: status !== "inactive" }),
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/\D/g, "") || q } }] } : {}),
  };
  const rows = await prisma.customer.findMany({ where, orderBy: { name: "asc" } });
  const csv = toCsv(
    ["Name", "Email", "Phone", "Address", "City", "State", "Zip", "Notes", "Active", "Source"],
    rows.map((c) => [c.name, c.email, c.phone, c.address, c.city, c.state, c.zip, c.notes, c.active ? "yes" : "no", c.source]),
  );
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers.csv"` },
  });
}
