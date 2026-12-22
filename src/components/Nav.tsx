"use client";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);

const LINKS: { href: string; label: string; icon: ReactNode }[] = [
  { href: "/", label: "Dashboard", icon: icon(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>) },
  { href: "/leads", label: "Leads", icon: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.7.8 2.8 2.6 3 5.2" /></>) },
  { href: "/customers", label: "Customers", icon: icon(<><circle cx="12" cy="7.5" r="3.5" /><path d="M5 20.5c.9-3.8 3.6-6 7-6s6.1 2.2 7 6" /><path d="M3 4h3M3 8h2M18 4h3M19 8h2" /></>) },
  { href: "/bookings", label: "Bookings", icon: icon(<><path d="M4 6h16M4 12h16M4 18h16" /></>) },
  { href: "/quotes", label: "Quotes", icon: icon(<><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" /></>) },
  { href: "/scheduler", label: "Scheduler", icon: icon(<><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M7.5 13.5h3M13.5 13.5h3M7.5 17h3" /></>) },
  { href: "/teams/performance", label: "Teams", icon: icon(<><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2.5 19c.6-3 2.8-4.8 5.5-4.8s4.9 1.8 5.5 4.8M13.5 15c.8-.5 1.6-.8 2.5-.8 2.7 0 4.9 1.8 5.5 4.8" /></>) },
  { href: "/promotions", label: "Promotions", icon: icon(<><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15 8.5a4 4 0 0 1 0 7M18 6a7.5 7.5 0 0 1 0 12" /></>) },
  { href: "/recordings", label: "Recordings", icon: icon(<><path d="M3 14v-2a9 9 0 0 1 18 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>) },
  { href: "/reports", label: "Reports", icon: icon(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>) },
  { href: "/agents", label: "Agents", icon: icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6" /></>) },
];

const BOOKING_SUB = [
  { href: "/bookings", label: "Active Bookings" },
  { href: "/bookings?view=cancelled", label: "Cancelled Bookings" },
  { href: "/bookings/export", label: "Download CSV" },
];

export function Nav({ isAdmin = false }: { isAdmin?: boolean }) {
  const path = usePathname();
  const params = useSearchParams();
  const onBookings = path === "/bookings";
  const active = (href: string) => (href === "/" ? path === "/" : href === "/teams/performance" ? path.startsWith("/teams") : path === href || (path.startsWith(href + "/") && !path.startsWith("/quotes/new")));
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <a key={l.href} href={l.href} className={active(l.href) ? "active" : ""}>
          {l.icon}
          {l.label}
        </a>
      )).flatMap((el, i) =>
        LINKS[i].href === "/bookings" && path.startsWith("/bookings")
          ? [el, ...BOOKING_SUB.map((s) => {
              const on = onBookings && (s.href.includes("cancelled") ? params.get("view") === "cancelled" : s.href === "/bookings" && params.get("view") !== "cancelled");
              return <a key={s.href} href={s.href} className={`sub${on ? " active" : ""}`}>{s.label}</a>;
            })]
          : [el],
      )}
      <hr />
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
      <a href="/settings/quickbooks" className={path.startsWith("/settings/quickbooks") ? "active" : ""}>
        {icon(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>)}
        QuickBooks
      </a>
    </nav>
  );
}
