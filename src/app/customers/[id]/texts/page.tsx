import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { sendCustomerText } from "@/lib/customerMessages";
import { smsConfigured } from "@/lib/messaging";
import { formatPhone } from "@/lib/phone";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { sent: "Delivered to carrier", test: "Test mode (not sent)", blocked: "Not sent", failed: "Failed", received: "" };

export default async function CustomerTexts({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await prisma.customer.findUnique({ where: { id } });
  if (!c) notFound();
  const lead = c.leadId ? await prisma.lead.findUnique({ where: { id: c.leadId } }) : null;
  const messages = await prisma.message.findMany({
    where: { channel: "sms", OR: [{ customerId: c.id }, ...(c.leadId ? [{ leadId: c.leadId }] : [])] },
    orderBy: { createdAt: "asc" },
  });
  const optOut = lead ? lead.smsOptOut : c.smsOptOut;
  const consent = lead ? lead.smsConsent : c.smsConsent;
  const phone = c.phone;

  return (
    <>
      <h1 style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <a href="/customers" style={{ color: "inherit" }}>Customers</a>
        <span style={{ color: "var(--muted)", fontWeight: 400, fontSize: 20 }}>
          / <a href={`/customers/${c.id}`} style={{ color: "inherit" }}>{c.name ?? "Customer"}</a> / Texts
        </span>
      </h1>
      <p className="muted-s" style={{ marginTop: -6 }}>
        {phone ? formatPhone(phone) : "No phone"}
        {" · "}<a href={`/customers/${c.id}/emails`}>Emails</a>
        {optOut && <strong style={{ color: "var(--danger)" }}> · Customer replied STOP (opted out)</strong>}
      </p>
      {!smsConfigured() && (
        <p className="card" style={{ background: "#fffaeb", borderColor: "#fedf89", maxWidth: 720 }}>
          Test mode: Twilio is not connected yet, so texts are saved here but not sent to the customer.
        </p>
      )}

      <div className="card chat">
        {messages.length === 0 && <p className="muted-s" style={{ textAlign: "center" }}>No texts yet. Write the first message below.</p>}
        {messages.map((m) => {
          const inbound = m.direction === "in";
          return (
            <div key={m.id} className={`bubble-row ${inbound ? "in" : "out"}`}>
              <div className={`bubble ${inbound ? "in" : "out"} ${m.status === "blocked" || m.status === "failed" ? "bad" : ""}`}>
                <div style={{ whiteSpace: "pre-wrap" }}>{m.body}</div>
              </div>
              <div className="bubble-meta">
                {m.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}
                {m.via === "zoom"
                  ? ` · Zoom${!inbound && m.senderName ? ` (${m.senderName})` : ""}`
                  : !inbound && STATUS[m.status] && ` · ${STATUS[m.status]}`}
                {m.error && ` · ${m.error}`}
                {m.quoteId && <> · <a href={`/quotes/${m.quoteId}`}>quote</a></>}
              </div>
            </div>
          );
        })}
      </div>

      {sp.error && <p style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ Not sent: {sp.error}</p>}
      <form action={sendCustomerText} className="card chat-form">
        <input type="hidden" name="customerId" value={c.id} />
        <textarea name="body" rows={3} maxLength={1000} placeholder={phone ? "Type a text message…" : "No phone number"} disabled={!phone || optOut} required />
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
          {!consent && (
            <label className="muted-s"><input type="checkbox" name="smsConsent" /> Customer agreed to receive texts</label>
          )}
          <span className="muted-s" style={{ marginLeft: "auto" }}>Texts go out 8am–8pm Eastern only.</span>
          <button type="submit" disabled={!phone || optOut}>Send text</button>
        </div>
      </form>
    </>
  );
}
