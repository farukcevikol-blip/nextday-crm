import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { sendCustomerEmail } from "@/lib/customerMessages";
import { emailConfigured } from "@/lib/messaging";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = {
  sent: ["Sent", "BOOKED"],
  test: ["Test mode (not sent)", "NEW"],
  failed: ["Failed", "LOST"],
  blocked: ["Not sent", "LOST"],
  received: ["Received", "QUOTED"],
};

export default async function CustomerEmails({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) notFound();
  const messages = await prisma.message.findMany({
    where: { channel: "email", OR: [{ customerId: c.id }, ...(c.leadId ? [{ leadId: c.leadId }] : [])] },
    orderBy: { createdAt: "desc" },
  });

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <a href="/customers" style={{ color: "inherit" }}>Customers</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}>
          / <a href={`/customers/${c.id}`} style={{ color: "inherit" }}>{c.name ?? "Customer"}</a> / Emails
        </span>
      </h1>
      <p className="muted-s" style={{ marginTop: -6 }}>
        {c.email ?? "No email yet"}
        {c.phone && ` · ${formatPhone(c.phone)}`}
        {" · "}<a href={`/customers/${c.id}/texts`}>Texts</a>
      </p>
      {!emailConfigured() && (
        <p className="card" style={{ background: "#fffaeb", borderColor: "#fedf89", maxWidth: 720 }}>
          Test mode: Resend is not connected yet, so emails are saved here but not sent to the customer.
        </p>
      )}

      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ Not sent: {sp.error}</p>}
      <form action={sendCustomerEmail} className="card chat-form" style={{ maxWidth: 820 }}>
        <input type="hidden" name="customerId" value={c.id} />
        <input name="subject" placeholder="Subject" maxLength={200} required disabled={!c.email} style={{ width: "100%", boxSizing: "border-box", marginBottom: 8 }} />
        <textarea name="body" rows={5} placeholder={c.email ? "Write your email…" : "Add the customer's email with Edit Contact Info first"} required disabled={!c.email} />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
          <span className="muted-s">From info@nextdaycleaning.com · customer replies go to that inbox</span>
          <button type="submit" disabled={!c.email} style={{ marginLeft: "auto" }}>Send email</button>
        </div>
      </form>

      <div style={{ maxWidth: 820 }}>
        {messages.length === 0 && <p className="muted-s">No emails yet.</p>}
        {messages.map((m) => {
          const [label, cls] = STATUS[m.status] ?? [m.status, "NEW"];
          return (
            <details key={m.id} className="card email-item" open={messages.length <= 3}>
              <summary>
                <strong>{m.subject ?? "(no subject)"}</strong>
                <span className="muted-s" style={{ marginLeft: "auto" }}>
                  {m.direction === "in" ? "From customer" : `To ${m.to}`} · {m.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span className={`badge ${cls}`}>{label}</span>
              </summary>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{m.body}</div>
              {(m.error || m.quoteId || m.bookingId) && (
                <div className="muted-s" style={{ marginTop: 8 }}>
                  {m.error && `Error: ${m.error} `}
                  {m.quoteId && <a href={`/quotes/${m.quoteId}`}>Open quote</a>}
                  {m.bookingId && <> <a href={`/bookings/${m.bookingId}`}>Open booking</a></>}
                </div>
              )}
            </details>
          );
        })}
      </div>
    </>
  );
}
