"use client";
import { useState, useTransition } from "react";
import { setLeadField } from "@/lib/leadActions";

/** Click-to-edit text on the Leads table. Saves on Enter or when the box loses focus; Esc cancels. */
export function LeadField({ id, field, value, placeholder, bold }: { id: string; field: "name" | "email"; value: string | null; placeholder: string; bold?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (v: string) => {
    setEditing(false);
    if (v.trim() === shown.trim()) return;
    const before = shown;
    setShown(v.trim());
    start(async () => {
      const err = await setLeadField(id, field, v);
      setError(err);
      if (err) setShown(before);
    });
  };

  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={shown}
        type={field === "email" ? "email" : "text"}
        placeholder={placeholder}
        className="lead-field-input"
        onBlur={(e) => save(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }
  return (
    <span>
      <button type="button" className={`lead-field${shown ? "" : " empty"}`} onClick={() => setEditing(true)} title="Click to edit" disabled={pending}>
        {bold && shown ? <strong>{shown}</strong> : shown || `+ ${placeholder}`}
        <span className="pen">✎</span>
      </button>
      {error && <div className="lead-field-error">{error}</div>}
    </span>
  );
}
