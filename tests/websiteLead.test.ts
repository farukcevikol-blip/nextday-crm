import { describe, expect, it } from "vitest";
import { parseLeadEmail } from "@/lib/emailLead";
import { websiteLeadToEmail } from "@/lib/websiteLead";

const NOW = Date.parse("2026-12-28T16:00:00Z");

describe("website leads", () => {
  it("reads the price form as the site sends it", () => {
    const e = websiteLeadToEmail({
      category_id: "28327", category_id_label: "Onetime Cleaning", zip: "22030", service_id: "549", service_id_label: "1001-1500 Sq Ft",
      name: "Jane Sample Doe", first_name: "Jane Sample", last_name: "Doe", phone: "(703) 555-0100", email: "Jane@Example.com",
      source_page: "/quote/", site: "Nextday Cleaning", source_city: "", source_service: "Instant price",
      submitted_at: "2026-12-28T15:04:05.000Z", user_agent: "Mozilla/5.0",
    }, NOW);
    expect(e.subject).toBe("Website lead: Instant price");
    expect(e.messageId).toBeNull();
    expect(e.receivedAt?.toISOString()).toBe("2026-12-28T15:04:05.000Z");
    expect(e.text).not.toContain("Mozilla");
    expect(parseLeadEmail(e)).toMatchObject({ name: "Jane Sample Doe", phone: "+17035550100", email: "jane@example.com", address: "22030", service: "Onetime Cleaning", source: "OTHER", sourceLabel: "Website form" });
  });

  it("reads an AI chat lead with address, notes and a lead id", () => {
    const e = websiteLeadToEmail({
      lead_id: "3f6c", first_name: "Sam", last_name: "Lee", phone: "5715550188", email: "sam@example.com", zip: "22180", address: "12 Main St, Vienna VA",
      service: "Deep Cleaning", sqft: "1800", frequency: "Biweekly", quoted_price: 240, preferred_date: "Friday",
      notes: "Has a dog.\nPhone: call after 5", source_page: "/", site: "nextday", source_service: "AI chat",
    }, NOW);
    expect(e.messageId).toBe("web:3f6c");
    expect(e.text).toContain("Quoted price: 240");
    expect(e.text).toContain("Message: Has a dog. Phone: call after 5");
    expect(parseLeadEmail(e)).toMatchObject({ name: "Sam Lee", phone: "+15715550188", email: "sam@example.com", address: "12 Main St, Vienna VA", service: "Deep Cleaning" });
  });

  it("takes the lead source from utm_source", () => {
    const e = websiteLeadToEmail({ name: "Ann Poe", phone: "7035550111", utm_source: "google", utm_campaign: "pmax" }, NOW);
    expect(parseLeadEmail(e).source).toBe("GOOGLE");
  });

  it("reads the site's own source before utm_source, and a bare gclid as Google", () => {
    const src = (b: Record<string, unknown>) => parseLeadEmail(websiteLeadToEmail({ name: "Ann Poe", phone: "7035550111", ...b }, NOW)).source;
    expect(src({ source: "google/cpc", utm_source: "newsletter", gclid: "x" })).toBe("GOOGLE");
    expect(src({ source: "yelp/referral" })).toBe("YELP");
    expect(src({ gclid: "x" })).toBe("GOOGLE");
    expect(src({ source: "facebook/paid", utm_source: "facebook" })).toBe("OTHER");
    expect(src({ source: "direct" })).toBe("OTHER");
  });

  it("is not a lead without phone and email", () => {
    const p = parseLeadEmail(websiteLeadToEmail({ name: "No Contact", zip: "22030" }, NOW));
    expect(p.phone).toBeNull();
    expect(p.email).toBeNull();
  });
});
