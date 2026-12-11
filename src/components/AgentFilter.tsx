"use client";
import { useRouter, useSearchParams } from "next/navigation";

/** "Show leads of: <agent>" dropdown for the Leads page. Keeps the status filter. */
export function AgentFilter({ agents, value }: { agents: { id: string; name: string }[]; value: string }) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14 }}>
      Agent
      <select
        value={value}
        className="agent-filter"
        onChange={(e) => {
          const p = new URLSearchParams(params.toString());
          if (e.target.value) p.set("agent", e.target.value);
          else p.delete("agent");
          router.push(`/leads${p.size ? `?${p}` : ""}`);
        }}
      >
        <option value="">All agents</option>
        {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        <option value="none">No agent</option>
      </select>
    </label>
  );
}
