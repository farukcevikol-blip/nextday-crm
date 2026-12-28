import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { currentUser } from "@/lib/currentUser";
import { formatPhone, normalizePhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const PER = [20, 50, 100];

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; per?: string; msg?: string }> }) {
  const isAgent = (await currentUser())?.role === "AGENT";
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const status = sp.status === "inactive" ? "inactive" : sp.status === "all" ? "all" : "active";
  const per = PER.includes(Number(sp.per)) ? Number(sp.per) : 20;
  const page = Math.max(1, Number(sp.page) || 1);
  const phone = normalizePhone(q);
  const digits = q.replace(/\D/g, "");
  const where: Prisma.CustomerWhereInput = {
    ...(status === "all" ? {} : { active: status === "active" }),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            ...(phone ? [{ phone }] : digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
            { address: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (page - 1) * per,
      take: per,
      include: { _count: { select: { bookings: true } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / per));
  const link = (o: Record<string, string | number>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), status, per: String(per), page: String(page), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) });
    return `/customers?${p}`;
  };
  return (
    <>
      <h1>Customers ({total.toLocaleString("en-US")})</h1>
      {sp.msg && <p className="card" style={{ background: "#e6f6ed", borderColor: "#a6e0bf" }}>{sp.msg}</p>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <form style={{ display: "flex", gap: 8, flex: 1, minWidth: 320 }}>
          <select name="status" defaultValue={status}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </select>
          <input name="q" defaultValue={q} placeholder="Search customers (name, email, phone, address)…" style={{ flex: 1 }} />
          <input type="hidden" name="per" value={per} />
          <button>Search</button>
        </form>
        {!isAgent && <a href={`/customers/export?${new URLSearchParams({ ...(q ? { q } : {}), status })}`} className="bk-btn" style={{ padding: "8px 14px", fontSize: 14 }}>Export customers</a>}
        <a href="/customers/new" className="bk-btn" style={{ padding: "8px 14px", fontSize: 14, background: "var(--brand)" }}>＋ Add New</a>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, alignItems: "center", marginBottom: 8 }} className="pills">
        <a href={link({ page: 1 })}>«</a>
        <a href={link({ page: Math.max(1, page - 1) })}>‹</a>
        <span style={{ padding: "0 8px", fontSize: 14 }}>Page {page} of {pages.toLocaleString("en-US")}</span>
        <a href={link({ page: Math.min(pages, page + 1) })}>›</a>
        <a href={link({ page: pages })}>»</a>
        {PER.map((n) => <a key={n} href={link({ per: n, page: 1 })} className={per === n ? "active" : ""}>{n} / page</a>)}
      </div>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>City</th><th>Bookings</th></tr></thead>
        <tbody>
          {customers.map((c) => (
            <tr key={c.id}>
              <td><a href={`/customers/${c.id}`}><strong>{c.name ?? "–"}</strong></a>{!c.active && <span className="badge LOST" style={{ marginLeft: 6 }}>Inactive</span>}</td>
              <td>{c.email ?? "–"}</td>
              <td style={{ whiteSpace: "nowrap" }}>{c.phone?.startsWith("+1") ? formatPhone(c.phone) : c.phone ?? "–"}</td>
              <td>{[c.city, c.state].filter(Boolean).join(", ") || "–"}</td>
              <td>{c._count.bookings}</td>
            </tr>
          ))}
          {customers.length === 0 && <tr><td colSpan={5}>No customers found.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
