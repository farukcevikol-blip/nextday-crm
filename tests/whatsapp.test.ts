import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { matchBookings, otwText, parseCommand, type BookingRow } from "@/lib/waBot";
import { parseIncoming, validMetaSignature, waToE164 } from "@/lib/whatsapp";
import { pickCard } from "@/lib/stripe";

describe("WhatsApp assistant commands", () => {
  it("reads commands in English and Turkish", () => {
    expect(parseCommand("today")).toEqual({ kind: "today" });
    expect(parseCommand("Bugün")).toEqual({ kind: "today" });
    expect(parseCommand("yardım")).toEqual({ kind: "help" });
    expect(parseCommand("2")).toEqual({ kind: "pick", n: 2 });
    expect(parseCommand("EVET")).toEqual({ kind: "yes" });
    expect(parseCommand("yes")).toEqual({ kind: "yes" });
    expect(parseCommand("Hayır")).toEqual({ kind: "no" });
    expect(parseCommand("what's up")).toEqual({ kind: "unknown" });
  });

  it("reads on-the-way with minutes and team numbers", () => {
    expect(parseCommand("otw Smith")).toEqual({ kind: "otw", query: "smith", minutes: undefined });
    expect(parseCommand("otw jane smith 20")).toEqual({ kind: "otw", query: "jane smith", minutes: 20 });
    expect(parseCommand("yolda smith 15 dk")).toEqual({ kind: "otw", query: "smith", minutes: 15 });
    expect(parseCommand("otw team 3")).toEqual({ kind: "otw", query: "team 3", minutes: undefined });
    expect(parseCommand("otw team 3 25")).toEqual({ kind: "otw", query: "team 3", minutes: 25 });
  });

  it("reads charge with an optional amount", () => {
    expect(parseCommand("charge smith")).toEqual({ kind: "charge", query: "smith", amount: undefined });
    expect(parseCommand("charge smith 195")).toEqual({ kind: "charge", query: "smith", amount: 195 });
    expect(parseCommand("çek smith $180.50")).toEqual({ kind: "charge", query: "smith", amount: 180.5 });
    expect(parseCommand("charge team 3")).toEqual({ kind: "charge", query: "team 3" });
  });

  const rows: BookingRow[] = [
    { id: "a", name: "Jane Smith", phone: "+17035550123", team: "Team 3", startMin: 540, amount: 180 },
    { id: "b", name: "John Smith", phone: "+12025559876", team: "Team 1", startMin: 600, amount: 150 },
    { id: "c", name: "Ayşe Kılıç", phone: "+15715551111", team: "Team 2", startMin: 660, amount: null },
  ];

  it("finds today's booking by name, phone or team", () => {
    expect(matchBookings(rows, "smith").map((r) => r.id)).toEqual(["a", "b"]);
    expect(matchBookings(rows, "jane smith").map((r) => r.id)).toEqual(["a"]);
    expect(matchBookings(rows, "ayse kilic").map((r) => r.id)).toEqual(["c"]);
    expect(matchBookings(rows, "9876").map((r) => r.id)).toEqual(["b"]);
    expect(matchBookings(rows, "team 3").map((r) => r.id)).toEqual(["a"]);
    expect(matchBookings(rows, "nobody")).toEqual([]);
  });

  it("writes the customer's on-the-way text", () => {
    expect(otwText("jane smith", 20)).toBe("Hi Jane, this is Next Day Cleaning. Your cleaning team is on the way and should arrive in about 20 minutes. See you soon! Reply STOP to opt out.");
    expect(otwText(null)).toBe("Hi, this is Next Day Cleaning. Your cleaning team is on the way. See you soon! Reply STOP to opt out.");
  });
});

describe("WhatsApp webhook", () => {
  it("checks Meta's signature", () => {
    const body = '{"a":1}';
    const sig = "sha256=" + createHmac("sha256", "secret").update(body).digest("hex");
    expect(validMetaSignature("secret", body, sig)).toBe(true);
    expect(validMetaSignature("secret", body + " ", sig)).toBe(false);
    expect(validMetaSignature("secret", body, "")).toBe(false);
  });

  it("reads text messages and skips status updates", () => {
    const payload = {
      entry: [{ changes: [{ value: {
        contacts: [{ wa_id: "17035550123", profile: { name: "Cem" } }],
        messages: [
          { from: "17035550123", id: "wamid.1", type: "text", text: { body: "today" } },
          { from: "17035550123", id: "wamid.2", type: "image", image: {} },
        ],
      } }, { value: { statuses: [{ id: "wamid.x", status: "read" }] } }] }],
    };
    expect(parseIncoming(payload)).toEqual([{ from: "17035550123", id: "wamid.1", text: "today", name: "Cem" }]);
    expect(waToE164("17035550123")).toBe("+17035550123");
  });
});

describe("Stripe", () => {
  it("uses the default card, else the first", () => {
    const pms = [{ id: "pm_1", card: { brand: "visa", last4: "1111" } }, { id: "pm_2", card: { brand: "amex", last4: "0005" } }];
    expect(pickCard(pms, "pm_2")?.id).toBe("pm_2");
    expect(pickCard(pms, null)?.id).toBe("pm_1");
    expect(pickCard([], null)).toBeNull();
  });
});
