"use client";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { AGENT_MENU, type Role } from "@/lib/access";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);

const LINKS: { href: string; label: string; icon: ReactNode }[] = [
  { href: "/", label: "Dashboard", icon: icon(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>) },
  { href: "/today", label: "Today", icon: icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>) },
  { href: "/leads", label: "Leads", icon: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.8 2.6 3 5.2" /></>) },
  { href: "/customers", label: "Customers", icon: icon(<><circle cx="12" cy="7.5" r="3.5" /><path d="M5 20.5c.9-3.8 3.6-6 7-6s6.1 2.2 7 6" /><path d="M3 4h3M3 8h2M18 4h3M19 8h2" /></>) },
  { href: "/bookings", label: "Bookings", icon: icon(<><path d="M4 6h16M4 12h16M4 18h16" /></>) },
  { href: "/quotes", label: "Quotes", icon: icon(<><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" /></>) },
  { href: "/scheduler", label: "Scheduler", icon: icon(<><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M7.5 13.5h3M13.5 13.5h3M7.5 17h3" /></>) },
  { href: "/promotions", label: "Promotions", icon: icon(<><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15 8.5a4 4 0 0 1 0 7M18 6a7.5 7.5 0 0 1 0 12" /></>) },
  { href: "/reports", label: "Reports", icon: icon(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>) },
];

const BOOKING_SUB = [
  { href: "/bookings", label: "Active Bookings" },
  { href: "/bookings?view=cancelled", label: "Cancelled Bookings" },
  { href: "/bookings/export", label: "Download CSV" },
];

/** Pages grouped under Reports in the sidebar. */
const REPORT_SUB = [
  { href: "/reports", label: "Calls" },
  { href: "/recordings", label: "Recordings" },
  { href: "/agents", label: "Agents" },
  { href: "/teams/performance", label: "Teams" },
];
const under = (path: string, href: string) => path === href || path.startsWith((href === "/teams/performance" ? "/teams" : href) + "/") || (href === "/teams/performance" && path === "/teams");

export function Nav({ role }: { role?: Role }) {
  const isAdmin = role === "ADMIN";
  const isAgent = role === "AGENT";
  const links = isAgent ? LINKS.filter((l) => AGENT_MENU.includes(l.href)) : LINKS;
  const bookingSub = isAgent ? BOOKING_SUB.filter((s) => s.href !== "/bookings/export") : BOOKING_SUB;
  const path = usePathname();
  const params = useSearchParams();
  const onBookings = path === "/bookings";
  const inReports = REPORT_SUB.some((s) => under(path, s.href));
  const active = (href: string) => (href === "/" ? path === "/" : href === "/reports" ? inReports : path === href || (path.startsWith(href + "/") && !path.startsWith("/quotes/new")));
  return (
    <nav className="nav">
      {links.map((l) => (
        <a key={l.href} href={l.href} className={active(l.href) ? "active" : ""}>
          {l.icon}
          {l.label}
        </a>
      )).flatMap((el, i) =>
        links[i].href === "/bookings" && path.startsWith("/bookings")
          ? [el, ...bookingSub.map((s) => {
              const on = onBookings && (s.href.includes("cancelled") ? params.get("view") === "cancelled" : s.href === "/bookings" && params.get("view") !== "cancelled");
              return <a key={s.href} href={s.href} className={`sub${on ? " active" : ""}`}>{s.label}</a>;
            })]
          : links[i].href === "/reports" && inReports
            ? [el, ...REPORT_SUB.map((s) => <a key={s.href} href={s.href} className={`sub${under(path, s.href) ? " active" : ""}`}>{s.label}</a>)]
            : [el],
      )}
      {!isAgent && <hr />}
      {isAdmin && (
        <a href="/debug" className={path === "/debug" ? "active" : ""}>
          {icon(<><path d="M12 8v4l2.5 2.5" /><circle cx="12" cy="12" r="9" /></>)}
          Event log
        </a>
      )}
      {isAdmin && (
        <a href="/settings/users" className={path.startsWith("/settings/users") ? "active" : ""}>
          {icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M19 8v6M16 11h6" /></>)}
          Users
        </a>
      )}
      {isAdmin && (
        <a href="/settings/email-leads" className={path.startsWith("/settings/email-leads") ? "active" : ""}>
          {icon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>)}
          Email leads
        </a>
      )}
      {!isAgent && <a href="/settings/quickbooks" className={path.startsWith("/settings/quickbooks") ? "active" : ""}>
        {icon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>)}
        QuickBooks
      </a>}
    </nav>
  );
}
