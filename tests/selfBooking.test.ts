import { describe, expect, it } from "vitest";
import { apiBookingToRaw } from "../src/lib/launch27Api";
import { selfBooked } from "../src/lib/selfBooking";

const booking = (created_by: unknown) => ({ id: 1, service_date: "2026-12-31T15:00:00Z", user: { id: 5, name: "Ann Lee" }, created_by });

describe("self booking", () => {
  it("a booking made with the customer's own login is a self booking", () => {
    expect(apiBookingToRaw(booking({ id: 5, name: "Ann Lee", role: "Customer" })).created_by).toBe("Self booking");
    expect(apiBookingToRaw(booking({ id: 9, name: "Gem Cem", role: "Admin" })).created_by).toBe("Gem Cem");
  });
  it("a visit made by nobody is automatic", () => {
    const raw = apiBookingToRaw(booking(undefined));
    expect(raw.created_by).toBeUndefined();
    expect(raw.auto_visit).toBe("true");
    expect(apiBookingToRaw(booking({ name: "Gem Cem", role: "Admin" })).auto_visit).toBeUndefined();
  });
  it("finds old self bookings by name, not staff who booked for themselves", () => {
    const e = (id: string, by: string | null, name: string) => ({ id, body: { created_by: by, first_name: name.split(" ")[0], last_name: name.split(" ")[1] } });
    expect(
      selfBooked([e("1", "Ann Lee", "Ann Lee"), e("2", "ann lee", "Ann Lee"), e("3", "Gem Cem", "Bob Ray"), e("4", "Omer C", "Omer C"), e("5", "Omer C", "Bob Ray"), e("6", null, "Tony M")]),
    ).toEqual(["1", "2"]);
  });
});
