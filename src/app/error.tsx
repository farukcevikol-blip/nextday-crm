"use client";
import { unstable_isUnrecognizedActionError } from "next/navigation";

/** Shown instead of a blank "Application error" page. */
export default function ErrorPage({ error }: { error: Error }) {
  const updated = unstable_isUnrecognizedActionError(error);
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h1>{updated ? "The CRM was updated" : "Something went wrong"}</h1>
      <p>{updated ? "This page was opened before the update, so your last click was not saved. Refresh the page and do it again." : "Refresh the page. Check if your last change was saved before you do it again."}</p>
      <button type="button" onClick={() => window.location.reload()}>Refresh</button>
    </div>
  );
}
