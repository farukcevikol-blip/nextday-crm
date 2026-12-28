import { describe, expect, it } from "vitest";
import { agentMayOpen } from "@/lib/access";

const may = (url: string) => {
  const u = new URL(url, "https://crm.test");
  return agentMayOpen(u.pathname, u.searchParams);
};

describe("agent logins", () => {
  it.each([
    "/", "/today", "/leads", "/leads/x/texts", "/customers", "/customers/new", "/customers/x/emails", "/bookings", "/bookings/new", "/bookings/existing",
    "/bookings/x", "/quotes", "/quotes/x/book", "/scheduler", "/search?q=a", "/calls?dir=in", "/calls/missed", "/texts", "/agents/all/bookings",
    "/recordings?lead=x", "/api/recordings/x", "/api/addresses?q=a", "/api/logout",
  ])("open %s", (u) => expect(may(u)).toBe(true));

  it.each([
    "/promotions", "/promotions/x", "/reports", "/reports/export", "/reports/detail", "/recordings", "/recordings?lead=", "/recordings?agent=x", "/agents",
    "/teams", "/teams/performance", "/settings/quickbooks", "/settings/users", "/settings/email-leads", "/debug", "/customers/export", "/customers/export/",
    "/bookings/export", "/bookings/%65xport", "/bookings/import", "/api/quickbooks/connect", "/api/reports/sync", "/api/reports/verify", "/leadsx", "/anything-new", "/%",
  ])("don't open %s", (u) => expect(may(u)).toBe(false));
});
