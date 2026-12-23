import { describe, expect, it } from "vitest";
import { normalizeInboundEmail } from "@/lib/emailLead";
import { gmailLeadScript } from "@/lib/gmailScript";

describe("Apps Script email payload", () => {
  it("is read like the Zapier one", () => {
    const e = normalizeInboundEmail({
      id: "18c2f0a1b2c3d4e5",
      from: "info=monarcsoft.com <info=monarcsoft.com@lc.monarcsoft.com>",
      subject: "New Lead: jane submitted contact form",
      body_plain: "Name: jane doe\nPhone: 17035550123",
    });
    expect(e.from).toBe("info=monarcsoft.com@lc.monarcsoft.com");
    expect(e.messageId).toBe("18c2f0a1b2c3d4e5");
    expect(e.text).toContain("Phone");
  });
  it("puts url and secret in the script", () => {
    const s = gmailLeadScript("https://x.test/api/webhooks/email", "abc");
    expect(s).toContain('const SECRET = "abc"');
    expect(s).toContain("function setup()");
  });
});
