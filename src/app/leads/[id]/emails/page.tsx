import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { sendLeadEmail } from "@/lib/textActions";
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

export default async function LeadEmails({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: { agent: true, messages: { where: { channel: "email" }, orderBy: { createdAt: "desc" } } },
  });
  if (!lead) notFound();
  const customer = await prisma.customer.findFirst({ where: { leadId: lead.id } });

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <a href="/leads" style={{ color: "inherit" }}>Leads</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}>
          / Emails with {lead.name ?? lead.email ?? formatPhone(lead.phone)}
        </span>
      </h1>
      <p className="muted-s" style={{ marginTop: -6 }}>
        {lead.email ?? "No email yet"}
        {lead.agent && ` · Agent: ${lead.agent.name}`}
        {" · "}<a href={`/leads/${lead.id}/texts`}>Texts</a>
        {customer && <> · <a href={`/customers/${customer.id}`}>Customer page</a></>}
      </p>
      {!emailConfigured() && (
        <p className="card" style={{ background: "#fffaeb", borderColor: "#fedf89", maxWidth: 720 }}>
          Test mode: Resend is not connected yet, so emails are saved here but not sent to the customer.
        </p>
      )}

      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ Not sent: {sp.error}</p>}
      <form action={sendLeadEmail} className="card chat-form" style={{ maxWidth: 820 }}>
        <input type="hidden" name="leadId" value={lead.id} />
        <input name="subject" placeholder="Subject" maxLength={200} required disabled={!lead.email} style={{ width: "100%", boxSizing: "border-box", marginBottom: 8 }} />
        <textarea name="body" rows={5} placeholder={lead.email ? "Write your email…" : "Add the customer's email on the Leads page first"} required disabled={!lead.email} />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
          <span className="muted-s">From info@nextdaycleaning.com · customer replies go to that inbox</span>
          <button type="submit" disabled={!lead.email} style={{ marginLeft: "auto" }}>Send email</button>
        </div>
      </form>

      <div style={{ maxWidth: 820 }}>
        {lead.messages.length === 0 && <p className="muted-s">No emails yet.</p>}
        {lead.messages.map((m) => {
          const [label, cls] = STATUS[m.status] ?? [m.status, "NEW"];
          return (
            <details key={m.id} className="card email-item" open={lead.messages.length <= 3}>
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
