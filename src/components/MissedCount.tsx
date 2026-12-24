/** "7 missed calls" next to a caller; click to see the time of each call. */
export function MissedCount({ times, format }: { times: Date[]; format: (d: Date) => string }) {
  if (times.length < 2) return null;
  return (
    <details className="missed-count">
      <summary className="badge LOST">{times.length} missed calls</summary>
      <ul>{times.map((t, i) => <li key={i}>{format(t)}</li>)}</ul>
    </details>
  );
}
