import { Suspense, type ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { CreateMenu } from "@/components/CreateMenu";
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
            <form method="post" action="/api/logout" className="logout">{me && <span className="muted-s" style={{ marginRight: 8 }}>{me.name}</span>}<button type="submit" className="link-btn">Sign out</button></form>
          </aside>
          <main className="content">{children}</main>
        </div>
      </body>
    </html>
  );
}
