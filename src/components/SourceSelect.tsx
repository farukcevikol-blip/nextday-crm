"use client";
import type { LeadSource } from "@prisma/client";
import { setLeadSource } from "@/lib/leadActions";
import { LEAD_SOURCES } from "@/lib/leadStatus";

/** Lead source dropdown that saves as soon as a new value is picked. */
export function SourceSelect({ id, source }: { id: string; source: LeadSource }) {
  return (
    <form action={setLeadSource}>
      <input type="hidden" name="id" value={id} />
      <select
        name="source"
        defaultValue={source}
        className="status-select source"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Lead source"
      >
        {source === "ANGI" && <option value="ANGI">Angi</option>}
        {LEAD_SOURCES.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
    </form>
  );
}
