import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { GMAIL_SCRIPT_MANIFEST, gmailLeadScript } from "@/lib/gmailScript";
import { CopyBox } from "@/components/CopyBox";

export const dynamic = "force-dynamic";

/** Admin: set up lead emails from info@ → CRM without Zapier (Google Apps Script in the Gmail account). */
export default async function EmailLeadsSetup() {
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
          <li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> signed in as <strong>info@nextdaycleaning.com</strong>. A new project opens.</li>
          <li>Delete what is in the editor (Code.gs) and paste <strong>script</strong> below.</li>
          <li>Project Settings ⚙️ → tick <strong>Show &quot;appsscript.json&quot; manifest file</strong>. Open appsscript.json and replace it with <strong>manifest</strong> below. Save.</li>
          <li>Choose <strong>setup</strong> at the top and press <strong>▶ Run</strong>. Allow access (Advanced → Go to project → Allow).</li>
          <li>Done. New lead emails appear in Leads within 5 minutes. The leads of the last 10 days are sent right away.</li>
        </ol>
        <h4>Script (Code.gs)</h4>
        <CopyBox text={gmailLeadScript(url)} label="Copy script" />
        <h4>Manifest (appsscript.json)</h4>
        <CopyBox text={GMAIL_SCRIPT_MANIFEST} label="Copy manifest" />
        <p className="muted-s">No password or key in the script: the CRM only accepts emails from the info@ Google account.</p>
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
