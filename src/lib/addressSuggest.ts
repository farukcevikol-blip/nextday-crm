import { STATES } from "./bookingOptions";

export type Address = { address: string; city: string; state: string; zip: string };
/** One line of the dropdown. Google gives the city and zip only after a line is picked (placeId). */
export type Suggestion = { main: string; sub: string; value?: Address; placeId?: string };

/** Fewer letters than this are not searched. */
export const MIN_ADDRESS_QUERY = 4;

const STATE_CODES: Record<string, string> = {
  virginia: "VA", "district of columbia": "DC", maryland: "MD", delaware: "DE", "north carolina": "NC",
  "new jersey": "NJ", "new york": "NY", pennsylvania: "PA", "west virginia": "WV",
};

function stateCode(s: string | undefined): string | null {
  const code = STATE_CODES[(s ?? "").toLowerCase()] ?? (s ?? "").toUpperCase();
  return STATES.includes(code) ? code : null;
}

const HOUSE_NUMBER = /^\s*(\d+[a-z]?)\s+(?=\S)/i;

/** Reads a Photon (OpenStreetMap) answer. A street without a known house gets the number the user typed. */
export function parsePhoton(json: unknown, query: string): Suggestion[] {
  const features = (json as { features?: { properties?: Record<string, string | undefined> }[] } | null)?.features ?? [];
  const typed = HOUSE_NUMBER.exec(query)?.[1];
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const { properties: p } of features) {
    if (!p) continue;
    const street = p.street ?? (p.type === "street" ? p.name : undefined);
    const state = stateCode(p.state);
    if (!street || !state) continue;
    if (!p.housenumber && p.type !== "street") continue; // a bus stop or a building without a number
    const number = p.housenumber ?? (p.type === "street" ? typed : undefined);
    const value = {
      address: [number, street].filter(Boolean).join(" "),
      city: p.city ?? (state === "DC" ? "Washington" : p.locality ?? p.district ?? ""),
      state,
      zip: p.postcode?.slice(0, 5) ?? "",
    };
    const sub = [value.city, `${value.state} ${value.zip}`.trim()].filter(Boolean).join(", ");
    const key = `${value.address}|${sub}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ main: value.address, sub, value });
  }
  return out.slice(0, 6);
}

type GoogleText = { text?: string };

/** Reads a Google Places Autocomplete (New) answer. */
export function parseGoogle(json: unknown): Suggestion[] {
  const list = (json as { suggestions?: { placePrediction?: { placeId?: string; structuredFormat?: { mainText?: GoogleText; secondaryText?: GoogleText } } }[] } | null)?.suggestions ?? [];
  return list.flatMap(({ placePrediction: p }) =>
    p?.placeId && p.structuredFormat?.mainText?.text
      ? [{ main: p.structuredFormat.mainText.text, sub: p.structuredFormat.secondaryText?.text?.replace(/, USA$/, "") ?? "", placeId: p.placeId }]
      : [],
  );
}

/** Reads the address parts of a Google Place Details (New) answer. */
export function parseGooglePlace(json: unknown): Address | null {
  const parts = (json as { addressComponents?: { longText?: string; shortText?: string; types?: string[] }[] } | null)?.addressComponents ?? [];
  const get = (type: string) => parts.find((c) => c.types?.includes(type));
  const street = get("route")?.shortText;
  if (!street) return null;
  const unit = get("subpremise")?.longText;
  return {
    address: [get("street_number")?.longText, street].filter(Boolean).join(" ") + (unit ? ` #${unit}` : ""),
    city: (get("locality") ?? get("postal_town") ?? get("sublocality") ?? get("administrative_area_level_3"))?.longText ?? "",
    state: stateCode(get("administrative_area_level_1")?.shortText) ?? "",
    zip: get("postal_code")?.longText ?? "",
  };
}

// Around Washington DC: Northern Virginia, DC, Maryland (Richmond to Baltimore).
const CENTER = { lat: 38.9, lon: -77.2 };
const PHOTON_BOX = "-79,37.3,-75.5,39.8"; // minLon,minLat,maxLon,maxLat

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), ...init, cache: "no-store" });
  if (!res.ok) throw new Error(`address search ${res.status}`);
  return res.json();
}

/**
 * Free search without a key (Photon, OpenStreetMap data). Called from the browser:
 * from a cloud server many of the calls were cut off.
 */
export async function searchPhoton(query: string, signal: AbortSignal): Promise<Suggestion[]> {
  const params = new URLSearchParams({ q: query, lat: String(CENTER.lat), lon: String(CENTER.lon), zoom: "9", bbox: PHOTON_BOX, limit: "15", lang: "en" });
  for (const layer of ["house", "street"]) params.append("layer", layer);
  return parsePhoton(await getJson(`https://photon.komoot.io/api/?${params}`, { signal, referrerPolicy: "no-referrer" }), query);
}

/** Server only, needs GOOGLE_PLACES_KEY. `session` groups one search (typing + picking) for Google's billing. */
export async function searchGoogle(query: string, session: string): Promise<Suggestion[]> {
  return parseGoogle(
    await getJson("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_PLACES_KEY ?? "" },
      body: JSON.stringify({
        input: query,
        includedRegionCodes: ["us"],
        sessionToken: session || undefined,
        locationBias: { circle: { center: { latitude: CENTER.lat, longitude: CENTER.lon }, radius: 50000 } },
      }),
    }),
  );
}

/** The full address of a picked Google line. */
export async function googlePlace(placeId: string, session: string): Promise<Address | null> {
  const token = session ? `?sessionToken=${encodeURIComponent(session)}` : "";
  return parseGooglePlace(
    await getJson(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}${token}`, {
      headers: { "X-Goog-Api-Key": process.env.GOOGLE_PLACES_KEY ?? "", "X-Goog-FieldMask": "addressComponents" },
    }),
  );
}
