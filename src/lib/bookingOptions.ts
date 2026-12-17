/** Booking form choices, copied from Launch27's New Booking page (Dec 2026). */

export const FREQUENCIES = [
  "One Time",
  "Weekly",
  "Biweekly",
  "Every 3 Weeks",
  "Monthly",
  "Every 5 Weeks",
  "Every 6 Weeks",
  "Every 8 Weeks",
  "Every 12 Weeks",
];

const HOURS = [4, 5, 6, 7, 8, 9, 10];
const SQFT_2_CLEANERS: [number, number][] = [
  [600, 2], [1000, 2.5], [1500, 3], [2000, 3.5], [2500, 4], [3000, 4.5], [3500, 5], [4000, 5.5], [4500, 6], [5000, 6.5], [6000, 7], [7000, 8], [8000, 9],
];

const housePackages = [
  ...HOURS.map((h) => `Deep House Cleaning ${h} Labor Hours`),
  ...[1500, 2000, 2500, 3000, 3500].map((s) => `Thorough House Cleaning up to ${s} sq ft`),
  ...SQFT_2_CLEANERS.map(([s, h]) => `Up to ${s} sqft (up to ${h} hours with 2 cleaners)`),
];

export const SERVICE_TYPES: Record<string, string[]> = {
  "Move in/Move out": [
    ...HOURS.map((h) => `Move in/out Cleaning ${h} Labor Hours`),
    ...SQFT_2_CLEANERS.filter(([s]) => s !== 5000).map(([s, h]) => `Move In/Out up to ${s} sqft (up to ${h} hours with 2 cleaners)`),
  ],
  "Onetime Cleaning": housePackages,
  "Recurring Services": housePackages,
};

/** Launch27's late-cancel fee ("Cancel Booking with $100.00 Fee"). */
export const CANCEL_FEE = 100;

export const PAYMENT_METHODS = ["Credit card", "Cash", "Check", "Paypal"];

export const STATES = ["VA", "DC", "MD", "DE", "NC", "NJ", "NY", "PA", "WV"];

/** Hours a package takes on the schedule: "… 5 Labor Hours" -> 5, "(up to 3.5 hours …)" -> 3.5. */
export function packageHours(pkg: string | null | undefined): number | null {
  if (!pkg) return null;
  const m = pkg.match(/(\d+(?:\.\d+)?)\s*Labor Hours/i) ?? pkg.match(/up to (\d+(?:\.\d+)?) hours/i);
  return m ? Number(m[1]) : null;
}

/** Quote service names -> Launch27 service type. */
export function typeForService(service: string | null | undefined): string {
  if (service && /move/i.test(service)) return "Move in/Move out";
  return "Onetime Cleaning";
}

/** CRM quote frequency -> Launch27 frequency. */
export function frequencyFor(f: string | null | undefined): string {
  switch ((f ?? "").toLowerCase()) {
    case "weekly": return "Weekly";
    case "every 2 weeks": return "Biweekly";
    case "every 4 weeks": return "Monthly";
    default: return "One Time";
  }
}

export type Totals = { service: number; extras: number; discount: number; adjustment: number; tip: number; total: number };

/** Same math as Launch27's summary box. finalPrice (if set) overrides the adjustment. */
export function bookingTotals(v: { service: number; extras: number; discount: number; adjustment: number; finalPrice?: number | null; tip: number }): Totals {
  const n = (x: number) => (Number.isFinite(x) ? x : 0);
  const service = n(v.service), extras = n(v.extras), discount = n(v.discount), tip = n(v.tip);
  const before = service + extras - discount;
  const adjustment = v.finalPrice != null && Number.isFinite(v.finalPrice) ? v.finalPrice - before : n(v.adjustment);
  const total = Math.round((before + adjustment + tip) * 100) / 100;
  return { service, extras, discount, adjustment: Math.round(adjustment * 100) / 100, tip, total };
}
