"use client";
import { setLeadAgent } from "@/lib/leadActions";

/** The lead's agent; saves as soon as another one is picked. `agents` must include the current one. */
export function AgentSelect({ id, agentId, agents }: { id: string; agentId: string | null; agents: { id: string; name: string }[] }) {
  return (
    <form action={setLeadAgent}>
      <input type="hidden" name="id" value={id} />
      <select
        name="agentId"
        defaultValue={agentId ?? ""}
        className="status-select source"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Agent"
      >
        <option value="">No agent</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
    </form>
  );
}
