import { describe, expect, it } from "vitest";
import { normalizeInboundEmail, parseLeadEmail } from "@/lib/emailLead";
import { parseGoogleRequest } from "@/lib/googleRequest";
import { gmailLeadScript } from "@/lib/gmailScript";

const FROM = "Local Services by Google <customer-request-1234567890@awexpress.google.com>";
const head = "<table><tr><td>Your Customer ID: 360-321-7864</td></tr><tr><td>New event</td></tr>";
const foot = "<tr><td>\n To connect with this customer\n</td></tr><tr><td>Reply to this email</td></tr></table>";
const cell = (label: string, v: string) => `<tr><td><img></td><td>\n   ${label}\n   <br>\n<span>${v}</span>\n</td></tr>`;
const request = (msg: string) =>
  head + "<tr><td>Potential Customer's sent you a new request </td></tr>" + cell("Name", "Potential Customer") + cell("Location", "Falls Church") + cell("Service type", "Standard clean") + cell("Message", msg) + foot +
  // phone-size copy, where Google swaps two labels
  "<table>" + cell("Name", "Potential Customer") + cell("Service type", "Falls Church") + cell("Location", "Standard clean") + cell("Message", msg) + foot;
const mail = (subject: string, body_html: string) => normalizeInboundEmail({ id: "1", from: FROM, subject, body_plain: "Your Customer ID: 360-321-7864, profile icon.", body_html });

describe("Google Local Services message leads", () => {
  it("a new request opens a lead under Google's relay address, without Google's own number", () => {
    const e = mail("Potential Customer's new request", request("Q: How many bathrooms? A: 1 Bathroom\n[Notes from LSA: This customer has requested a quote]"));
    expect(parseLeadEmail(e)).toMatchObject({ name: null, phone: null, email: "customer-request-1234567890@awexpress.google.com", address: "Falls Church", service: "Standard clean", source: "GOOGLE", notNew: false });
    expect(parseGoogleRequest(e.subject, e.text)?.message).toBe("Q: How many bathrooms? A: 1 Bathroom [Notes from LSA: This customer has requested a quote]");
  });
  it("reads the customer's name and a phone written in the message", () => {
    expect(parseLeadEmail(mail("Jane Test's new request", request("Please call 703-555-0142")))).toMatchObject({ name: "Jane Test", phone: "+17035550142" });
  });
  it("a later message never opens a lead", () => {
    const e = mail("Potential Customer's new request", head + "<tr><td>Potential Customer sent you a message</td></tr><tr><td>My number is (703) 555-0142</td></tr>" + foot);
    expect(parseLeadEmail(e)).toMatchObject({ notNew: true, phone: "+17035550142" });
  });
});

it("website form sent from info@ (New Lead by ...) is read", () => {
  const e = normalizeInboundEmail({ from: "info@nextdaycleaning.com", to: "info@nextdaycleaning.com", subject: "New Lead by Jane Test", body_plain: "Lead Info:\n\nName: Jane Test\n\nEmail: jane@x.com\n\nPhone: \u202a(703) 555-0142\n\nService Type: Onetime Cleaning\n\nAddress: 1 Oak St, Lorton 22079\n\nMessage:\n\nBest Regards," });
  expect(parseLeadEmail(e)).toMatchObject({ name: "Jane Test", email: "jane@x.com", phone: "+17035550142", address: "1 Oak St, Lorton 22079" });
});

it("the Gmail script is valid JavaScript and covers the three kinds of lead email", () => {
  const s = gmailLeadScript("https://x.test/api/webhooks/email");
  expect(() => new Function(s)).not.toThrow();
  for (const x of ["monarcsoft.com", "New Lead by", "awexpress.google.com"]) expect(s).toContain(x);
});
