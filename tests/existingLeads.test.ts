import { describe, expect, it } from "vitest";
import { customerStatus, launch27PhoneQuery } from "../src/lib/launch27Api";

describe("launch27PhoneQuery", () => {
  it("formats E.164 like Launch27 shows it", () => {
    expect(launch27PhoneQuery("+17032269171")).toBe("(703) 226-9171");
    expect(launch27PhoneQuery("7032269171")).toBe("(703) 226-9171");
    expect(launch27PhoneQuery("+44123")).toBeNull();
    expect(launch27PhoneQuery(null)).toBeNull();
  });
});

describe("customerStatus", () => {
  const lead = new Date("2026-12-23T17:00:00Z");
  it("a booking made days before the lead = existing customer", () => {
    expect(customerStatus([{ created_at: "2026-12-08T15:00:00Z" }], lead)).toBe("current");
  });
  it("booked yesterday or this morning and calls today = existing customer", () => {
    expect(customerStatus([{ created_at: "2026-12-22T17:55:00Z" }], lead)).toBe("current");
    expect(customerStatus([{ created_at: "2026-12-23T14:00:00Z" }], lead)).toBe("current");
  });
  it("a booking made during or after the call = new customer", () => {
    expect(customerStatus([{ created_at: "2026-12-23T17:20:00Z" }], lead)).toBe("none");
    expect(customerStatus([{ created_at: "2026-12-23T16:00:00Z" }], lead)).toBe("none");
    expect(customerStatus([], lead)).toBe("none");
  });
});

describe("customerStatus ignores forecasted visits", () => {
  it("created_at 0001-01-01 is not a real booking time", () => {
    expect(customerStatus([{ created_at: "0001-01-01T00:00:00Z" }], new Date("2026-12-18T15:00:00Z"))).toBe("none");
  });
});

describe("customerStatus: last cleaning over 12 months ago", () => {
  const at = new Date("2026-12-29T18:04:00Z");
  const old = [
    { created_at: "2024-04-26T18:15:51Z", service_date: "2024-04-29T16:00:00Z" },
    { created_at: "2024-10-25T16:43:29Z", service_date: "2024-10-29T13:00:00Z" },
  ];
  it("is a returning customer, so a lead again", () => {
    expect(customerStatus(old, at)).toBe("returning");
    expect(customerStatus([...old, { created_at: "2025-12-20T15:00:00Z", service_date: "2025-12-28T15:00:00Z" }], at)).toBe("returning");
  });
  it("one visit in the last 12 months or still to come = existing customer", () => {
    expect(customerStatus([...old, { created_at: "2025-12-20T15:00:00Z", service_date: "2025-12-30T15:00:00Z" }], at)).toBe("current");
    expect(customerStatus([...old, { created_at: "2025-11-01T15:00:00Z", service_date: "2027-01-04T15:00:00Z" }], at)).toBe("current");
  });
  it("the booking they make during the call does not count against them", () => {
    expect(customerStatus([...old, { created_at: "2026-12-29T18:20:00Z", service_date: "2027-01-02T15:00:00Z" }], at)).toBe("returning");
  });
});
