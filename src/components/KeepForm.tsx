"use client";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import type { FormProblem } from "@/lib/formProblem";
import { clearDraft, fillDraft, readDraft, saveDraft } from "@/lib/formDraft";

/**
 * A form that keeps everything the user typed (picked files too) when the server says something is missing.
 * It also keeps them in this browser tab until the form is saved, so a refresh brings them back.
 * The action returns { error, field } for a problem, or redirects when it saved.
 * Submit buttons with their own formAction need data-own-action.
 */
export function KeepForm({
  action,
  draftVersion = "",
  children,
  ...rest
}: Omit<React.ComponentProps<"form">, "action" | "onSubmit" | "onInput" | "ref"> & {
  action: (form: FormData) => Promise<FormProblem | void>;
  /** When editing a record: its last change, so an old draft never lands on newer data. */
  draftVersion?: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const marked = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [pending, startTransition] = useTransition();
  const [restored, setRestored] = useState<{ files: boolean } | null>(null);
  const draftKey = useRef("");
  const filling = useRef(false);

  useEffect(() => {
    const key = `draft:${location.pathname}${location.search}:${draftVersion}`;
    draftKey.current = key;
    const draft = readDraft(key);
    if (!draft || !ref.current || filling.current) return;
    filling.current = true;
    fillDraft(ref.current, draft).finally(() => {
      filling.current = false;
      setRestored({ files: draft.files });
    });
  }, [draftVersion]);

  function startOver() {
    clearDraft(draftKey.current);
    window.location.reload();
  }

  // Point at the field to fix, like the browser does for required fields. Layout effect: marked before the user can type.
  useLayoutEffect(() => {
    if (!problem) return;
    const el = problem.field ? ref.current?.elements.namedItem(problem.field) : null;
    if (el instanceof HTMLElement && "setCustomValidity" in el) {
      const input = el as HTMLInputElement;
      input.setCustomValidity(problem.error);
      marked.current = input;
      input.scrollIntoView({ block: "center" }); // clear of the sticky top bar
      input.reportValidity();
    } else {
      message.current?.scrollIntoView({ block: "center" });
    }
  }, [problem]);

  function onEdit() {
    // After React has updated the fields that follow this one (a package fills in the price).
    setTimeout(() => {
      if (ref.current && !filling.current) saveDraft(draftKey.current, ref.current);
    });
    marked.current?.setCustomValidity("");
    marked.current = null;
  }

  async function run(form: FormData) {
    try {
      const p = (await action(form)) ?? null;
      if (!p) clearDraft(draftKey.current);
      setProblem(p);
    } catch (e) {
      try {
        unstable_rethrow(e);
      } catch (redirect) {
        clearDraft(draftKey.current); // a redirect means it was saved
        throw redirect;
      }
      if (unstable_isUnrecognizedActionError(e)) {
        // The page is from before the last CRM update; only a refresh gets the new one.
        setProblem({ error: "Not saved yet: the CRM was updated while this page was open. Refresh the page and submit again, your entries will still be here." });
        return;
      }
      setProblem({ error: "Something went wrong. Your entries are still here. Check if it was saved before you try again." });
    }
  }

  return (
    <form
      {...rest}
      ref={ref}
      action={run}
      onInput={onEdit}
      onSubmit={(e) => {
        const button = (e.nativeEvent as SubmitEvent).submitter;
        if (button?.hasAttribute("data-own-action")) return;
        // React empties a form after its action runs, so run the action ourselves.
        e.preventDefault();
        if (pending) return;
        const form = new FormData(e.currentTarget);
        startTransition(() => run(form));
      }}
    >
      {restored && (
        <p role="status" style={{ background: "#fffaeb", border: "1px solid #fedf89", borderRadius: 8, padding: "8px 12px", margin: "0 0 12px" }}>
          Your unsaved entries are back.{restored.files && " Please pick the files again."}{" "}
          <button type="button" onClick={startOver} style={{ background: "none", border: 0, padding: 0, color: "inherit", textDecoration: "underline" }}>Start over</button>
        </p>
      )}
      {children}
      {problem && <p ref={message} role="alert" style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ {problem.error}</p>}
    </form>
  );
}
