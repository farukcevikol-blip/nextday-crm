"use client";
import type { LeadStatus } from "@prisma/client";
import { setLeadStatus } from "@/lib/leadActions";
import { LEAD_STATUSES } from "@/lib/leadStatus";

/** Status dropdown that saves as soon as a new value is picked. */
export function StatusSelect({ id, status }: { id: string; status: LeadStatus }) {
  const value = status === "FOLLOW_UP" || status === "NURTURE" ? "FOLLOW_UP_1" : status;
  return (
    <form action={setLeadStatus}>
      <input type="hidden" name="id" value={id} />
      <select
        name="status"
        defaultValue={value}
        className={`status-select ${value}`}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Lead status"
      >
        {LEAD_STATUSES.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
    </form>
  );
}
