import { prisma } from "@/lib/db";

// QuickBooks Online (Intuit) — OAuth 2.0 + Accounting API.
// Env: QB_CLIENT_ID, QB_CLIENT_SECRET, optional QB_ENV=sandbox (default production), APP_URL.

const MINOR = "75";

// OAuth endpoints come from Intuit's discovery document (fallbacks are the documented values).
const DISCOVERY = () =>
  process.env.QB_ENV === "sandbox"
    ? "https://developer.api.intuit.com/.well-known/openid_sandbox_configuration"
    : "https://developer.api.intuit.com/.well-known/openid_configuration";
type Endpoints = { authorization_endpoint: string; token_endpoint: string; revocation_endpoint: string };
const FALLBACK: Endpoints = {
  authorization_endpoint: "https://appcenter.intuit.com/connect/oauth2",
  token_endpoint: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
  revocation_endpoint: "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
};
let cached: { at: number; e: Endpoints } | null = null;
async function endpoints(): Promise<Endpoints> {
  if (cached && Date.now() - cached.at < 864e5) return cached.e;
  try {
    const r = await fetch(DISCOVERY(), { headers: { Accept: "application/json" } });
    if (r.ok) {
      const j = await r.json();
      if (j.authorization_endpoint && j.token_endpoint) {
        cached = { at: Date.now(), e: { ...FALLBACK, ...j } };
        return cached.e;
      }
    }
  } catch {
    /* use fallback */
  }
  return FALLBACK;
}

export function qbConfigured() {
  return !!(process.env.QB_CLIENT_ID && process.env.QB_CLIENT_SECRET);
}
const apiBase = () =>
  process.env.QB_ENV === "sandbox" ? "https://sandbox-quickbooks.api.intuit.com" : "https://quickbooks.api.intuit.com";
export const qbRedirectUri = () => `${(process.env.APP_URL ?? "https://nextday-crm.vercel.app").replace(/\/$/, "")}/api/quickbooks/callback`;
const basic = () => "Basic " + Buffer.from(`${process.env.QB_CLIENT_ID}:${process.env.QB_CLIENT_SECRET}`).toString("base64");

export async function qbAuthorizeUrl(state: string) {
  const p = new URLSearchParams({
    client_id: process.env.QB_CLIENT_ID ?? "",
    response_type: "code",
    scope: "com.intuit.quickbooks.accounting",
    redirect_uri: qbRedirectUri(),
    state,
  });
  return `${(await endpoints()).authorization_endpoint}?${p}`;
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number; x_refresh_token_expires_in: number };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch((await endpoints()).token_endpoint, {
    method: "POST",
    headers: { Authorization: basic(), Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  if (!res.ok) {
    const tid = res.headers.get("intuit_tid");
    console.error("QuickBooks token error", res.status, "intuit_tid", tid);
    throw new Error(`QuickBooks sign-in failed (${res.status})${tid ? ` [intuit_tid ${tid}]` : ""}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

const expiry = (t: TokenResponse, now = Date.now()) => ({
  accessToken: t.access_token,
  refreshToken: t.refresh_token,
  accessExpiresAt: new Date(now + (t.expires_in - 60) * 1000),
  refreshExpiresAt: new Date(now + t.x_refresh_token_expires_in * 1000),
});

/** OAuth callback: swap the code for tokens and remember the company. */
export async function qbConnect(code: string, realmId: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: qbRedirectUri() });
  const data = { realmId, ...expiry(t), itemId: null };
  await prisma.quickBooksConnection.upsert({ where: { id: "default" }, create: { id: "default", ...data }, update: data });
  try {
    const info = await qbFetch(`/companyinfo/${realmId}`);
    await prisma.quickBooksConnection.update({ where: { id: "default" }, data: { companyName: info?.CompanyInfo?.CompanyName ?? null } });
  } catch {
    /* name is only for display */
  }
}

export async function qbDisconnect() {
  const c = await prisma.quickBooksConnection.findUnique({ where: { id: "default" } });
  if (!c) return;
  await fetch((await endpoints()).revocation_endpoint, {
    method: "POST",
    headers: { Authorization: basic(), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ token: c.refreshToken }),
  }).catch(() => undefined);
  await prisma.quickBooksConnection.delete({ where: { id: "default" } });
}

export async function qbConnection() {
  return prisma.quickBooksConnection.findUnique({ where: { id: "default" } });
}

async function accessToken() {
  const c = await qbConnection();
  if (!c) throw new Error("QuickBooks is not connected");
  if (c.accessExpiresAt.getTime() > Date.now()) return { token: c.accessToken, realmId: c.realmId };
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: c.refreshToken });
  const u = await prisma.quickBooksConnection.update({ where: { id: "default" }, data: expiry(t) });
  return { token: u.accessToken, realmId: u.realmId };
}

/** Calls the Accounting API for the connected company. `path` starts after /v3/company/<realm>. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function qbFetch(path: string, init: { method?: string; body?: unknown; query?: Record<string, string> } = {}): Promise<any> {
  const { token, realmId } = await accessToken();
  const q = new URLSearchParams({ minorversion: MINOR, ...(init.query ?? {}) });
  const res = await fetch(`${apiBase()}/v3/company/${realmId}${path}?${q}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init.body !== undefined ? { "Content-Type": typeof init.body === "string" ? "application/text" : "application/json" } : {}),
    },
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body),
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const err = json?.Fault?.Error?.[0];
    // intuit_tid identifies the request for Intuit support; log it and show it with the error.
    const tid = res.headers.get("intuit_tid") ?? undefined;
    console.error("QuickBooks API error", res.status, path, "intuit_tid", tid, err?.code);
    const msg = err ? `${err.Message}${err.Detail ? `: ${err.Detail}` : ""}` : `QuickBooks error ${res.status}`;
    throw new QbError(tid ? `${msg} [intuit_tid ${tid}]` : msg, err?.code, tid);
  }
  return json;
}

