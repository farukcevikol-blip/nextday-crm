/** Custom date range (From / To) next to the quick range pills. Plain GET form. */
export function RangeForm({ action, from, to }: { action: string; from: string | null; to: string | null }) {
  return (
    <form action={action} method="get" className="range-form">
      <label>From <input type="date" name="from" defaultValue={from ?? ""} required /></label>
      <label>To <input type="date" name="to" defaultValue={to ?? ""} required /></label>
      <button type="submit" className="primary">Show</button>
    </form>
  );
}
