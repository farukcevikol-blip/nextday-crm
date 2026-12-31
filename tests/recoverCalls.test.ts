import { describe, expect, it } from "vitest";
import { pickMissedCalls } from "@/lib/recoverCalls";
import { parseZoomCallEvent } from "@/lib/zoom";

const NOW = Date.parse("2026-12-31T17:00:00Z");
const call = (r: Record<string, unknown>, user = "u1") =>
  parseZoomCallEvent({
    event: r.direction === "outbound" ? "phone.caller_call_history_completed" : "phone.callee_call_history_completed",
    payload: { object: { user_id: user, call_logs: [{ direction: "inbound", caller_number: "+17035550001", call_result: "answered", duration: 60, start_time: "2026-12-31T12:00:00Z", ...r }] } },
  });
const nextDay = { operator_name: "NextDay New", operator_ext_number: 808 };
const agents = new Map([["u1", "a1"], ["u2", "a2"]]);
const pick = (calls: ReturnType<typeof call>, stored: Parameters<typeof pickMissedCalls>[1] = []) => pickMissedCalls(calls, stored, agents, NOW).map((c) => c.zoomCallId);

describe("missed calls after an outage", () => {
  it("takes only Next Day calls, oldest first", () => {
    expect(pick([
      ...call({ id: "late", ...nextDay, start_time: "2026-12-31T13:00:00Z" }),
      ...call({ id: "fastmaid", operator_name: "Fast Maid New", operator_ext_number: 806 }),
      ...call({ id: "existing", operator_name: "NextDay Existing", operator_ext_number: 809 }),
      ...call({ id: "out", direction: "outbound", caller_did_number: "+12026157744", callee_number: "+17035550001", start_time: "2026-12-31T14:00:00Z" }),
      ...call({ id: "own-line", direction: "outbound", caller_did_number: "+15714953230", callee_number: "+17035550001" }),
      ...call({ id: "early", ...nextDay }),
    ])).toEqual(["early", "late", "out"]);
  });

  it("skips calls that are already stored, by id or by call + agent + outcome", () => {
    const calls = [...call({ id: "x1", call_id: "c1", ...nextDay }), ...call({ id: "x2", call_id: "c1", ...nextDay }, "u2"), ...call({ id: "x3", call_id: "c3", ...nextDay })];
    expect(pick(calls, [
      { zoomCallId: "x3", callId: "c3", agentId: "a1", answered: true },
      { zoomCallId: "other-id", callId: "c1", agentId: "a1", answered: true },
    ])).toEqual(["x2"]);
    // the stored missed ring does not hide the answered leg
    expect(pick(call({ id: "x1", call_id: "c1", ...nextDay }), [{ zoomCallId: "ring", callId: "c1", agentId: "a1", answered: false }])).toEqual(["x1"]);
  });

  it("waits for calls Zoom may still send, and takes a repeated leg once", () => {
    expect(pick(call({ id: "new", ...nextDay, start_time: "2026-12-31T16:45:00Z" }))).toEqual([]);
    expect(pick([...call({ id: "a", ...nextDay }), ...call({ id: "a", ...nextDay })])).toEqual(["a"]);
  });
});
