"use client";
import { useState } from "react";

/** Read-only text with a Copy button. */
export function CopyBox({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <button type="button" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2500); }} style={{ marginBottom: 8 }}>
        {done ? "✓ Copied" : label}
      </button>
      <textarea readOnly value={text} rows={10} style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
    </div>
  );
}