export class QbError extends Error {
  constructor(message: string, public code?: string, public intuitTid?: string) {
    super(message);
  }
}

const quote = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function qbQuery(sql: string): Promise<any> {
  const r = await qbFetch("/query", { query: { query: sql } });
  return r?.QueryResponse ?? {};
}

/** The service item used on invoice lines: "Services" (QuickBooks default) or "Cleaning Service". */
async function serviceItemId(): Promise<string> {
  const c = await qbConnection();
  if (c?.itemId) return c.itemId;
  let item = (await qbQuery("select * from Item where Name = 'Cleaning Service'")).Item?.[0]
    ?? (await qbQuery("select * from Item where Name = 'Services'")).Item?.[0];
  if (!item) {
    const income = (await qbQuery("select * from Account where AccountType = 'Income' maxresults 1")).Account?.[0];
    if (!income) throw new Error("No income account in QuickBooks to create the 'Cleaning Service' item");
    item = (await qbFetch("/item", { method: "POST", body: { Name: "Cleaning Service", Type: "Service", IncomeAccountRef: { value: income.Id } } })).Item;
  }
  await prisma.quickBooksConnection.update({ where: { id: "default" }, data: { itemId: item.Id } });
  return item.Id;
}

type CustomerLike = { id: string; name: string | null; email: string | null; phone: string | null; address: string | null; city: string | null; state: string | null; zip: string | null; qbCustomerId: string | null };

/** Finds or creates the QuickBooks customer for a CRM customer and remembers its id. */
export async function ensureQbCustomer(c: CustomerLike): Promise<string> {
  if (c.qbCustomerId) return c.qbCustomerId;
  const name = (c.name ?? c.email ?? c.phone ?? "Customer").trim().slice(0, 100);
  let found = c.email ? (await qbQuery(`select * from Customer where PrimaryEmailAddr = '${quote(c.email)}'`)).Customer?.[0] : null;
  if (!found) found = (await qbQuery(`select * from Customer where DisplayName = '${quote(name)}'`)).Customer?.[0];
  if (!found) {
    const body = {
      DisplayName: name,
      ...(c.email ? { PrimaryEmailAddr: { Address: c.email } } : {}),
      ...(c.phone ? { PrimaryPhone: { FreeFormNumber: c.phone } } : {}),
      ...(c.address ? { BillAddr: { Line1: c.address, City: c.city ?? undefined, CountrySubDivisionCode: c.state ?? undefined, PostalCode: c.zip ?? undefined } } : {}),
    };
    found = (await qbFetch("/customer", { method: "POST", body })).Customer;
  }
  await prisma.customer.update({ where: { id: c.id }, data: { qbCustomerId: found.Id } });
  return found.Id;
}

export type InvoiceInput = {
  qbCustomerId: string;
  email: string;
  amount: number;
  description: string;
  txnDate?: string; // YYYY-MM-DD
  dueDate?: string;
};

/** Creates an invoice that the customer can pay online and emails it from QuickBooks. */
export async function createAndSendInvoice(inv: InvoiceInput) {
  const itemId = await serviceItemId();
  const created = (await qbFetch("/invoice", {
    method: "POST",
    body: {
      CustomerRef: { value: inv.qbCustomerId },
      BillEmail: { Address: inv.email },
      ...(inv.txnDate ? { TxnDate: inv.txnDate } : {}),
      ...(inv.dueDate ? { DueDate: inv.dueDate } : {}),
      AllowOnlineCreditCardPayment: true,
      AllowOnlineACHPayment: true,
      Line: [{
        Amount: inv.amount,
        DetailType: "SalesItemLineDetail",
        Description: inv.description.slice(0, 4000),
        SalesItemLineDetail: { ItemRef: { value: itemId }, Qty: 1, UnitPrice: inv.amount },
      }],
    },
  })).Invoice;
  await qbFetch(`/invoice/${created.Id}/send`, { method: "POST", query: { sendTo: inv.email } });
  return getInvoice(created.Id);
}

export async function sendInvoiceAgain(id: string, email: string) {
  await qbFetch(`/invoice/${id}/send`, { method: "POST", query: { sendTo: email } });
}

export async function getInvoice(id: string) {
  const r = (await qbFetch(`/invoice/${id}`, { query: { include: "invoiceLink" } })).Invoice;
  return {
    id: String(r.Id),
    number: r.DocNumber ? String(r.DocNumber) : null,
    total: Number(r.TotalAmt ?? 0),
    balance: Number(r.Balance ?? 0),
    link: (r.InvoiceLink as string | undefined) || null,
  };
}
