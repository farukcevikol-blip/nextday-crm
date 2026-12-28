import { describe, expect, it } from "vitest";
import { aggregate, classify, companyInbound, guessLine, legLine, parseCallLegs, parseSms, type LineInfo } from "@/lib/callReport";

const ev = (event: string, user: string, r: Record<string, unknown>) => ({ event, payload: { object: { user_id: user, call_logs: [r] } } });

describe("call report", () => {
  it("finds the company line of a leg", () => {
    expect(legLine({ caller_number: "+17039462204", operator_name: "Fast Maid New", operator_ext_number: 806 }, "inbound", "Cem")).toEqual({ key: "q:806", name: "Fast Maid New (806)" });
    expect(legLine({ caller_number: "+13012811896", callee_did_number: "+15714953230" }, "inbound", "Cem")).toEqual({ key: "n:+15714953230", name: "+15714953230" });
    expect(legLine({ caller_did_number: "+12026157744", callee_number: "+17035550123", operator_name: "NextDay Cleaning", operator_ext_number: 803 }, "outbound", "Cem").key).toBe("n:+12026157744");
    expect(legLine({ caller_number: "821", callee_number: "805" }, "outbound", "Cem").key).toBe("internal");
    // the agent who handled it is not a queue
    expect(legLine({ caller_number: "+14705550000", handler_name: "Cem", handler_ext_number: 819, operator_name: "NextDay New", operator_ext_number: 808 }, "inbound", "Cem").key).toBe("q:808");
  });

  it("guesses company and type from queue names", () => {
    expect(guessLine("q:806", "Fast Maid New (806)")).toEqual({ company: "Fast Maid", kind: "new" });
    expect(guessLine("q:808", "NextDay New (808)")).toEqual({ company: "Next Day Cleaning", kind: "new" });
    expect(guessLine("q:810", "Noble Existing (810)")).toEqual({ company: "Noble", kind: "existing" });
    expect(guessLine("n:+12026157744", null)).toEqual({ company: "Next Day Cleaning", kind: "general" });
    expect(guessLine("n:+15714953230", null)).toEqual({ company: null, kind: "direct" });
  });

  it("counts calls and minutes per agent, company and day", () => {
    const legs = [
      ...parseCallLegs(ev("phone.callee_call_history_completed", "u1", { id: "a", call_id: "c1", direction: "inbound", caller_number: "+17035550001", operator_name: "Fast Maid New", operator_ext_number: 806, call_result: "answered", duration: 120, start_time: "2026-12-14T15:00:00Z" })),
      ...parseCallLegs(ev("phone.callee_call_history_completed", "u2", { id: "b", call_id: "c1", direction: "inbound", caller_number: "+17035550001", operator_name: "Fast Maid New", operator_ext_number: 806, call_result: "no_answer", start_time: "2026-12-14T15:00:00Z" })),
      ...parseCallLegs(ev("phone.caller_call_history_completed", "u1", { id: "c", call_id: "c2", direction: "outbound", caller_did_number: "+15714953230", callee_number: "+17035550001", call_result: "answered", duration: 60, start_time: "2026-12-14T16:00:00Z" })),
      ...parseCallLegs(ev("phone.caller_call_history_completed", "u1", { id: "d", call_id: "c3", direction: "outbound", caller_number: "821", callee_number: "805", call_result: "answered", duration: 60, start_time: "2026-12-14T16:00:00Z" })),
    ];
    expect(legs).toHaveLength(4);
    const lines = new Map<string, LineInfo>([
      ["q:806", { company: "Fast Maid", kind: "new" }],
      ["n:+15714953230", { company: null, kind: "direct" }],
      ["internal", { company: null, kind: "ignore" }],
    ]);
    // the direct-line call goes to Fast Maid · New because that customer called the Fast Maid New queue
    const customers = new Map([["+17035550001", { company: "Fast Maid", kind: "new" }]]);
    const agg = aggregate(legs, lines, new Set(), customers);
    expect(agg.byAgent.get("u1")).toEqual({ inCalls: 1, inSec: 120, outCalls: 1, outConnected: 1, outSec: 60, missed: 0 });
    expect(agg.byAgent.get("u2")?.missed).toBe(1);
    expect(agg.byGroup.get("Fast Maid · New customers")?.outCalls).toBe(1);
    expect(agg.byDayAgent.get("2026-12-14|u1")?.inCalls).toBe(1);
  });
});

