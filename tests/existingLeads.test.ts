import { describe, expect, it } from "vitest";
import { bookedBefore, launch27PhoneQuery } from "../src/lib/launch27Api";

describe("launch27PhoneQuery", () => {
  it("formats E.164 like Launch27 shows it", () => {
    expect(launch27PhoneQuery("+17032269171")).toBe("(703) 226-9171");
    expect(launch27PhoneQuery("7032269171")).toBe("(703) 226-9171");
    expect(launch27PhoneQuery("+44123")).toBeNull();
    expect(launch27PhoneQuery(null)).toBeNull();
  });
});

describe("bookedBefore", () => {
  const lead = new Date("2026-12-23T17:00:00Z");
  it("a booking made days before the lead = existing customer", () => {
    expect(bookedBefore([{ created_at: "2026-12-08T15:00:00Z" }], lead)).toBe(true);
  });
  it("booked yesterday or this morning and calls today = existing customer", () => {
    expect(bookedBefore([{ created_at: "2026-12-22T17:55:00Z" }], lead)).toBe(true);
    expect(bookedBefore([{ created_at: "2026-12-23T14:00:00Z" }], lead)).toBe(true);
  });
  it("a booking made during or after the call = new customer", () => {
    expect(bookedBefore([{ created_at: "2026-12-23T17:20:00Z" }], lead)).toBe(false);
    expect(bookedBefore([{ created_at: "2026-12-23T16:00:00Z" }], lead)).toBe(false);
    expect(bookedBefore([], lead)).toBe(false);
  });
});

describe("bookedBefore ignores forecasted visits", () => {
  it("created_at 0001-01-01 is not a real booking time", () => {
    expect(bookedBefore([{ created_at: "0001-01-01T00:00:00Z" }], new Date("2026-12-18T15:00:00Z"))).toBe(false);
  });
});
