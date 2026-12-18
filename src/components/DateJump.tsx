"use client";

/** Date box that jumps to the picked day right away (no Go button). */
export function DateJump({ date, view, layout }: { date: string; view: string; layout?: string }) {
  return (
    <input
      type="date"
      defaultValue={date}
      onChange={(e) => {
        const d = e.target.value;
        if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(d)) window.location.href = `/scheduler?view=${view}&date=${d}${layout ? `&layout=${layout}` : ""}`;
      }}
    />
  );
}
