/** Google Apps Script that runs inside the info@ Gmail account and sends lead emails to the CRM (replaces Zapier). */
export function gmailLeadScript(url: string, secret: string): string {
  return `// Next Day Cleaning CRM: send lead emails from this Gmail to the CRM every 5 minutes.
// 1) Paste this whole file into script.google.com (signed in as info@nextdaycleaning.com)
// 2) Choose the function "setup" at the top and press Run, then allow access.
const CRM_URL = ${JSON.stringify(url)};
const SECRET = ${JSON.stringify(secret)};
// Same search the Zapier zap used. Add more senders later, e.g. (from:monarcsoft.com OR from:yelp.com)
const SEARCH = 'from:monarcsoft.com subject:"New Lead"';
const LABEL = "crm-sent";

function sendLeadsToCrm() {
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const threads = GmailApp.search(SEARCH + " newer_than:10d -label:" + LABEL, 0, 50);
  threads.forEach(function (t) {
    let ok = true;
    t.getMessages().forEach(function (m) {
      const res = UrlFetchApp.fetch(CRM_URL, {
        method: "post",
        contentType: "application/json",
        headers: { "x-webhook-secret": SECRET },
        muteHttpExceptions: true,
        payload: JSON.stringify({
          id: m.getId(),
          from: m.getFrom(),
          reply_to: m.getReplyTo(),
          subject: m.getSubject(),
          body_plain: m.getPlainBody(),
          body_html: m.getBody(),
          date: m.getDate().toISOString(),
          via: "apps_script",
        }),
      });
      if (res.getResponseCode() >= 300) ok = false;
    });
    if (ok) t.addLabel(label); // sent: not sent again
  });
}

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("sendLeadsToCrm").timeBased().everyMinutes(5).create();
  sendLeadsToCrm(); // also sends the lead emails of the last 10 days that the CRM missed
}
`;
}
