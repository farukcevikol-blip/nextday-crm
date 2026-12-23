import { describe, expect, it } from "vitest";
import { parseZoomRingEvent } from "../src/lib/zoom";

const ev = (event: string, object: Record<string, unknown>) => ({ event, payload: { object } });

describe("parseZoomRingEvent", () => {
  it("sees a NextDay New queue call while it rings", () => {
    const r = parseZoomRingEvent(ev("phone.callee_ringing", {
      call_id: "c1",
      caller: { phone_number: "+17035550123" },
      callee: { user_id: "u1", name: "Cem", extension_type: "user" },
      forwarded_by: { extension_number: "808", extension_type: "callQueue", name: "NextDay New" },
    }));
    expect(r).toMatchObject({ event: "ringing", callId: "c1", callerNumber: "+17035550123", ndcNew: true, agentExtId: "u1" });
  });
  it("finds the queue by name too, and marks answered", () => {
    const r = parseZoomRingEvent(ev("phone.callee_answered", { caller: { phone_number: "7035550123" }, callee: { user_id: "u2" }, redirect_forwarded_by: { name: "nextday new" } }));
    expect(r?.event).toBe("answered");
    expect(r?.ndcNew).toBe(true);
  });
  it("ignores other companies' queues and direct calls", () => {
    expect(parseZoomRingEvent(ev("phone.callee_ringing", { caller: { phone_number: "+17035550123" }, callee: { user_id: "u1" }, forwarded_by: { extension_number: "806", name: "Fast Maid New" } }))?.ndcNew).toBe(false);
    expect(parseZoomRingEvent(ev("phone.callee_ringing", { caller: { phone_number: "+17035550123" }, callee: { user_id: "u1", extension_number: "819" } }))?.ndcNew).toBe(false);
  });
});
