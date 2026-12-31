import { describe, expect, it } from "vitest";
import { callSetsAgent } from "../src/lib/leadStatus";

describe("callSetsAgent", () => {
  it("a call sets the agent of an unassigned or new lead", () => {
    expect(callSetsAgent({ agentId: null, agentLocked: false, status: "BOOKED" })).toBe(true);
    expect(callSetsAgent({ agentId: "a", agentLocked: false, status: "NEW" })).toBe(true);
    expect(callSetsAgent({ agentId: "a", agentLocked: false, status: "QUOTED" })).toBe(false);
  });
  it("a hand-picked agent stays", () => {
    expect(callSetsAgent({ agentId: "a", agentLocked: true, status: "NEW" })).toBe(false);
  });
});
