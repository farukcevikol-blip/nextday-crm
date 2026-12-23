import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { acceptQuote } from "@/lib/quotes";
import { COMPANY, formatDate } from "@/lib/quoteTemplates";
import { attachmentUrl, isImage } from "@/lib/attachments";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your quote · Next Day Cleaning", robots: { index: false } };

const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
const card = { background: "#fff", borderRadius: 12, padding: 24, boxShadow: "0 1px 4px rgba(0,0,0,.08)", marginBottom: 16 };

export default async function CustomerQuote({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ accepted?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const q = await prisma.quote.findUnique({ where: { token }, include: { lead: true, agent: true, attachments: { select: { id: true, filename: true, mimeType: true }, orderBy: { createdAt: "asc" } } } });
  if (!q) notFound();
  if (!q.viewedAt) await prisma.quote.update({ where: { id: q.id }, data: { viewedAt: new Date() } });

  const date = formatDate(q.serviceDate);
  const home = [q.bedrooms != null && `${q.bedrooms} bedroom`, q.bathrooms != null && `${q.bathrooms} bathroom`]
    .filter(Boolean)
    .join(", ");
  const rows: [string, string][] = [["Service", q.service]];
  if (q.package) rows.push(["Package", q.package]);
  rows.push(["Frequency", q.frequency]);
  if (home) rows.push(["Home", home]);
  if (date) rows.push(["Preferred date", date]);
  const tel = COMPANY.phone.replace(/[^\d+]/g, "");
  const approved = Boolean(q.acceptedAt || sp.accepted);

  return (
    <div style={{ position: "fixed", inset: 0, overflow: "auto", background: "#f5f6f8", zIndex: 10 }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui, sans-serif", color: "#1d1d1f" }}>
        <img src="/logo.webp" alt={COMPANY.name} style={{ width: 170, height: "auto", display: "block", margin: "4px 0 20px" }} />
        <div style={card}>
          <div style={{ color: "#666" }}>Quote for {q.lead.name ?? "you"}</div>
          <div style={{ fontSize: 40, fontWeight: 700, margin: "8px 0 16px" }}>{money(Number(q.price))}</div>
          <table className="plain" style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k}>
                  <td style={{ padding: "8px 0", color: "#666", borderTop: "1px solid #eee" }}>{k}</td>
                  <td style={{ padding: "8px 0", textAlign: "right", fontWeight: 600, borderTop: "1px solid #eee" }}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {q.notes && <p style={{ whiteSpace: "pre-wrap", marginTop: 16 }}>{q.notes}</p>}
        </div>
        {q.attachments.length > 0 && (
          <div style={card}>
            <div style={{ fontWeight: 600, marginBottom: 12 }}>Attachments</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
              {q.attachments.filter((a) => isImage(a.mimeType)).map((a) => (
                <a key={a.id} href={attachmentUrl("", token, a.id)} target="_blank">
                  <img src={attachmentUrl("", token, a.id)} alt={a.filename} style={{ width: "100%", height: 120, objectFit: "cover", borderRadius: 8, display: "block" }} />
                </a>
              ))}
            </div>
            {q.attachments.filter((a) => !isImage(a.mimeType)).map((a) => (
              <a
                key={a.id}
                href={attachmentUrl("", token, a.id)}
                target="_blank"
                style={{ display: "block", marginTop: 10, padding: 12, border: "1px solid #e4e7ec", borderRadius: 8, color: "#1d1d1f", textDecoration: "none" }}
              >
                📄 {a.filename}
              </a>
            ))}
          </div>
        )}
        <div style={card}>
          {approved ? (
            <p style={{ fontSize: 18, margin: 0 }}>
              ✅ <strong>Thank you! Your quote is approved.</strong> We will call you shortly to confirm your appointment.
            </p>
          ) : (
            <form action={acceptQuote}>
              <input type="hidden" name="token" value={token} />
              <button
                type="submit"
                style={{ width: "100%", padding: 16, fontSize: 18, fontWeight: 700, color: "#fff", background: "var(--brand)", border: 0, borderRadius: 10, cursor: "pointer" }}
              >
                Approve quote
              </button>
            </form>
          )}
          <a
            href={`tel:${tel}`}
            style={{ display: "block", textAlign: "center", marginTop: 12, padding: 14, border: "1px solid #ccc", borderRadius: 10, color: "#1d1d1f", textDecoration: "none" }}
          >
            📞 Call us: {COMPANY.phone}
          </a>
        </div>
        <p style={{ color: "#888", fontSize: 13, textAlign: "center" }}>
          {q.agent ? `Prepared by ${q.agent.name.split(/\s+/)[0]} · ` : ""}
          {q.createdAt.toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "medium" })}
        </p>
      </div>
    </div>
  );
}
