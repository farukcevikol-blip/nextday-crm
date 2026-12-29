import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { normalizePhone, normalizeEmail } from "@/lib/phone";
import { parseZoomCallEvent, verifyZoomSignature, zoomUrlValidation } from "@/lib/zoom";
import { mapSource, parseLaunch27Event } from "@/lib/launch27";
import { computeAgentKpis, conversionBySource } from "@/lib/kpi";

describe("phone", () => {
  it("normalizes US numbers", () => {
    expect(normalizePhone("(703) 555-0123")).toBe("+17035550123");
    expect(normalizePhone("1-703-555-0123")).toBe("+17035550123");
    expect(normalizePhone("+1 703 555 0123")).toBe("+17035550123");
    expect(normalizePhone("123")).toBeNull();
    expect(normalizeEmail(" Jane@Example.COM ")).toBe("jane@example.com");
  });
});

describe("zoom", () => {
  const secret = "s3cret";
  const body = '{"event":"x"}';
  const ts = "1765400000";
  const sig = "v0=" + createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");

  it("verifies signatures and rejects tampering/replays", () => {
    const now = Number(ts) * 1000;
    expect(verifyZoomSignature({ secret, rawBody: body, timestamp: ts, signature: sig, nowMs: now })).toBe(true);
    expect(verifyZoomSignature({ secret, rawBody: body + " ", timestamp: ts, signature: sig, nowMs: now })).toBe(false);
    expect(verifyZoomSignature({ secret, rawBody: body, timestamp: ts, signature: sig, nowMs: now + 600_000 })).toBe(false);
    expect(verifyZoomSignature({ secret, rawBody: body, timestamp: null, signature: sig })).toBe(false);
  });

  it("answers url validation", () => {
    const r = zoomUrlValidation(secret, "abc");
    expect(r.encryptedToken).toBe(createHmac("sha256", secret).update("abc").digest("hex"));
  });

  it("parses an inbound call history record (Zoom docs example shape)", () => {
    const calls = parseZoomCallEvent({
      event: "phone.callee_call_history_completed",
      payload: {
        object: {
          call_logs: [
            {
              id: "20231212-557b",
              call_id: "7311827452278728193",
              direction: "inbound",
              duration: 43,
              caller_did_number: "+14085333518",
              callee_ext_id: "ext-jane",
              callee_name: "Jane Doe",
              callee_did_number: "+13072047607",
              start_time: "2023-12-12T21:44:53Z",
              call_result: "answered",
            },
          ],
        },
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      zoomCallId: "20231212-557b",
      agentExtId: "ext-jane",
      agentName: "Jane Doe",
      customerNumber: "+14085333518",
      durationSec: 43,
      result: "answered",
    });
  });

  it("uses the caller extension and callee number for outbound calls", () => {
    const [c] = parseZoomCallEvent({
      payload: { object: { call_id: "9", direction: "outbound", caller_ext_id: "ext-bob", callee_did_number: "7035550123", start_time: "2026-12-10T15:00:00Z" } },
    });
    expect(c.agentExtId).toBe("ext-bob");
    expect(c.customerNumber).toBe("+17035550123");
  });

  it("attributes a queue call to the user whose log it is, and marks missed legs", () => {
    const base = { call_id: "c1", direction: "inbound", caller_did_number: "+17035550199", callee_name: "Sales Queue", start_time: "2026-12-10T20:00:00Z" };
    const [missed] = parseZoomCallEvent({
      event: "phone.callee_call_history_completed",
      payload: { object: { user_id: "u-zeliha", call_logs: [{ ...base, id: "log-z", duration: 0, result: "No Answer" }] } },
    });
    const [answered] = parseZoomCallEvent({
      event: "phone.callee_call_history_completed",
      payload: { object: { user_id: "u-cem", call_logs: [{ ...base, id: "log-c", duration: 95, result: "Call connected" }] } },
    });
    expect(missed).toMatchObject({ zoomCallId: "log-z", agentExtId: "u-zeliha", answered: false });
    expect(answered).toMatchObject({ zoomCallId: "log-c", agentExtId: "u-cem", answered: true, customerNumber: "+17035550199" });
  });

  it("skips records without id or start time", () => {
    expect(parseZoomCallEvent({ payload: { object: { direction: "inbound" } } })).toEqual([]);
  });
});

describe("launch27", () => {
  it("parses and normalizes a booking event", () => {
    const r = parseLaunch27Event({
      event: "booking_created",
      id: 123,
      customer_phone: "(571) 555-0100",
      customer_email: "A@B.com",
      amount: "189.50",
      created_by: " Maria ",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.event).toMatchObject({ id: "123", customer_phone: "+15715550100", customer_email: "a@b.com", amount: 189.5, created_by: "Maria" });
    }
  });

  it("rejects unknown events", () => {
    expect(parseLaunch27Event({ event: "nope", id: "1" }).ok).toBe(false);
  });

  it("maps sources", () => {
    expect(mapSource("Google Ads")).toBe("GOOGLE");
    expect(mapSource("Angi's List")).toBe("ANGI");
    expect(mapSource("Yelp")).toBe("YELP");
    expect(mapSource("referral from neighbor")).toBe("REFERRAL");
    expect(mapSource(null)).toBe("OTHER");
  });
});

describe("kpi", () => {
  const leads = [
    { id: "l1", agentId: "a", source: "GOOGLE" },
    { id: "l2", agentId: "a", source: "YELP" },
    { id: "l3", agentId: "b", source: "GOOGLE" },
    { id: "l4", agentId: null, source: "REFERRAL" },
  ];
  const calls = [
    { agentId: "a", leadId: "l1", durationSec: 300 },
    { agentId: "a", leadId: "l2", durationSec: 120 },
    { agentId: "b", leadId: "l3", durationSec: 60 },
    { agentId: "b", leadId: "l4", durationSec: 60 },
  ];
  const bookings = [
    { agentId: "a", leadId: "l1", amount: 200, status: "ACTIVE" as const },
    { agentId: "b", leadId: "l3", amount: 150, status: "CANCELLED" as const },
    { agentId: "b", leadId: "l4", amount: 250, status: "COMPLETED" as const },
  ];

  it("computes per-agent numbers", () => {
    const [a, b] = computeAgentKpis(["a", "b"], calls, leads, bookings);
    expect(a).toMatchObject({ calls: 2, talkMinutes: 7, leadsHandled: 2, bookings: 1, conversionRate: 0.5, revenue: 200, avgTicket: 200, cancelRate: 0 });
    expect(b).toMatchObject({ calls: 2, leadsHandled: 2, bookings: 1, conversionRate: 0.5, revenue: 250, cancelRate: 0.5 });
  });

  it("handles an agent with no activity", () => {
    const [z] = computeAgentKpis(["z"], calls, leads, bookings);
    expect(z).toMatchObject({ calls: 0, conversionRate: null, avgTicket: null, cancelRate: null });
  });

  it("computes conversion by source, ignoring cancelled bookings", () => {
    const s = conversionBySource(leads, bookings);
    expect(s.GOOGLE).toEqual({ leads: 2, booked: 1, rate: 0.5 });
    expect(s.REFERRAL).toEqual({ leads: 1, booked: 1, rate: 1 });
  });
});

describe("zoom recordings", () => {
  it("parses phone.recording_completed", async () => {
    const { parseZoomRecordingEvent } = await import("@/lib/zoom");
    const recs = parseZoomRecordingEvent({
      event: "phone.recording_completed",
      payload: {
        object: {
          recordings: [
            {
              id: "rec-1",
              call_id: "7311827452278728193",
              caller_number: "+17033216161",
              callee_number: "+15715550100",
              direction: "inbound",
              owner: { type: "user", id: "u-cem", name: "Cem" },
              date_time: "2026-12-10T20:00:00Z",
              duration: 95,
              download_url: "https://zoom.us/v2/phone/recording/download/abc",
            },
            { id: "broken" },
          ],
        },
      },
    });
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({
      zoomRecordingId: "rec-1",
      ownerId: "u-cem",
      ownerName: "Cem",
      customerNumber: "+17033216161",
      durationSec: 95,
    });
  });
});

describe("zoom real-world shapes", () => {
  it("treats result 'answered'/'connected' as answered even without duration, and computes talk time", async () => {
    const { parseZoomCallEvent } = await import("@/lib/zoom");
    const [a] = parseZoomCallEvent({
      event: "phone.callee_call_history_completed",
      payload: { object: { user_id: "u-cem", call_logs: [{ id: "l1", call_id: "c1", direction: "inbound", caller_did_number: "+15409722574", callee_name: "Cem", call_result: "answered", start_time: "2026-12-10T21:00:00Z", answer_time: "2026-12-10T21:00:10Z", end_time: "2026-12-10T21:14:00Z" }] } },
    });
    expect(a).toMatchObject({ answered: true, callId: "c1", durationSec: 830 });
    const [m] = parseZoomCallEvent({
      event: "phone.callee_call_history_completed",
      payload: { object: { user_id: "u-z", call_logs: [{ id: "l2", call_id: "c1", direction: "inbound", call_result: "no_answer", start_time: "2026-12-10T21:00:00Z", end_time: "2026-12-10T21:00:30Z" }] } },
    });
    expect(m).toMatchObject({ answered: false, durationSec: 0 });
    const [o] = parseZoomCallEvent({
      event: "phone.caller_call_history_completed",
      payload: { object: { user_id: "u-a", call_logs: [{ id: "l3", call_id: "c2", direction: "outbound", call_result: "canceled", start_time: "2026-12-10T21:00:00Z" }] } },
    });
    expect(o.answered).toBe(false);
  });

  it("marks call-queue recordings", async () => {
    const { parseZoomRecordingEvent } = await import("@/lib/zoom");
    const [r] = parseZoomRecordingEvent({
      payload: { object: { recordings: [{ id: "r1", call_id: "c1", direction: "inbound", caller_number: "+15409722574", owner: { type: "callQueue", name: "NextDay New" }, date_time: "2026-12-10T21:00:00Z", duration: 832, download_url: "https://zoom.us/x" }] } },
    });
    expect(r).toMatchObject({ ownerType: "callQueue", zoomCallId: "c1" });
  });
});

describe("names", () => {
  it("matches Turkish and accented names", async () => {
    const { normalizeName } = await import("@/lib/phone");
    expect(normalizeName("Ahmet ÖZER")).toBe(normalizeName("Ahmet Ozer"));
    expect(normalizeName("Erkam Kızılay")).toBe(normalizeName("Erkam kizilay"));
    expect(normalizeName("  Cem ")).toBe("cem");
  });
});

describe("call scope (Next Day new customers only)", () => {
  it("keeps NextDay New queue calls and Next Day outbound, drops the rest", async () => {
    const { callScope } = await import("@/lib/zoom");
    expect(callScope({ handler_name: "NextDay New", handler_ext_number: 808 }, "inbound")).toBe("ndc_new");
    expect(callScope({ operator_ext_number: "808" }, "inbound")).toBe("ndc_new");
    expect(callScope({ handler_name: "Fast Maid New", handler_ext_number: 806 }, "inbound")).toBe("other");
    expect(callScope({ handler_ext_number: 809 }, "inbound")).toBe("other");
    expect(callScope({ caller_did_number: "+12026157744" }, "outbound")).toBe("ndc_outbound");
    expect(callScope({ caller_did_number: "+17035594555" }, "outbound")).toBe("other");
  });
});

describe("launch27 money", () => {
  it("parses $-formatted totals", () => {
    const r = parseLaunch27Event({ event: "quote_created", id: "q1", amount: "$1,222.50" });
    expect(r.ok && r.event.amount).toBe(1222.5);
  });
});

describe("launch27 raw zapier record", () => {
  it("maps Launch27's own field names and takes the event from the URL", async () => {
    const { normalizeLaunch27Body } = await import("@/lib/launch27");
    const b = normalizeLaunch27Body(
      { id: "Q1", name: "Preview User", email: "u@x.com", phone: "+1 703 555 0100", total: "$222.22", services: "Hourly Service", service_date: "2026-12-14", created_by: "Hafsa D" },
      "quote_created",
    );
    const r = parseLaunch27Event(b);
    expect(r.ok && r.event).toMatchObject({ event: "quote_created", id: "Q1", customer_phone: "+17035550100", amount: 222.22, created_by: "Hafsa D", customer_name: "Preview User" });
  });
});

import { quoteEmail, quoteSms, smsAllowedNow } from "@/lib/quoteTemplates";

describe("quotes", () => {
  const q = {
    customerName: "Jane Doe",
    service: "Deep Cleaning",
    frequency: "One-time",
    bedrooms: 3,
    bathrooms: 2,
    serviceDate: new Date("2026-12-15T00:00:00Z"),
    price: 240,
    notes: "Includes inside fridge <b>",
    agentName: "Cem Yilmaz",
    link: "https://x.test/q/abc",
  };
  it("builds the SMS with price, date and STOP", () => {
    const s = quoteSms(q);
    expect(s).toContain("Hi Jane");
    expect(s).toContain("Cem from Next Day Cleaning");
    expect(s).toContain("Deep Cleaning (One-time), 3 bed / 2 bath on Tuesday, December 15: $240.");
    expect(s).toContain("View & approve: https://x.test/q/abc");
    expect(s).toContain("Reply STOP to opt out.");
  });
  it("builds the email and escapes notes", () => {
    const e = quoteEmail({ ...q, price: 199.5 });
    expect(e.subject).toBe("Your Next Day Cleaning quote: $199.50");
    expect(e.html).toContain("&lt;b&gt;");
    expect(e.text).toContain("Price: $199.50");
    expect(e.html).toContain("View &amp; approve quote");
  });
  it("only allows texts 8am–8pm Eastern", () => {
    expect(smsAllowedNow(new Date("2026-12-10T13:00:00Z"))).toBe(true); // 8am EST
    expect(smsAllowedNow(new Date("2026-12-10T12:59:00Z"))).toBe(false); // 7:59am
    expect(smsAllowedNow(new Date("2026-12-11T00:59:00Z"))).toBe(true); // 7:59pm
    expect(smsAllowedNow(new Date("2026-12-11T01:00:00Z"))).toBe(false); // 8pm
  });
});

import { addDays, weekStart, timeSlots, todayEastern } from "@/lib/calendar";

describe("calendar", () => {
  it("does date math", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday -> Monday before
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(timeSlots(7, 9)).toEqual(["7:00 AM", "7:30 AM", "8:00 AM", "8:30 AM"]);
    expect(timeSlots(11, 13)[2]).toBe("12:00 PM");
    expect(todayEastern(new Date("2026-12-11T02:00:00Z"))).toBe("2026-12-10");
  });
});

