/** Google Apps Script that runs inside the info@ Gmail account and sends lead emails to the CRM (replaces Zapier).
 *  No secret inside: it signs in with the Gmail account's own Google identity token, which the CRM checks. */
export function gmailLeadScript(url: string): string {
  return `// Next Day Cleaning CRM: send lead emails from this Gmail to the CRM every 5 minutes.
// Run "setup" once. It signs in with this Google account (info@), no password or key inside.
const CRM_URL = ${JSON.stringify(url)};
// Same search the Zapier zap used. Add more senders later, e.g. (from:monarcsoft.com OR from:yelp.com)
const SEARCH = 'from:monarcsoft.com subject:"New Lead"';
const LABEL = "crm-sent";

function sendLeadsToCrm() {
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const threads = GmailApp.search(SEARCH + " newer_than:10d -label:" + LABEL, 0, 50);
  const token = ScriptApp.getIdentityToken();
  let sent = 0;
  threads.forEach(function (t) {
    let ok = true;
    t.getMessages().forEach(function (m) {
      const res = UrlFetchApp.fetch(CRM_URL, {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + token },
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
      if (res.getResponseCode() >= 300) { ok = false; console.log("CRM answered " + res.getResponseCode() + ": " + res.getContentText()); }
      else sent++;
    });
    if (ok) t.addLabel(label); // sent: not sent again
  });
  console.log("Sent " + sent + " email(s) to the CRM");
}

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("sendLeadsToCrm").timeBased().everyMinutes(5).create();
  sendLeadsToCrm(); // also sends the lead emails of the last 10 days that the CRM missed
}
`;
}

/** appsscript.json: the openid + email scopes make getIdentityToken() carry the account's email. */
export const GMAIL_SCRIPT_MANIFEST = JSON.stringify(
  {
    timeZone: "America/New_York",
    exceptionLogging: "STACKDRIVER",
    runtimeVersion: "V8",
    oauthScopes: [
      "openid",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/gmail.modify",
      "https://www.googleapis.com/auth/script.external_request",
      "https://www.googleapis.com/auth/script.scriptapp",
    ],
  },
  null,
  2,
);
