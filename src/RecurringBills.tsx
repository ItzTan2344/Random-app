import { useEffect, useState } from "react";
import { writeWorkspaceData } from "./db";
import { loadRecurring, mutateRecurring, pendingFor, recurringDate, type Recurring } from "./recurring";
import { card, ghost, primary } from "./ui";

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

// Monthly templates. Nothing posts on its own: each month the user confirms what actually happened.
export function RecurringBills({ month, version, onPosted }: { month: string; version: number; onPosted: () => void }) {
  const [list, setList] = useState<Recurring[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    loadRecurring().then(l => { if (active) setList(l); }, e => { if (active) setError(`Could not load recurring entries: ${e}`); });
    return () => { active = false; };
  }, [version]);

  async function post(items: Recurring[]) {
    if (busy || !items.length) return;
    setBusy(true);
    try {
      const values = items.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`).join(", ");
      await writeWorkspaceData(`INSERT INTO transactions (amount, kind, category, note, date) VALUES ${values}`,
        items.flatMap(r => [r.amount, r.kind, r.category, r.note, recurringDate(r, month)]));
      onPosted();
      try {
        const ids = new Set(items.map(r => r.id));
        setList(await mutateRecurring(l => l.map(r => ids.has(r.id) && !r.posted.includes(month) ? { ...r, posted: [...r.posted, month] } : r)));
        setError("");
      } catch (e) {
        setError(`Posted, but could not mark it as posted. Check the history before posting again: ${e}`);
      }
    } catch (e) {
      setError(`Could not post: ${e}`);
    } finally {
      setBusy(false);
    }
  }

  async function stop(id: string) {
    try {
      setList(await mutateRecurring(l => l.filter(r => r.id !== id)));
      setError("");
    } catch (e) {
      setError(`Could not stop it: ${e}`);
    }
  }

  const shown = list.filter(r => r.start <= month);
  const pending = pendingFor(list, month);
  if (!shown.length && !error) return null;
  return (
    <div className={`${card} space-y-3 p-5`} aria-label="Recurring">
      <div className="flex items-center justify-between gap-2">
        <h2 className="section-title">Recurring</h2>
        {pending.length > 1 && <button className={primary} disabled={busy} onClick={() => void post(pending)}>Post all {pending.length}</button>}
      </div>
      <ul className="divide-y divide-stone-100 text-sm dark:divide-white/[0.06]">
        {shown.map(r => {
          const done = r.posted.includes(month);
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 break-words">
                {r.category}{r.note && <span className="muted"> · {r.note}</span>}
                <span className="muted"> · {ordinal(r.day)}</span>
              </span>
              <span className={`tabular-nums ${r.kind === "income" ? "text-emerald-600" : ""}`}>{r.kind === "income" ? "+" : "−"}{r.amount.toLocaleString()}</span>
              {done
                ? <span className="muted w-14 text-right">Posted</span>
                : <button className={ghost} disabled={busy} onClick={() => void post([r])} aria-label={`Post ${r.category} for ${month}`}>Post</button>}
              <button className={ghost} onClick={() => void stop(r.id)} aria-label={`Stop repeating ${r.category}`}>Stop</button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