import { attachmentType, safeFilename } from "../src/lib/attachments";
import { quoteEmail as quoteEmail2 } from "../src/lib/quoteTemplates";

describe("quote attachments", () => {
  it("allows pictures and documents by extension, blocks the rest", () => {
    expect(attachmentType("Kitchen.JPG")).toBe("image/jpeg");
    expect(attachmentType("checklist.pdf")).toBe("application/pdf");
    expect(attachmentType("x.html")).toBeNull();
    expect(attachmentType("x.svg")).toBeNull();
    expect(attachmentType("noext")).toBeNull();
  });
  it("cleans file names", () => {
    expect(safeFilename('a/b\\c:"d".pdf')).toBe("a_b_c_d_.pdf");
  });
  it("lists attachment links in the email", () => {
    const m = quoteEmail2({ customerName: "Jane", service: "Deep Cleaning", frequency: "One-time", bedrooms: null, bathrooms: null, serviceDate: null, price: 200, notes: null, agentName: null, attachments: [{ name: "checklist.pdf", url: "https://x/q/t/files/1" }] });
    expect(m.html).toContain('href="https://x/q/t/files/1"');
    expect(m.text).toContain("checklist.pdf: https://x/q/t/files/1");
  });
});

import { bookingTotals, packageHours, frequencyFor } from "../src/lib/bookingOptions";