describe("call report texts and companies", () => {
  it("reads a Zoom sms_sent event (queue member counts as sender)", () => {
    const sms = parseSms({ event: "phone.sms_sent", payload: { object: { message_id: "m1", date_time: "2026-12-14T15:00:00Z", owner: { type: "callQueue", id: "q1", sms_sender_user_id: "u1" }, sender: { phone_number: "+12026157744", display_name: "Next Day" }, to_members: [{ phone_number: "+17035550001" }], message: "hi" } } });
    expect(sms).toEqual({ id: "m1", ownerId: "u1", ownerName: "Next Day", lineKey: "n:+12026157744", customerNumber: "+17035550001", sentAt: new Date("2026-12-14T15:00:00Z") });
    expect(parseSms({ event: "phone.sms_sent", payload: { object: { message_id: "m2", date_time: "2026-12-14T15:00:00Z", sender: { phone_number: "+12026157744" }, failure_reason: "blocked" } } })).toBeNull();
  });

  it("splits each agent's calls into company + new/existing", () => {
    const legs = parseCallLegs(ev("phone.caller_call_history_completed", "u1", { id: "x", call_id: "c9", direction: "outbound", caller_did_number: "+12026157744", callee_number: "+17035550002", call_result: "answered", duration: 30, start_time: "2026-12-14T16:00:00Z" }));
    const lines = new Map<string, LineInfo>([["n:+12026157744", { company: "Next Day Cleaning", kind: "general" }]]);
    const agg = aggregate(legs, lines, new Set(), new Map([["+17035550002", { company: "Next Day Cleaning", kind: "existing" }]]));
    expect(agg.byAgentCompanyKind.get("u1|Next Day Cleaning|existing")?.outCalls).toBe(1);
    expect(classify(legs[0], lines.get("n:+12026157744"), new Set())).toEqual({ company: "Next Day Cleaning", kind: "general" });
  });
});

describe("company boxes", () => {
  const call = (id: string, customerNumber: string | null, at: string, kind?: string) => ({ id, company: "Next Day Cleaning", customerNumber, startedAt: new Date(at), kind });
  it("counts a customer who calls several times in a day once", () => {
    const ci = companyInbound([
      call("1", "+17035550001", "2026-12-24T12:14:00Z", "new"),
      call("2", "+17035550001", "2026-12-24T12:16:00Z", "new"),
      call("3", "+17035550001", "2026-12-24T12:18:00Z"),
      call("4", "+17035550001", "2026-12-25T12:14:00Z", "new"), // next day counts again
      call("5", null, "2026-12-24T12:14:00Z"),
      call("6", null, "2026-12-24T12:14:00Z"),
    ]).get("Next Day Cleaning")!;
    expect([ci.inbound.size, ci.newAns.size, ci.existingAns.size, ci.calls]).toEqual([4, 2, 0, 6]);
  });
  it("counts someone who reached both lines by the first one that day", () => {
    const boxes = (first: string, second: string) => {
      const a = call("1", "+17035550002", "2026-12-24T13:46:00Z", first);
      const b = call("2", "+17035550002", "2026-12-24T13:47:00Z", second);
      const ci = companyInbound([b, a]).get("Next Day Cleaning")!; // newest first, like the database
      return [ci.inbound.size, ci.newAns.size, ci.existingAns.size];
    };
    expect(boxes("existing", "new")).toEqual([1, 0, 1]); // nobody picked up on Existing
    expect(boxes("new", "existing")).toEqual([1, 1, 0]);
  });
});
