import { Suspense, type ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { CreateMenu } from "@/components/CreateMenu";
import { BackButton } from "@/components/BackButton";
import { currentUser } from "@/lib/currentUser";
import "./globals.css";

export const metadata = { title: "Next Day Cleaning CRM" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const me = await currentUser();
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <a href="/" className="logo">
              <img src="/logo.webp" alt="Nextday Cleaning" />
              <small>CRM</small>
            </a>
            <CreateMenu />
            <Suspense><Nav isAdmin={me?.role === "ADMIN"} /></Suspense>
            <form method="post" action="/api/logout" className="logout"><button type="submit" className="link-btn">Sign out</button></form>
          </aside>
          <div className="main">
            {me && <header className="topbar">
              <BackButton />
              <form action="/search" className="search-box" role="search">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <input type="search" name="q" placeholder="Search name, phone, email or booking #" aria-label="Search" />
              </form>
              {me && <span className="topbar-user">{me.name}</span>}
            </header>}
            <main className="content">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
