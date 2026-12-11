/** CSV helpers for the Customers import/export. Pure functions (unit-tested). */
import { normalizeEmail, normalizePhone } from "@/lib/phone";

/** RFC 4180 CSV parser (quotes, doubled quotes, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

export type CustomerRow = {
  name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  notes: string | null;
  launch27Id: string | null;
};

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const COLS: Record<keyof CustomerRow | "first" | "last", string[]> = {
  launch27Id: ["id", "customerid", "userid"],
  name: ["name", "fullname", "customername", "customer"],
  first: ["firstname", "first", "fname"],
  last: ["lastname", "last", "lname"],
  email: ["email", "emailaddress", "customeremail"],
  phone: ["phone", "phonenumber", "mobile", "cellphone", "customerphone", "telephone"],
  address: ["address", "streetaddress", "address1", "street"],
  city: ["city"],
  state: ["state", "province"],
  zip: ["zip", "zipcode", "postalcode", "postcode"],
  notes: ["notes", "note", "comments", "staffnotes"],
};

/** Map a CSV (with a header row) to customer rows. Unknown columns are ignored. */
export function rowsToCustomers(rows: string[][]): CustomerRow[] {
  if (rows.length < 2) return [];
  const head = rows[0].map(key);
  const idx = (k: keyof typeof COLS) => head.findIndex((h) => COLS[k].includes(h));
  const at = Object.fromEntries((Object.keys(COLS) as (keyof typeof COLS)[]).map((k) => [k, idx(k)])) as Record<keyof typeof COLS, number>;
  const get = (r: string[], k: keyof typeof COLS) => (at[k] >= 0 ? r[at[k]]?.trim() || null : null);
  return rows.slice(1).map((r) => {
    const name = get(r, "name") ?? ([get(r, "first"), get(r, "last")].filter(Boolean).join(" ") || null);
    const rawPhone = get(r, "phone");
    return {
      name,
      email: normalizeEmail(get(r, "email")),
      phone: normalizePhone(rawPhone) ?? rawPhone,
      address: get(r, "address"),
      city: get(r, "city"),
      state: get(r, "state"),
      zip: get(r, "zip"),
      notes: get(r, "notes"),
      launch27Id: get(r, "launch27Id"),
    };
  }).filter((c) => c.name || c.email || c.phone);
}

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
}
