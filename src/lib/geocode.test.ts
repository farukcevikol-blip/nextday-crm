import { describe, expect, it } from "vitest";
import { addressLine, parseCensus } from "./geocode";

describe("geocode", () => {
  it("builds one address line", () => {
    expect(addressLine({ address: " 13117 Rock Ridge Ln ", city: "Woodbridge", state: "VA", zip: "22192" })).toBe("13117 Rock Ridge Ln, Woodbridge, VA 22192");
    expect(addressLine({ address: null, city: "Woodbridge", state: "VA", zip: null })).toBeNull();
  });
  it("reads the Census answer", () => {
    expect(parseCensus({ result: { addressMatches: [{ coordinates: { x: -77.3, y: 38.65 } }] } })).toEqual({ lat: 38.65, lng: -77.3 });
    expect(parseCensus({ result: { addressMatches: [] } })).toBeNull();
  });
});
