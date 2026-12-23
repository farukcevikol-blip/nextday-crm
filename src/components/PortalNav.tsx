"use client";
import { usePathname } from "next/navigation";

const ICON: Record<string, React.ReactNode> = {
  requests: <path d="M4 14v5h16v-5M12 4v10m-4-4 4 4 4-4" />,
  quotes: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h5M9 8h3" /></>,
  appointments: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  invoices: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M12 7v8m2-6.5c-.5-.6-1.2-1-2-1-1.1 0-2 .7-2 1.6 0 2 4 1.2 4 3.3 0 .9-.9 1.6-2 1.6-.8 0-1.6-.4-2-1" /></>,
  contact: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  refer: <path d="M7 10v11H4V10zm0 0 4-7c1.5 0 2.5 1 2.2 2.6L12.5 9H19a2 2 0 0 1 2 2.3l-1.2 7.5A2.5 2.5 0 0 1 17.3 21H7" />,
};
const Icon = ({ k }: { k: string }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[k]}</svg>
);

/** Left menu of the customer portal (like Jobber's client hub). */
export function PortalNav({ base, counts }: { base: string; counts: Partial<Record<string, number>> }) {
  const path = usePathname();
  const item = (k: string, label: string) => {
    const href = k === "quotes" ? base : `${base}/${k}`;
    const active = k === "quotes" ? path === base || path.startsWith(`${base}/quotes`) : path.startsWith(href);
    return (
      <a key={k} href={href} className={active ? "pn-item active" : "pn-item"}>
        <Icon k={k} /> <span>{label}</span>
        {counts[k] ? <span className="pn-count">{counts[k]}</span> : null}
      </a>
    );
  };
  return (
    <nav className="pn">
      <a href={`${base}/requests?new=1`} className="pn-new">＋ New Request</a>
      {item("requests", "Requests")}
      {item("quotes", "Quotes")}
      {item("appointments", "Appointments")}
      {item("invoices", "Invoices")}
      <hr />
      {item("contact", "Contact Us")}
      <hr />
      <a href={`${base}/refer`} className={path.startsWith(`${base}/refer`) ? "pn-item pn-refer active" : "pn-item pn-refer"}><Icon k="refer" /> <span>Refer a Friend</span></a>
    </nav>
  );
}
