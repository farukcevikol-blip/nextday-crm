"use client";
import { usePathname, useRouter } from "next/navigation";

/** "← Back" in the top bar on every page but the Dashboard: goes to the previous page, or the Dashboard if there is none. */
export function BackButton() {
  const path = usePathname();
  const router = useRouter();
  if (path === "/") return null;
  return (
    <button
      type="button"
      className="back-btn"
      onClick={() => (window.history.length > 1 && document.referrer.startsWith(window.location.origin) ? router.back() : router.push("/"))}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
      Back
    </button>
  );
}
