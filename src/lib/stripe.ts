/**
 * Stripe (the same account Launch27 saves customers' cards in). Env: STRIPE_SECRET_KEY.
 * Used by the WhatsApp assistant to charge a booking with the card already on file.
 */
const API = "https://api.stripe.com/v1";

export function stripeConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

async function stripe<T>(path: string, init?: { method?: string; form?: Record<string, string>; idempotencyKey?: string }): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  if (init?.form) headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (init?.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const res = await fetch(`${API}${path}`, { method: init?.method ?? "GET", headers, body: init?.form ? new URLSearchParams(init.form) : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: string; decline_code?: string } };
  if (!res.ok) throw new StripeError(data.error?.message ?? `Stripe HTTP ${res.status}`, data.error?.decline_code ?? data.error?.code);
  return data;
}

export class StripeError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

export type Card = { customerId: string; paymentMethodId: string; brand: string; last4: string; email: string | null };

type StripeCustomer = { id: string; email: string | null; created: number; invoice_settings?: { default_payment_method?: string | null }; default_source?: string | null };
type StripePm = { id: string; card?: { brand: string; last4: string } };

/** The saved card for a customer email: the default card of the newest Stripe customer with that email that has one. */
export async function findCard(email: string): Promise<Card | null> {
  const customers = await stripe<{ data: StripeCustomer[] }>(`/customers?limit=10&email=${encodeURIComponent(email.trim().toLowerCase())}`);
  for (const c of customers.data.sort((a, b) => b.created - a.created)) {
    const pms = await stripe<{ data: StripePm[] }>(`/customers/${c.id}/payment_methods?type=card&limit=10`);
    if (!pms.data.length) continue;
    const pick = pickCard(pms.data, c.invoice_settings?.default_payment_method ?? c.default_source ?? null);
    if (pick?.card) return { customerId: c.id, paymentMethodId: pick.id, brand: pick.card.brand, last4: pick.card.last4, email: c.email };
  }
  return null;
}

/** The customer's default card, else the first one. */
export function pickCard(pms: StripePm[], defaultId: string | null): StripePm | null {
  return pms.find((p) => p.id === defaultId) ?? pms[0] ?? null;
}

/** Successful charges on this Stripe customer in the last `hours` (to warn about double charging). */
export async function recentCharges(customerId: string, hours = 36, now = new Date()): Promise<{ amount: number; created: Date }[]> {
  const since = Math.floor(now.getTime() / 1000) - hours * 3600;
  const r = await stripe<{ data: { amount: number; created: number; status: string; refunded: boolean }[] }>(`/charges?limit=20&customer=${customerId}&created[gte]=${since}`);
  return r.data.filter((c) => c.status === "succeeded" && !c.refunded).map((c) => ({ amount: c.amount / 100, created: new Date(c.created * 1000) }));
}

/** Charges the saved card now. The idempotency key makes a repeated "yes" charge only once. */
export async function chargeCard(card: Card, amount: number, opts: { bookingId: string; description: string }) {
  const cents = Math.round(amount * 100);
  return stripe<{ id: string; status: string }>("/payment_intents", {
    method: "POST",
    idempotencyKey: `booking-${opts.bookingId}-${cents}`,
    form: {
      amount: String(cents),
      currency: "usd",
      customer: card.customerId,
      payment_method: card.paymentMethodId,
      off_session: "true",
      confirm: "true",
      description: opts.description,
      "metadata[crm_booking_id]": opts.bookingId,
    },
  });
}
