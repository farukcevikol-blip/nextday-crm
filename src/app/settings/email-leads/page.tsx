import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { gmailLeadScript } from "@/lib/gmailScript";
import { CopyBox } from "@/components/CopyBox";

export const dynamic = "force-dynamic";

/** Admin: set up lead emails from info@ → CRM without Zapier (Google Apps Script in the Gmail account). */
export default async function EmailLeadsSetup() {
  const secret = process.env.EMAIL_WEBHOOK_SECRET || process.env.LAUNCH27_WEBHOOK_SECRET;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "nextday-crm.vercel.app";
  const url = `https://${host}/api/webhooks/email`;
  const last = await prisma.webhookEvent.findMany({ where: { source: "email" }, orderBy: { createdAt: "desc" }, take: 8 });
  return (
    <>
      <h1>Email leads</h1>
      <p className="muted-s" style={{ maxWidth: 760 }}>
        Lead emails that arrive at info@nextdaycleaning.com are sent to the CRM by a small free Google script that runs inside that Gmail
        account every 5 minutes. No Zapier needed.
      </p>
      <div className="card" style={{ maxWidth: 900 }}>
        <h3 style={{ marginTop: 0 }}>Setup (one time, 3 minutes)</h3>
        <ol style={{ lineHeight: 1.8, paddingLeft: 20 }}>
          <li>Press <strong>Copy script</strong> below.</li>
          <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> signed in as <strong>info@nextdaycleaning.com</strong>. A new project opens.</li>
          <li>Delete what is in the editor, paste the script, press 💾 Save.</li>
          <li>At the top choose <strong>setup</strong> and press <strong>▶ Run</strong>. Google asks for permission: Review permissions → choose info@ → Advanced → Go to project → Allow.</li>
          <li>Done. New lead emails appear in Leads within 5 minutes. The leads of the last 10 days are sent right away.</li>
        </ol>
        {secret ? <CopyBox text={gmailLeadScript(url, secret)} label="Copy script" /> : <p style={{ color: "var(--danger)" }}>Webhook secret is not set in Vercel.</p>}
        <p className="muted-s">The script contains the CRM&apos;s secret key. Only paste it into the info@ Google account.</p>
      </div>
      <h2>Last emails received</h2>
      {last.length === 0 ? <div className="card empty">None yet.</div> : (
        <table>
          <thead><tr><th>When</th><th>Result</th></tr></thead>
          <tbody>
            {last.map((e) => (
              <tr key={e.id}>
                <td>{e.createdAt.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}</td>
                <td>{e.event ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
