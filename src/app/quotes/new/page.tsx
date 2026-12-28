import { prisma } from "@/lib/db";
import { LEAD_SOURCES } from "@/lib/leadStatus";
import { createQuote } from "@/lib/quotes";
import { KeepForm } from "@/components/KeepForm";
import { FilePicker } from "@/components/FilePicker";
import { emailConfigured, smsConfigured } from "@/lib/messaging";
import { AddressFields } from "@/components/AddressFields";
import { QuotePackage } from "@/components/QuotePackage";
import { usualPackagePrices } from "@/lib/packagePrices";

export const dynamic = "force-dynamic";

const row = { display: "grid", gridTemplateColumns: "200px 1fr", gap: 12, alignItems: "center", marginBottom: 12 };
const input = {};

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const sp = await searchParams;
  const [lead, agents, usual] = await Promise.all([
    sp.lead ? prisma.lead.findUnique({ where: { id: sp.lead } }) : null,
    prisma.agent.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    usualPackagePrices(),
  ]);
  const testMode = !emailConfigured() || !smsConfigured();
  return (
    <>
      <h1>New quote</h1>
      {testMode && (
        <p className="card" style={{ background: "#fffaeb", borderColor: "#fedf89", maxWidth: 640 }}>
          Test mode: {!emailConfigured() && "email"}{!emailConfigured() && !smsConfigured() && " and "}{!smsConfigured() && "SMS"} provider is not
          connected yet. The quote is saved and the message is logged, but nothing is sent to the customer.
        </p>
      )}
      <KeepForm action={createQuote} className="card" style={{ maxWidth: 640 }}>
        {lead && <input type="hidden" name="leadId" value={lead.id} />}
        <h3 style={{ marginTop: 0 }}>Customer</h3>
        <label style={row}>Name <input style={input} name="name" defaultValue={lead?.name ?? ""} /></label>
        <label style={row}>Phone <input style={input} name="phone" defaultValue={lead?.phone ?? ""} placeholder="(703) 555-0123" /></label>
        <label style={row}>Email <input style={input} name="email" type="email" defaultValue={lead?.email ?? ""} /></label>
        <AddressFields google={!!process.env.GOOGLE_PLACES_KEY} />
        {!lead && (
          <label style={row}>
            How did they find us?
            <select style={input} name="source" defaultValue="GOOGLE">
              {LEAD_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        )}
        <h3>Quote</h3>
        <label style={row}>
          Agent
          <select style={input} name="agentId" defaultValue={lead?.agentId ?? ""}>
            <option value="">–</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <QuotePackage usual={usual} />
        <label style={row}>Bedrooms <input style={input} name="bedrooms" type="number" min={0} max={20} /></label>
        <label style={row}>Bathrooms <input style={input} name="bathrooms" type="number" min={0} max={20} /></label>
        <label style={row}>Date (optional) <input style={input} name="serviceDate" type="date" /></label>
        <label style={row}>Note to customer (optional) <textarea style={input} name="notes" rows={3} /></label>
        <div style={row}>Attachments (optional) <FilePicker /></div>
        <h3>Send</h3>
        <label style={{ display: "block", marginBottom: 6 }}><input type="checkbox" name="sendEmail" defaultChecked /> Send by email</label>
        <label style={{ display: "block", marginBottom: 6 }}><input type="checkbox" name="sendSms" defaultChecked /> Send by text (SMS)</label>
        <label style={{ display: "block", marginBottom: 16 }}>
          <input type="checkbox" name="smsConsent" defaultChecked={lead?.smsConsent ?? false} /> Customer agreed to receive texts
        </label>
        <button type="submit" style={{ padding: "12px 24px", fontSize: 15, width: "100%" }}>Create &amp; send quote</button>
      </KeepForm>
    </>
  );
}
