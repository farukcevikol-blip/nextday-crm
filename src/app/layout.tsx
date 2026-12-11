import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata = { title: "Next Day Cleaning CRM" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <div className="logo">
              <div className="logo-mark">ND</div>
              <div className="logo-name">
                Next Day Cleaning
                <small>CRM</small>
              </div>
            </div>
            <a href="/quotes/new" className="new-btn">＋ New Quote</a>
            <Nav />
          </aside>
          <main className="content">{children}</main>
        </div>
      </body>
    </html>
  );
}
