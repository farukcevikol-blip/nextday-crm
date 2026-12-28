import { describe, expect, it } from "vitest";
import { parseGoogle, parseGooglePlace, parsePhoton } from "./addressSuggest";

const photon = (...props: object[]) => ({ features: props.map((properties) => ({ properties })) });

describe("address suggestions", () => {
  it("reads houses and skips doubles", () => {
    const h = { type: "house", housenumber: "4100", street: "Monument Drive", city: "Fairfax", state: "Virginia", postcode: "22030-1234" };
    expect(parsePhoton(photon(h, h), "4100 monu")).toEqual([
      { main: "4100 Monument Drive", sub: "Fairfax, VA 22030", value: { address: "4100 Monument Drive", city: "Fairfax", state: "VA", zip: "22030" } },
    ]);
  });
  it("keeps the typed house number when only the street is known", () => {
    const s = { type: "street", name: "Oak Street", city: "Vienna", state: "Virginia", postcode: "22180" };
    expect(parsePhoton(photon(s), "123 oak st")[0].main).toBe("123 Oak Street");
    expect(parsePhoton(photon(s), "oak st")[0].main).toBe("Oak Street");
  });
  it("skips states we don't work in and broken answers", () => {
    expect(parsePhoton(photon({ type: "street", name: "Oak Street", city: "Columbus", state: "Ohio" }), "oak")).toEqual([]);
    expect(parsePhoton({}, "oak")).toEqual([]);
    expect(parsePhoton(null, "oak")).toEqual([]);
  });
  it("names the city in DC", () => {
    expect(parsePhoton(photon({ type: "street", name: "K Street Northwest", state: "District of Columbia" }), "k st")[0].value).toMatchObject({ city: "Washington", state: "DC" });
  });
  it("reads Google lines and the picked place", () => {
    expect(parseGoogle({ suggestions: [{ placePrediction: { placeId: "p1", structuredFormat: { mainText: { text: "4100 Monument Dr" }, secondaryText: { text: "Fairfax, VA, USA" } } } }, { queryPrediction: {} }] }))
      .toEqual([{ main: "4100 Monument Dr", sub: "Fairfax, VA", placeId: "p1" }]);
    const c = (types: string[], longText: string, shortText = longText) => ({ types, longText, shortText });
    expect(parseGooglePlace({ addressComponents: [c(["subpremise"], "5"), c(["street_number"], "4100"), c(["route"], "Monument Drive", "Monument Dr"), c(["locality", "political"], "Fairfax"), c(["administrative_area_level_1"], "Virginia", "VA"), c(["postal_code"], "22030")] }))
      .toEqual({ address: "4100 Monument Dr #5", city: "Fairfax", state: "VA", zip: "22030" });
    expect(parseGooglePlace({})).toBeNull();
  });
});
