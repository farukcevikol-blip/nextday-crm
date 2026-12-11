"use client";
import type { Frequency } from "@prisma/client";
import { setLeadFrequency } from "@/lib/leadActions";
import { FREQUENCIES } from "@/lib/leadStatus";

/** Recurring (cleaning frequency) dropdown that saves as soon as a value is picked. */
export function FrequencySelect({ id, frequency }: { id: string; frequency: Frequency | null }) {
  return (
    <form action={setLeadFrequency}>
      <input type="hidden" name="id" value={id} />
      <select
        name="frequency"
        defaultValue={frequency ?? ""}
        className={`status-select source${frequency && frequency !== "ONE_TIME" ? " recurring" : ""}`}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Recurring"
      >
        <option value="">–</option>
        {FREQUENCIES.map((f) => (
          <option key={f.value} value={f.value}>{f.label}</option>
        ))}
      </select>
    </form>
  );
}
