import { describe, expect, it } from "vitest";
import { comesBack, laterOf } from "../src/lib/leadReset";

const reset = new Date("2026-12-23T23:19:59Z");
const before = new Date("2026-12-20T15:00:00Z");
const after = new Date("2026-12-24T15:00:00Z");

describe("start Leads fresh", () => {
  it("periods start at the reset at the earliest", () => {
    expect(laterOf(before, reset)).toBe(reset);
    expect(laterOf(after, reset)).toBe(after);
    expect(laterOf(before, null)).toBe(before);
  });
  it("a hidden open or lost lead who gets in touch again comes back", () => {
    for (const status of ["NEW", "QUOTED", "FOLLOW_UP_2", "LOST"] as const) expect(comesBack({ createdAt: before, status }, after, reset)).toBe(true);
  });
  it("customers and spam stay hidden", () => {
    for (const status of ["BOOKED", "RECURRING", "EXISTING_CUSTOMER", "SPAM"] as const) expect(comesBack({ createdAt: before, status }, after, reset)).toBe(false);
  });
  it("contact from before the reset, newer leads, and no reset change nothing", () => {
    expect(comesBack({ createdAt: before, status: "NEW" }, before, reset)).toBe(false);
    expect(comesBack({ createdAt: after, status: "NEW" }, after, reset)).toBe(false);
    expect(comesBack({ createdAt: before, status: "NEW" }, after, null)).toBe(false);
  });
});
