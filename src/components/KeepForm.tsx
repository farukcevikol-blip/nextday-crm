"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import type { FormProblem } from "@/lib/formProblem";

/**
 * A form that keeps everything the user typed (picked files too) when the server says something is missing.
 * The action returns { error, field } for a problem, or redirects when it saved.
 * Submit buttons with their own formAction need data-own-action.
 */
export function KeepForm({
  action,
  children,
  ...rest
}: Omit<React.ComponentProps<"form">, "action" | "onSubmit" | "onInput" | "ref"> & {
  action: (form: FormData) => Promise<FormProblem | void>;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLParagraphElement>(null);
  const marked = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [pending, startTransition] = useTransition();

  // Point at the field to fix, like the browser does for required fields.
  useEffect(() => {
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

  function clearMark() {
    marked.current?.setCustomValidity("");
    marked.current = null;
  }

  async function run(form: FormData) {
    try {
      setProblem((await action(form)) ?? null);
    } catch (e) {
      unstable_rethrow(e); // a redirect means it was saved
      setProblem({ error: "Something went wrong. Your entries are still here. Check if it was saved before you try again." });
    }
  }

  return (
    <form
      {...rest}
      ref={ref}
      action={run}
      onInput={clearMark}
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
      {children}
      {problem && <p ref={message} role="alert" style={{ color: "var(--danger)", fontWeight: 600 }}>⚠️ {problem.error}</p>}
    </form>
  );
}
