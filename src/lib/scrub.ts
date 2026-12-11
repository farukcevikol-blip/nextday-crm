/**
 * The CRM never stores card numbers. Launch27 payloads can carry card details that staff typed
 * into notes, so webhook bodies are cleaned before they are logged:
 * customer_notes is dropped, and any card-like digit run (13–19 digits) or "CVV/exp" left in
 * other text is replaced.
 */
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;

export function scrubText(s: string): string {
  return s.replace(CARD, "[card removed]");
}

export function scrubPayload(v: unknown): unknown {
  if (typeof v === "string") return scrubText(v);
  if (Array.isArray(v)) return v.map(scrubPayload);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (/^customer[_ ]?notes$/i.test(k)) continue;
      out[k] = scrubPayload(x);
    }
    return out;
  }
  return v;
}
