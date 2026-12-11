import { Suspense, type ReactNode } from "react";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata = { title: "Next Day Cleaning CRM" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <a href="/" className="logo">
              <img src="/logo.webp" alt="Nextday Cleaning" />
              <small>CRM</small>
            </a>
            <a href="/quotes/new" className="new-btn">＋ New Quote</a>
            <a href="/bookings/new" className="new-btn">＋ New Booking</a>
            <Suspense><Nav /></Suspense>
            <form method="post" action="/api/logout" className="logout"><button type="submit" className="link-btn">Sign out</button></form>
          </aside>
          <main className="content">{children}</main>
        </div>
      </body>
    </html>
  );
}
