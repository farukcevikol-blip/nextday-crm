import { describe, expect, it } from "vitest";
import { normalizeInboundEmail, parseLeadEmail, splitAddress } from "@/lib/emailLead";

describe("email leads", () => {
  it("reads a website form email (Label: value)", () => {
    const e = normalizeInboundEmail({
      from: "WordPress <wordpress@nextdaycleaning.com>",
      subject: "New quote request",
      body_plain: "Name: Jane Doe\nPhone: (703) 555-0123\nEmail: Jane@Example.com\nAddress: 12 Oak St, Fairfax VA\nService Type: Deep cleaning\nMessage: 3 bed 2 bath",
      message_id: "<abc@x>",
    });
    const p = parseLeadEmail(e);
    expect(p).toMatchObject({ name: "Jane Doe", phone: "+17035550123", email: "jane@example.com", address: "12 Oak St, Fairfax VA", service: "Deep cleaning", source: "OTHER", sourceLabel: "Website form" });
    expect(e.messageId).toBe("<abc@x>");
  });

  it("reads first/last name and an HTML table, ignoring our own address", () => {
    const e = normalizeInboundEmail({
      from__email: "noreply@monarcsoft.com",
      subject: "Contact form",
      body_html: "<table><tr><td>First Name</td><td>Ali</td></tr><tr><td>Last Name</td><td>Kaya</td></tr><tr><td>Phone</td><td>571.555.0199</td></tr></table><p>Reply to info@nextdaycleaning.com</p>",
    });
    const p = parseLeadEmail(e);
    expect(p.name).toBe("Ali Kaya");
    expect(p.phone).toBe("+15715550199");
    expect(p.email).toBeNull();
  });

  it("detects Yelp and uses reply-to, not the platform sender", () => {
    const p = parseLeadEmail(normalizeInboundEmail({
      from: "Yelp <no-reply@yelp.com>",
      reply_to: "Bob <bob123@gmail.com>",
      subject: "New message from Bob S. on Yelp",
      text: "Bob S. wants a quote for House cleaning. Call 202-555-0177",
    }));
    expect(p.source).toBe("YELP");
    expect(p.email).toBe("bob123@gmail.com");
    expect(p.phone).toBe("+12025550177");
  });

  it("a customer writing directly keeps their display name", () => {
    const p = parseLeadEmail(normalizeInboundEmail({ from: "Mary Lee <mary.lee@yahoo.com>", subject: "Cleaning price?", text: "Hi, how much for a 2 bedroom?" }));
    expect(p).toMatchObject({ name: "Mary Lee", email: "mary.lee@yahoo.com", phone: null });
  });

  it("splits addresses", () => {
    expect(splitAddress('"Doe, Jane" <J@X.com>')).toEqual({ name: "Doe, Jane", email: "j@x.com" });
    expect(splitAddress("x@y.org")).toEqual({ name: null, email: "x@y.org" });
  });
});

describe("Monarcsoft lead (forwarded, real format with fake data)", () => {
  it("reads the lead info block", () => {
    const p = parseLeadEmail(normalizeInboundEmail({
      from__email: "info=monarcsoft.com@lc.monarcsoft.com",
      from__name: "Monarcsoft Marketing",
      subject: "New Lead: Test Person submitted contact form",
      body_plain: "Hi Nextday Cleaning,\n\ntest person has just submitted his/her contact info and requested a quotation about your Onetime Cleaning\n\nLead Info:\n\nService Type:Onetime Cleaning\n\nSquare Footage: 0-600 Sq Ft\n\nName: test person\n\nEmail: test.person@gmail.com\n\nPhone: 17035550142\n\nBest Regards,\n\nMonarcsoft Marketing",
    }));
    expect(p).toMatchObject({ name: "Test Person", email: "test.person@gmail.com", phone: "+17035550142", service: "Onetime Cleaning", sourceLabel: "Monarcsoft" });
  });
});

describe("Zapier Gmail (unflattened) fields", () => {
  it("reads nested from / body and prefers the Gmail id", () => {
    const e = normalizeInboundEmail({
      id: "1a28445bc1463502",
      message_id: "<x@y>",
      from: { email: "info=monarcsoft.com@lc.monarcsoft.com", name: "Monarcsoft Marketing" },
      subject: "New Lead",
      body: { plain: "Name: A B\nPhone: 7035550100" },
    });
    expect(e).toMatchObject({ from: "info=monarcsoft.com@lc.monarcsoft.com", fromName: "Monarcsoft Marketing", messageId: "1a28445bc1463502" });
    expect(e.text).toContain("Phone: 7035550100");
  });
});
