import type { ReactNode } from "react";

export const metadata = { title: "Next Day Cleaning CRM" };

const nav = { display: "flex", gap: 16, padding: "12px 24px", borderBottom: "1px solid #ddd" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
        <nav style={nav}>
          <strong>Next Day Cleaning CRM</strong>
          <a href="/">Agent KPIs</a>
          <a href="/leads">Leads</a>
          <a href="/quotes">Quotes</a>
          <a href="/quotes/new">+ New quote</a>
          <a href="/recordings">Recordings</a>
          <a href="/agents">Agents</a>
        </nav>
        <main style={{ padding: 24 }}>{children}</main>
      </body>
    </html>
  );
}
