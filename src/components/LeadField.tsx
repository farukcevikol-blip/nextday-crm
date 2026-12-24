"use client";
import { useState, useTransition } from "react";
import { setLeadField } from "@/lib/leadActions";

/** Click-to-edit text on the Leads table. Saves on Enter or when the box loses focus; Esc cancels. */
export function LeadField({ id, field, value, placeholder, bold, draft }: { id: string; field: "name" | "email" | "phone"; value: string | null; placeholder: string; bold?: boolean; /** Unconfirmed value to correct, shown with a warning. */ draft?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (v: string) => {
    setEditing(false);
    if (v.trim() === (shown || draft || "").trim()) return;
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
        defaultValue={shown || draft || ""}
        type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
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
      <button type="button" className={`lead-field${shown ? "" : " empty"}`} onClick={() => setEditing(true)} title={!shown && draft ? "The customer typed this number, but it is not a valid phone number. Click to correct it." : "Click to edit"} disabled={pending}>
        {bold && shown ? <strong>{shown}</strong> : shown || (draft ? <span style={{ color: "var(--danger)" }}>⚠️ {draft}</span> : `+ ${placeholder}`)}
        <span className="pen">✎</span>
      </button>
      {error && <div className="lead-field-error">{error}</div>}
    </span>
  );
}