describe("booking form", () => {
  it("adds up the summary like Launch27", () => {
    expect(bookingTotals({ service: 179, extras: 20, discount: 10, adjustment: 5, tip: 15 }).total).toBe(209);
    const f = bookingTotals({ service: 179, extras: 20, discount: 10, adjustment: 99, finalPrice: 200, tip: 0 });
    expect(f.adjustment).toBe(11);
    expect(f.total).toBe(200);
  });
  it("reads hours from the package name", () => {
    expect(packageHours("Move in/out Cleaning 5 Labor Hours")).toBe(5);
    expect(packageHours("Up to 2000 sqft (up to 3.5 hours with 2 cleaners)")).toBe(3.5);
    expect(packageHours("Thorough House Cleaning up to 1500 sq ft")).toBeNull();
  });
  it("maps quote frequency", () => {
    expect(frequencyFor("Every 2 weeks")).toBe("Biweekly");
    expect(frequencyFor("One-time")).toBe("One Time");
  });
});

import { parseCsv, rowsToCustomers, toCsv } from "../src/lib/customerCsv";

describe("customers csv", () => {
  it("parses quoted fields and maps Launch27-style headers", () => {
    const rows = parseCsv('First Name,Last Name,Email,Phone,Address\r\nJane,Doe,JANE@X.COM,(703) 555-0101,"1 Main St, Apt 2"\r\n');
    const [c] = rowsToCustomers(rows);
    expect(c.name).toBe("Jane Doe");
    expect(c.email).toBe("jane@x.com");
    expect(c.phone).toBe("+17035550101");
    expect(c.address).toBe("1 Main St, Apt 2");
  });
  it("round-trips through toCsv", () => {
    const csv = toCsv(["a", "b"], [['x "y"', "1,2"]]);
    expect(parseCsv(csv)).toEqual([["a", "b"], ['x "y"', "1,2"]]);
  });
});

