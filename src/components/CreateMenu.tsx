"use client";
import { useEffect, useRef } from "react";

const ITEMS = [
  {
    href: "/leads/new",
    label: "Lead",
    icon: <path d="M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20c0-3.6 3-5.5 7-5.5s7 1.9 7 5.5M19 8v6M16 11h6" />,
  },
  {
    href: "/quotes/new",
    label: "Quote",
    icon: <path d="M8 3h8l1 2h2v16H5V5h2l1-2zM8 3v3h8V3M8 11h8M8 15h5" />,
  },
  {
    href: "/bookings/new",
    label: "Booking",
    icon: <path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M12 13v5M9.5 15.5h5" />,
  },
  {
    href: "/customers/new",
    label: "Customer",
    icon: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6z" />,
  },
];

/** "+ Create" button that opens a menu: Lead, Quote, Booking, Customer. */
export function CreateMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Close when clicking anywhere else.
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  return (
    <details className="create-menu" ref={ref}>
      <summary className="create-btn">＋ Create</summary>
      <div className="create-list">
        {ITEMS.map((i) => (
          <a key={i.href} href={i.href} onClick={() => ref.current && (ref.current.open = false)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{i.icon}</svg>
            {i.label}
          </a>
        ))}
      </div>
    </details>
  );
}
