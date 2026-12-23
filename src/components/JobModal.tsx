"use client";
import { useEffect, useState } from "react";

export type JobDetail = {
  heading: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  tags: string[];
  services: string | null;
  staffNotes: string | null;
  customerNotes: string | null;
  frequency: string | null;
  date: string;
  time: string;
  team: string;
  total: string | null;
  href: string;
  repeat: boolean;
};

/** Clicking a job on the scheduler opens its summary (like Launch27) instead of leaving the page. */
export function JobModal({ details }: { details: Record<string, JobDetail> }) {
  const [open, setOpen] = useState<JobDetail | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // new tab still works
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-job]");
      const d = a && details[a.dataset.job ?? ""];
      if (!d) return;
      e.preventDefault();
      setOpen(d);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [details]);
  if (!open) return null;
  const d = open;
  return (
    <div className="modal-back" onClick={() => setOpen(null)}>
      <div className="modal job-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{d.heading}</h2>
          <button type="button" className="modal-x" aria-label="Close" onClick={() => setOpen(null)}>×</button>
        </div>
        <div className="modal-actions">
          <a className="btn-primary" href={d.href}>Edit · Assign team · Cancel</a>
        </div>
        <div className="job-cols">
          <div>
            <h3>Description</h3>
            <p className="job-name">{d.name}</p>
            {d.address && <div>{d.address}</div>}
            {d.phone && <div><a href={`tel:${d.phone}`}>{d.phone}</a></div>}
            {d.email && <div><a href={`mailto:${d.email}`}>{d.email}</a></div>}
            {d.tags.length > 0 && <div className="job-tags">{d.tags.map((t) => <span key={t} className="job-tag">{t}</span>)}</div>}
            {d.services && <><h3>Services</h3><div>{d.services}</div></>}
            {d.staffNotes && <><h3>Staff notes</h3><div className="pre">{d.staffNotes}</div></>}
            {d.customerNotes && <><h3>Customer notes</h3><div className="pre">{d.customerNotes}</div></>}
          </div>
          <div>
            <h3>Summary</h3>
            <dl className="job-sum">
              {d.frequency && <><dt>Frequency</dt><dd>{d.frequency}</dd></>}
              <dt>Date</dt><dd>{d.date}</dd>
              <dt>Starts</dt><dd>{d.time}</dd>
              <dt>Team</dt><dd>{d.team}</dd>
              {d.total && <><dt>Total</dt><dd className="job-total">{d.total}</dd></>}
            </dl>
            {d.repeat && <p className="muted-s">Upcoming visit of a recurring booking. Changes are made on the booking.</p>}
          </div>
        </div>
        <div className="modal-foot"><button type="button" onClick={() => setOpen(null)}>Close</button></div>
      </div>
    </div>
  );
}