import { computeTeamKpis } from "../src/lib/teamKpi";

describe("team kpis", () => {
  it("counts jobs, ratings and recurring customers earned / cancelled", () => {
    const d = (s: string) => new Date(`${s}T00:00:00Z`);
    const base = { teamId: "t1", amount: 100, rating: null, cancelledAt: null, createdAt: d("2026-12-01"), serviceDate: d("2026-12-05"), frequency: "One Time", status: "ACTIVE" as const };
    const k = computeTeamKpis(["t1"], [
      { ...base, customerKey: "a", rating: 5 },
      { ...base, customerKey: "b", rating: 3, frequency: "Weekly" },
      { ...base, customerKey: "b", frequency: "Weekly", serviceDate: d("2026-12-12") },
      { ...base, customerKey: "c", frequency: "Biweekly", status: "CANCELLED", cancelledAt: d("2026-12-06") },
      { ...base, customerKey: "z", teamId: "t2" },
    ], d("2026-12-01"), d("2026-12-31"))[0];
    expect(k.jobs).toBe(3);
    expect(k.revenue).toBe(300);
    expect(k.avgRating).toBe(4);
    expect(k.fiveStars).toBe(1);
    expect(k.lowRatings).toBe(1);
    expect(k.recurringEarned).toBe(1);
    expect(k.recurringCancelled).toBe(1);
    expect(k.netRecurring).toBe(0);
    expect(k.cancelledJobs).toBe(1);
  });
});

import { ratingEmail } from "../src/lib/ratingRequest";

describe("rating email", () => {
  it("has five star links to the rating page", () => {
    const m = ratingEmail({ name: "Jane Doe", teamName: "Saili", date: "2026-12-12", link: "https://x/r/abc" });
    expect(m.subject).toContain("Saturday, December 12");
    for (const n of [1, 2, 3, 4, 5]) expect(m.html).toContain(`https://x/r/abc?stars=${n}`);
    expect(m.text).toContain("https://x/r/abc");
    expect(m.html).toContain("Hi Jane");
  });
});

import { validTwilioSignature } from "../src/lib/twilioSignature";

