import { describe, expect, it } from "vitest";
import { parseZoomText, parseZoomTextEvent } from "@/lib/zoomTexts";

describe("Zoom texts → CRM conversation", () => {
  it("reads an outgoing text from the phone.sms_sent webhook", () => {
    const t = parseZoomTextEvent({
      event: "phone.sms_sent",
      payload: { object: { message_id: "m1", date_time: "2026-12-17T16:00:00Z", message: "Hi! Your quote is ready.", sender: { phone_number: "+12026157744", display_name: "Cem" }, to_members: [{ phone_number: "(703) 380-9182" }] } },
    });
    expect(t).toMatchObject({ id: "m1", direction: "out", customerNumber: "+17033809182", ourNumber: "+12026157744", body: "Hi! Your quote is ready.", senderName: "Cem" });
  });
  it("reads an incoming customer reply from phone.sms_received", () => {
    const t = parseZoomTextEvent({
      event: "phone.sms_received",
      payload: { object: { message_id: "m2", date_time: "2026-12-17T16:05:00Z", message: "STOP", sender: { phone_number: "+17033809182" }, to_members: [{ phone_number: "+12026157744" }] } },
    });
    expect(t).toMatchObject({ direction: "in", customerNumber: "+17033809182", ourNumber: "+12026157744", body: "STOP", senderName: null });
  });
  it("skips failed texts, internal extensions and other events", () => {
    expect(parseZoomText({ message_id: "m3", date_time: "2026-12-17T16:00:00Z", failure_reason: "x", sender: { phone_number: "+12026157744" }, to_members: [{ phone_number: "+17033809182" }] }, "out")).toBeNull();
    expect(parseZoomText({ message_id: "m4", date_time: "2026-12-17T16:00:00Z", sender: { phone_number: "+12026157744" }, to_members: [{ phone_number: "821" }] }, "out")).toBeNull();
    expect(parseZoomTextEvent({ event: "phone.callee_ended", payload: { object: {} } })).toBeNull();
  });
  it("labels a picture-only text", () => {
    const t = parseZoomText({ message_id: "m5", date_time: "2026-12-17T16:00:00Z", attachments: [{}], sender: { phone_number: "+17033809182" }, to_members: [{ phone_number: "+12026157744" }] }, "in");
    expect(t?.body).toBe("[Picture / file sent in Zoom]");
  });
});
