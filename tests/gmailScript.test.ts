import { describe, expect, it } from "vitest";
import { emailDate, normalizeInboundEmail } from "@/lib/emailLead";
import { gmailLeadScript } from "@/lib/gmailScript";
import { identityOk } from "@/lib/googleIdentity";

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
  it("puts the url in the script, no secret", () => {
    const s = gmailLeadScript("https://x.test/api/webhooks/email");
    expect(s).toContain('const CRM_URL = "https://x.test/api/webhooks/email"');
    expect(s).not.toContain("SECRET");
    expect(s).toContain("getIdentityToken");
  });
  it("accepts only the info@ Google account", () => {
    const now = 1000;
    const ok = { email: "info@nextdaycleaning.com", email_verified: "true", iss: "https://accounts.google.com", exp: "2000" };
    expect(identityOk(ok, ["info@nextdaycleaning.com"], now)).toBe(true);
    expect(identityOk({ ...ok, email: "x@gmail.com" }, ["info@nextdaycleaning.com"], now)).toBe(false);
    expect(identityOk({ ...ok, email_verified: "false" }, ["info@nextdaycleaning.com"], now)).toBe(false);
    expect(identityOk({ ...ok, exp: "500" }, ["info@nextdaycleaning.com"], now)).toBe(false);
    expect(identityOk({ ...ok, iss: "evil.com" }, ["info@nextdaycleaning.com"], now)).toBe(false);
  });
  it("reads the email date only when it is sane", () => {
    const now = Date.parse("2026-12-23T21:00:00Z");
    expect(emailDate("2026-12-20T15:00:00.000Z", now)?.toISOString()).toBe("2026-12-20T15:00:00.000Z");
    expect(emailDate("2027-01-20T15:00:00Z", now)).toBeNull();
    expect(emailDate("2026-01-01T00:00:00Z", now)).toBeNull();
    expect(emailDate("nonsense", now)).toBeNull();
  });
});
