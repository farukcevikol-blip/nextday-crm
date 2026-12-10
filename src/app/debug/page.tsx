import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Last raw webhook payloads, for troubleshooting integrations. */
export default async function DebugPage() {
  const events = await prisma.webhookEvent.findMany({ orderBy: { createdAt: "desc" }, take: 10 });
  return (
    <>
      <h1>Last webhook events</h1>
      {events.map((e) => (
        <details key={e.id} open={false} style={{ marginBottom: 12 }}>
          <summary>
            {e.createdAt.toLocaleString("en-US", { timeZone: "America/New_York" })} · {e.source} · {e.event}
          </summary>
          <pre style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>{JSON.stringify(e.body, null, 2)}</pre>
        </details>
      ))}
    </>
  );
}