describe("twilio signature", () => {
  it("matches Twilio's documented example", () => {
    // Example from Twilio's security docs.
    const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
    expect(validTwilioSignature("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", params, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=")).toBe(true);
    expect(validTwilioSignature("12345", "https://mycompany.com/myapp.php?foo=1&bar=2", params, "wrong")).toBe(false);
  });
});

import { frequencyWeeks, forecastDates } from "../src/lib/recurring";
describe("recurring forecast", () => {
  it("reads frequencies", () => {
    expect(frequencyWeeks("Weekly")).toBe(1);
    expect(frequencyWeeks("Biweekly (0% for the First Booking)")).toBe(2);
    expect(frequencyWeeks("Every 3 Weeks")).toBe(3);
    expect(frequencyWeeks("Monthly")).toBe(4);
    expect(frequencyWeeks("One Time")).toBeNull();
    expect(frequencyWeeks(null)).toBeNull();
  });
  it("lists visits in range, after start, before the next real booking", () => {
    expect(forecastDates("2026-12-16", 1, "2026-12-14", "2026-12-21")).toEqual([]);
    expect(forecastDates("2026-12-16", 1, "2026-12-21", "2026-12-28")).toEqual(["2026-12-23"]);
    expect(forecastDates("2026-12-15", 2, "2026-12-01", "2027-01-31")).toEqual(["2026-12-29", "2027-01-12", "2027-01-26"]);
    expect(forecastDates("2026-12-15", 2, "2026-12-01", "2027-01-31", "2027-01-12")).toEqual(["2026-12-29"]);
    expect(forecastDates("2026-01-06", 2, "2026-12-21", "2027-01-04")).toEqual(["2026-12-22"]);
  });
});

import { missedCalls, missedByCaller, missedByDay } from "../src/lib/missedCalls";

describe("missed calls", () => {
  const row = (o: Partial<import("../src/lib/missedCalls").CallRow>) => ({
    zoomCallId: Math.random().toString(), callId: null, answered: false, direction: "inbound",
    fromNumber: "+12025550101", toNumber: null, startedAt: new Date("2026-12-10T15:00:00Z"), leadId: null, ...o,
  });
  it("groups queue legs and counts a call as missed only when no leg answered", () => {
    const calls = [
      row({ callId: "a" }), row({ callId: "a" }), // missed, 2 legs
      row({ callId: "b", fromNumber: "+12025550102" }), row({ callId: "b", answered: true, fromNumber: "+12025550102" }), // answered
      row({ callId: "c", fromNumber: "+12025550103", startedAt: new Date("2026-12-11T03:00:00Z") }), // 10pm ET on Dec 10
    ];
    const m = missedCalls(calls);
    expect(m.map((x) => x.key).sort()).toEqual(["a", "c"]);
    expect(m.every((x) => x.day === "2026-12-10")).toBe(true);
  });
  it("marks a missed call as called back after a later outbound call to that number", () => {
    const calls = [
      row({ callId: "a" }),
      row({ callId: "o", direction: "outbound", agentId: "ag1", fromNumber: "+12026157744", toNumber: "(202) 555-0101", startedAt: new Date("2026-12-10T15:10:00Z") }),
      row({ callId: "d", fromNumber: "+12025550199" }),
    ];
    const m = missedCalls(calls);
    expect(m.find((x) => x.key === "a")?.calledBackAt).not.toBeNull();
    expect(m.find((x) => x.key === "a")?.calledBackBy).toBe("ag1");
    expect(missedByDay(m)).toEqual([{ day: "2026-12-10", missed: 2, callers: 2, notCalledBack: 1 }]);
  });
  it("shows one row per caller with every call time, and the call-back after the newest call", () => {
    const at = (t: string) => new Date(`2026-12-10T${t}:00Z`);
    const calls = [
      row({ callId: "a", startedAt: at("12:14"), leadId: "l1" }),
      row({ callId: "b", startedAt: at("12:58"), fromNumber: "(202) 555-0101" }),
      row({ callId: "o", direction: "outbound", toNumber: "+12025550101", startedAt: at("13:00") }),
      row({ callId: "c", startedAt: at("14:00"), fromNumber: "+12025550102" }),
      row({ callId: "x", startedAt: at("11:00"), fromNumber: null }),
      row({ callId: "y", startedAt: at("11:05"), fromNumber: null }),
    ];
    const list = missedByCaller(missedCalls(calls));
    expect(list.map((c) => [c.key, c.times.length])).toEqual([["c", 1], ["b", 2], ["y", 1], ["x", 1]]);
    expect(list[1]).toMatchObject({ leadId: "l1", calledBackAt: at("13:00"), times: [at("12:58"), at("12:14")] });
    // Called again after the call back: needs another call back.
    const again = missedByCaller(missedCalls([...calls, row({ callId: "d", startedAt: at("15:00") })]));
    expect(again[0]).toMatchObject({ key: "d", calledBackAt: null });
    expect(again[0].times).toHaveLength(3);
  });
});

import { isRecurringCustomer, promoSms, personalize } from "../src/lib/promotions";

describe("promotions", () => {
  const b = (status: string, frequency: string | null, day: string) => ({ status, frequency, serviceDate: new Date(day), createdAt: new Date(day) });
  it("treats Recurring status or a live repeating latest booking as recurring", () => {
    expect(isRecurringCustomer("RECURRING", [])).toBe(true);
    expect(isRecurringCustomer("QUOTED", [])).toBe(false);
    expect(isRecurringCustomer("BOOKED", [b("ACTIVE", "Biweekly", "2026-12-14")])).toBe(true);
    expect(isRecurringCustomer("BOOKED", [b("COMPLETED", "One Time", "2026-12-01")])).toBe(false);
    // Recurring service cancelled: the latest booking is cancelled, so deals may go out again.
    expect(isRecurringCustomer("BOOKED", [b("COMPLETED", "Weekly", "2026-12-01"), b("CANCELLED", "Weekly", "2026-12-08")])).toBe(false);
  });
  it("personalizes and adds the STOP line once", () => {
    expect(personalize("Hi {name}!", "Jane Doe")).toBe("Hi Jane!");
    expect(promoSms("Hi {name}, 10% off", null)).toBe("Hi there, 10% off\nReply STOP to opt out.");
    expect(promoSms("Deal. Reply STOP to opt out", "A")).toBe("Deal. Reply STOP to opt out");
  });
});

import { easternMidnight, parseRange } from "../src/lib/dateRange";

describe("date range", () => {
  it("uses Eastern midnight in winter and summer", () => {
    expect(easternMidnight("2026-12-10").toISOString()).toBe("2026-12-10T05:00:00.000Z");
    expect(easternMidnight("2026-07-04").toISOString()).toBe("2026-07-04T04:00:00.000Z");
  });
  it("custom range includes both days and swaps reversed dates", () => {
    const r = parseRange({ from: "2026-12-10", to: "2026-12-01" });
    expect([r.from, r.to]).toEqual(["2026-12-01", "2026-12-10"]);
    expect(r.until.toISOString()).toBe("2026-12-11T05:00:00.000Z");
    expect(parseRange({ days: "30" }).days).toBe(30);
  });
});

describe("quick ranges use New York days", () => {
  it("Today starts at midnight Eastern, not 24h ago", () => {
    const now = new Date("2026-12-11T13:56:00Z"); // 8:56 AM ET
    expect(parseRange({ days: "1" }, now).since.toISOString()).toBe("2026-12-11T05:00:00.000Z");
    expect(parseRange({ days: "7" }, now).since.toISOString()).toBe("2026-12-05T05:00:00.000Z");
  });
});

import { mentionsNextDay, textsFromZoomTranscript } from "../src/lib/transcribe";

describe("direct-number call detection", () => {
  it("finds Next Day in a transcript", () => {
    expect(mentionsNextDay("Hi, this is Cem, I am calling from Next Day Cleaning about your quote")).toContain("Next Day Cleaning");
    expect(mentionsNextDay("hello this is cem from nextday cleaning")).not.toBeNull();
    expect(mentionsNextDay("Hi, this is Cem from Fast Maid Service, we can come the next day")).toBeNull();
    expect(mentionsNextDay("Thank you for calling Next Day, this is Zeliha")).not.toBeNull();
    expect(mentionsNextDay("Hi, this is Cem from Fast Maid Service")).toBeNull();
  });
  it("reads Zoom transcript JSON", () => {
    expect(textsFromZoomTranscript({ timeline: [{ text: "Hello" }, { users: [], text: "Next Day Cleaning" }] })).toBe("Hello Next Day Cleaning");
  });
});

import { scrubPayload } from "../src/lib/scrub";

describe("card scrubbing", () => {
  it("drops customer_notes and masks card-like numbers, keeps phones and dates", () => {
    const out = scrubPayload({ customer_notes: "4111 1111 1111 1111 12/31 123", staff_notes: "card 4111-1111-1111-1111 called from (832) 561-3835", created_at: "2026-12-11T10:48:53-05:00", id: "175220" }) as Record<string, string>;
    expect(out.customer_notes).toBeUndefined();
    expect(out.staff_notes).toBe("card [card removed] called from (832) 561-3835");
    expect(out.created_at).toBe("2026-12-11T10:48:53-05:00");
    expect(out.id).toBe("175220");
  });
});

import { parseDurationMin, parseStartMin, scheduleFields } from "../src/lib/launch27Schedule";

describe("Launch27 booking → scheduler", () => {
  it("reads the arrival time", () => {
    expect(parseStartMin("7:00am - 8:00am")).toBe(420);
    expect(parseStartMin("12:30pm - 1:30pm")).toBe(750);
    expect(parseStartMin("", "2026-12-23T09:15:00-05:00")).toBe(555);
  });
  it("reads the length", () => {
    expect(parseDurationMin("2 hours 30 minutes", "")).toBe(150);
    expect(parseDurationMin("0 hours 0 minutes", "Up to 1500 sqft ( up to 3 hours with 2 cleaners)")).toBe(180);
    expect(parseDurationMin("", "Deep House Cleaning")).toBe(180);
  });
  it("maps the payload", () => {
    const f = scheduleFields({ service_date: "2026-12-23", service_time: "7:00am - 8:00am", city: "Washington", frequency: "One Time", service: "Up to 600 sqft. (Up to 2 hours with 2 cleaners)" });
    expect(f.serviceDate?.toISOString()).toBe("2026-12-23T00:00:00.000Z");
    expect(f.startMin).toBe(420);
    expect(f.durationMin).toBe(60); // arrival window 7–8 AM, as Launch27 shows it
    expect(scheduleFields({ service_date: "2026-12-23", service_time: "7:00am", service: "Up to 2 hours" }).durationMin).toBe(120);
    expect(f.city).toBe("Washington");
  });
});

import { moneyValue, parseEndMin, priceFields } from "../src/lib/launch27Schedule";

describe("Launch27 booking → booking page (time range + prices)", () => {
  it("uses the booking's time range when it is longer than an arrival window", () => {
    expect(parseEndMin("10:00am - 2:00pm")).toBe(840);
    const f = scheduleFields({ service_date: "2026-12-17", service_time: "10:00am - 2:00pm", time_estimate: "3 hours", service: "Move out cleaning" });
    expect(f.startMin).toBe(600);
    expect(f.durationMin).toBe(240);
  });
  it("reads money", () => {
    expect(moneyValue("$1,050.00")).toBe(1050);
    expect(moneyValue("-$10.00")).toBe(-10);
    expect(moneyValue("($10.00)")).toBe(-10);
    expect(moneyValue("")).toBeNull();
  });
  it("maps the price breakdown; a missing adjustment is the difference to the total", () => {
    const p = priceFields({ "Service Price": "$120.00", Total: "$110.00" });
    expect(p.servicePrice).toBe(120);
    expect(p.amount).toBe(110);
    expect(p.adjustment).toBe(-10);
    expect(priceFields({ price_adjustment: "-10", service_price: "120", final_price: "110" }).adjustment).toBe(-10);
  });
});

import { teamKpiBookings } from "../src/lib/teamKpi";

describe("Teams page lists", () => {
  const from = new Date("2026-12-01T00:00:00Z"), to = new Date("2026-12-18T00:00:00Z");
  const base = { teamId: "t1", amount: 100, rating: null, serviceDate: new Date("2026-12-10T00:00:00Z"), cancelledAt: null };
  const rows = [
    { ...base, id: "a", customerKey: "c1", status: "ACTIVE" as const, frequency: "Biweekly", createdAt: new Date("2026-12-02T10:00:00Z") },
    { ...base, id: "b", customerKey: "c1", status: "ACTIVE" as const, frequency: "Biweekly", createdAt: new Date("2026-12-05T10:00:00Z") },
    { ...base, id: "c", customerKey: "c2", status: "CANCELLED" as const, frequency: "Weekly", createdAt: new Date("2026-11-01T10:00:00Z"), cancelledAt: new Date("2026-12-06T10:00:00Z") },
    { ...base, id: "d", customerKey: "c3", teamId: "t2", status: "ACTIVE" as const, frequency: "One Time", createdAt: new Date("2026-12-03T10:00:00Z") },
  ];
  it("lists one booking per new recurring customer (the latest)", () => {
    expect(teamKpiBookings("earned", rows, from, to).map((b) => b.id)).toEqual(["b"]);
  });
  it("lists who cancelled, and filters by team", () => {
    expect(teamKpiBookings("lost", rows, from, to).map((b) => b.id)).toEqual(["c"]);
    expect(teamKpiBookings("cancelled", rows, from, to, to, "t2")).toEqual([]);
    expect(teamKpiBookings("jobs", rows, from, to, to, "t2").map((b) => b.id)).toEqual(["d"]);
  });
});

import { teamNames } from "../src/lib/launch27Schedule";
describe("Launch27 team names", () => {
  it("drops the 'Assigned team(s):' prefix and percentages", () => {
    expect(teamNames("Assigned team(s): Glenda")).toEqual(["Glenda"]);
    expect(teamNames("Assigned team(s): Gloria - 0.00%, Saili")).toEqual(["Gloria", "Saili"]);
    expect(teamNames("Fast Maid")).toEqual(["Fast Maid"]);
  });
});

import { isPlaceholder, rowToBooking } from "../src/lib/launch27Import";
describe("Launch27 import rows", () => {
  const row = { launch27Id: "175277", date: "2026-12-19", startMin: 420, package: "Deep House Cleaning 6 Labor Hours", frequency: "One Time", services: 239, adjustment: 121, total: 360, payment: "paypal", staffNotes: "card 4111 1111 1111 1111" };
  it("maps a booking", () => {
    const b = rowToBooking(row);
    expect(b.durationMin).toBe(360);
    expect(b.amount).toBe(360);
    expect(b.adjustment).toBe(121);
    expect(b.paymentMethod).toBe("Credit card");
    expect(b.notes).toBeNull(); // card number dropped
    expect(rowToBooking({ ...row, package: "Recurring Service", frequency: "Monthly" }).durationMin).toBe(180);
    // the arrival window wins: Launch27 shows 7:00AM - 8:00AM
    expect(rowToBooking({ ...row, arrivalWindow: 60 }).durationMin).toBe(60);
    expect(rowToBooking({ ...row, arrivalWindow: 0 }).durationMin).toBeNull();
  });
  it("skips company placeholder slots", () => {
    expect(isPlaceholder({ ...row, name: "FAST MAID RESERVE" })).toBe(true);
    expect(isPlaceholder({ ...row, name: "Jose Flores" })).toBe(false);
  });
});

import { apiBookingToRaw, hadRecurringPlan, isRepeatVisit, newCustomerByDates } from "../src/lib/launch27Api";
import { scheduleFields as sf2, priceFields as pf2, madeAt } from "../src/lib/launch27Schedule";
import { normalizeLaunch27Body as nb2, parseLaunch27Event as pe2 } from "../src/lib/launch27";
describe("Launch27 API → CRM (no Zapier)", () => {
  const b = {
    id: 175230, service_date: "2026-12-19T17:00:00Z", arrival_window: 60, duration: 0, phone: "(571) 555-0101",
    user: { id: 99, first_name: "Chelsey", last_name: "Warner", name: "Chelsey Warner", email: "c@x.com", is_new_customer: true },
    address: { street: "1 Main St", city: "Arlington", state: "VA", zip: "22201" },
    frequency: { name: "Weekly" }, services: [{ name: "Recurring Service", tags_info: [{ type: "service_category", name: "Recurring Services" }] }],
    teams: [{ title: "Glenda" }], summary: { services: 120, extras: 0, discount: 0, adjustment: -10, tip: 0, total: 110 },
    payment_method_info: { code: "stripe" }, created_by: { name: "Gem Cem" }, created_at: "2026-12-19T14:04:00Z",
  };
  it("builds the same record Zapier sent", () => {
    const raw = apiBookingToRaw(b);
    const f = sf2(raw);
    expect(f.serviceDate?.toISOString()).toBe("2026-12-19T00:00:00.000Z");
    expect(f.startMin).toBe(12 * 60);
    expect(f.durationMin).toBe(60); // arrival window 12–1 PM
    expect(pf2(raw).adjustment).toBe(-10);
    expect(pf2(raw).amount).toBe(110);
    expect(raw.assigned_teams).toBe("Glenda");
    expect(raw.is_new_customer).toBe("true");
    const p = pe2(nb2(raw, "booking_created"));
    expect(p.ok && p.event.id).toBe("175230");
    expect(p.ok && p.event.customer_name).toBe("Chelsey Warner");
    expect(p.ok && p.event.created_by).toBe("Gem Cem");
    expect(p.ok && p.event.new_customer).toBe(true);
  });
  it("new customer = Launch27 account made with the booking, not a years-old account", () => {
    const made = new Date("2026-12-21T16:51:24Z");
    expect(newCustomerByDates(new Date("2026-12-21T16:51:24Z"), made)).toBe(true);
    expect(newCustomerByDates(new Date("2026-12-15T10:00:00Z"), made)).toBe(true); // quote a week earlier
    expect(newCustomerByDates(new Date("2024-03-01T10:00:00Z"), made)).toBe(false); // recurring customer
    expect(newCustomerByDates(null, made)).toBe(false);
    const p = pe2(nb2({ id: "1", is_new_customer: "false" }, "booking_created"));
    expect(p.ok && p.event.new_customer).toBe(false);
  });
  it("repeat visits and date changes are not new bookings", () => {
    const tina = (id: number, day: string, made: string, freq = "Weekly") => ({ id, user: { id: 7 }, frequency: { name: freq }, service_date: day, created_at: made });
    const next = tina(3, "2026-12-29T15:00:00Z", "2026-12-22T13:04:00Z");
    const active = [tina(2, "2026-12-22T15:00:00Z", "2026-12-16T05:26:00Z"), next];
    expect(isRepeatVisit(next, active, [])).toBe(true); // next weekly visit made by hand
    const extra = tina(4, "2026-12-30T15:00:00Z", "2026-12-22T13:04:00Z", "One Time");
    expect(isRepeatVisit(extra, [...active, extra], [])).toBe(false); // left to hadRecurringPlan
    const moved = tina(5, "2026-12-31T15:00:00Z", "2026-12-22T13:04:00Z", "One Time");
    expect(isRepeatVisit(moved, [moved], [tina(1, "2026-12-27T15:00:00Z", "2026-12-01T10:00:00Z", "One Time")])).toBe(true); // date change
  });
  it("bookings of a customer with a recurring plan are not counted", () => {
    const v = (id: number | null, day: string, made: string, freq: string, by = "Gem Cem", user = 7) => ({ id, user: { id: user }, frequency: { name: freq }, service_date: `${day}T15:00:00Z`, created_at: made, created_by: { name: by } });
    const NONE = "0001-01-01T00:00:00Z"; // forecasted visit
    const made = new Date("2026-12-28T15:00:00Z");
    const one = { id: "50", userId: "7", frequency: "One Time", made };
    const self = v(50, "2026-12-30", made.toISOString(), "One Time");
    // Monthly customer whose Dec 30 visit was changed to One Time; the next ones are Monthly.
    expect(hadRecurringPlan(one, [self, v(null, "2027-01-29", NONE, "Monthly")])).toBe(true);
    for (const f of ["Weekly", "Biweekly", "Every 3 Weeks"]) expect(hadRecurringPlan(one, [self, v(41, "2026-12-20", "2026-12-01T10:00:00Z", f)])).toBe(true);
    // Launch27 itself made the plan's next visit after the change.
    expect(hadRecurringPlan(one, [self, v(60, "2027-01-29", "2026-12-28T16:00:00Z", "Monthly", "System"), v(null, "2027-02-26", NONE, "Monthly")])).toBe(true);
    // Only one-time bookings, another customer's plan, or a plan that ended long ago: still counted.
    expect(hadRecurringPlan(one, [self, v(40, "2026-12-01", "2026-11-20T10:00:00Z", "One Time")])).toBe(false);
    expect(hadRecurringPlan(one, [self, v(null, "2027-01-29", NONE, "Monthly", "Gem Cem", 8)])).toBe(false);
    expect(hadRecurringPlan(one, [self, v(40, "2026-06-01", "2026-05-20T10:00:00Z", "Weekly")])).toBe(false);
    // The change split the plan: the monthly visits were made again together with the one-time one.
    const split = [self, v(51, "2027-01-29", made.toISOString(), "Monthly"), v(null, "2027-02-26", NONE, "Monthly")];
    expect(hadRecurringPlan(one, [...split, v(42, "2026-11-04", "2026-10-07T10:00:00Z", "Monthly")])).toBe(true);
    expect(hadRecurringPlan({ id: "", userId: "7", made }, [...split, v(42, "2026-12-02", "2026-11-04T10:00:00Z", "Monthly")])).toBe(true); // the caller on Leads
    // The plan was started after this one-time booking.
    expect(hadRecurringPlan(one, [self, v(61, "2027-01-05", "2026-12-28T18:00:00Z", "Weekly"), v(null, "2027-01-12", NONE, "Weekly")])).toBe(false);
    // A one-time customer starts a plan: counted. A weekly customer moves to biweekly: not counted.
    const plan = { ...one, frequency: "Biweekly" };
    const own = [v(50, "2026-12-30", made.toISOString(), "Biweekly"), v(51, "2027-01-13", made.toISOString(), "Biweekly"), v(null, "2027-01-27", NONE, "Biweekly")];
    expect(hadRecurringPlan(plan, own)).toBe(false);
    expect(hadRecurringPlan(plan, [...own, v(41, "2026-12-22", "2026-12-08T10:00:00Z", "Weekly")])).toBe(true);
  });
  it("booked on = Launch27 created time", () => {
    expect(madeAt({ created_at: "2026-12-19T18:34:36.528Z" })?.toISOString()).toBe("2026-12-19T18:34:36.528Z");
    expect(madeAt({ created_at: "nope" })).toBeNull();
    expect(madeAt({})).toBeNull();
  });
});
