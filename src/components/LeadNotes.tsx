"use client";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { addLeadNote } from "@/lib/leadActions";

export type LeadNoteView = { id: string; body: string; author: string; at: string };

/** Notes cell on the Leads table: shows the newest note; a click opens all notes and a box to add one. */
export function LeadNotes({ id, title, notes }: { id: string; title: string; notes: LeadNoteView[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const draftKey = `draft:lead-note:${id}`;

  // Unsaved text stays in this browser tab, so closing the window or a refresh does not lose it.
  const edit = (v: string) => {
    setText(v);
    setError(null);
    try {
      if (v) sessionStorage.setItem(draftKey, v);
      else sessionStorage.removeItem(draftKey);
    } catch {} // storage full or blocked: the box still works
  };

  const show = () => {
    try {
      setText(sessionStorage.getItem(draftKey) ?? text);
    } catch {}
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const save = () =>
    start(async () => {
      try {
        const err = await addLeadNote(id, text);
        if (err) setError(err);
        else edit("");
      } catch (e) {
        setError(
          unstable_isUnrecognizedActionError(e)
            ? "Not saved yet: the CRM was updated while this page was open. Refresh the page and save again, your note will still be here."
            : "The note may not be saved. Refresh the page to check; your text will still be here.",
        );
      }
    });

  return (
    <>
      <button type="button" className={`lead-note${notes.length ? "" : " empty"}`} onClick={show} title={notes[0]?.body ?? "Add a note"}>
        {notes.length ? <span className="lead-note-text">{notes[0].body}</span> : "+ Add note"}
        {notes.length > 1 && <span className="lead-note-count">{notes.length}</span>}
      </button>
      {open && createPortal(
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal lead-notes" role="dialog" aria-modal="true" aria-label={`Notes: ${title}`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Notes: {title}</h2>
              <button type="button" className="modal-x" aria-label="Close" onClick={() => setOpen(false)}>×</button>
            </div>
            <div className="lead-notes-body">
              <textarea autoFocus rows={4} maxLength={5000} value={text} disabled={pending} placeholder="Write a note…" aria-label="New note" onChange={(e) => edit(e.currentTarget.value)} />
              <div className="lead-notes-actions">
                {error && <span className="lead-field-error" role="alert">{error}</span>}
                <button type="button" onClick={save} disabled={pending || !text.trim()}>{pending ? "Saving…" : "Save note"}</button>
              </div>
              {notes.length > 0 && (
                <ul className="lead-notes-list">
                  {notes.map((n) => (
                    <li key={n.id}>
                      <div className="muted-s"><strong>{n.author}</strong> · {n.at}</div>
                      <div className="pre">{n.body}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
