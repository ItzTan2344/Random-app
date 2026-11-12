import { useEffect, useState, type FormEvent } from "react";
import { db, today, type Txn } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ValueFlash } from "./components/interior/value-flash";
import { card, chip, field, primary } from "./ui";
import { Icon } from "./components/Icon";

const KINDS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
];

const fmt = (n: number) => n.toLocaleString(); // ponytail: no currency symbol; add Intl currency once one is picked

export function Money() {
  const [txns, setTxns] = useState<Txn[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [month, setMonth] = useState(() => today().slice(0, 7)); // YYYY-MM
  const [kind, setKind] = useState<Txn["kind"]>("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");

  async function reload() {
    const d = await db();
    setTxns(
      await d.select<Txn[]>(
        "SELECT * FROM transactions WHERE substr(date, 1, 7) = $1 ORDER BY date DESC, id DESC",
        [month],
      ),
    );
    setCategories(
      (
        await d.select<{ category: string }[]>(
          "SELECT DISTINCT category FROM transactions ORDER BY category",
        )
      ).map((r) => r.category),
    );
  }

  async function run(sql: string, params: unknown[]) {
    try {
      await (await db()).execute(sql, params);
      setError("");
    } catch (e) {
      setError(`Could not save: ${e}`);
      return false;
    }
    try {
      await reload();
    } catch (e) {
      setError(`Saved, but could not refresh. Reopen this view: ${e}`);
    }
    return true;
  }

  useEffect(() => {
    reload().catch((e) =>
      setError(`Database unavailable (run inside the desktop app): ${e}`),
    );
  }, [month]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    const c = category.trim();
    if (!Number.isSafeInteger(n) || !(n > 0) || !c || !/^\d{4}-\d{2}-\d{2}$/.test(date))
      return setError("Enter a positive whole amount, category, and date.");
    const saved = await run(
      "INSERT INTO transactions (amount, kind, category, note, date) VALUES ($1, $2, $3, $4, $5)",
      [n, kind, c, note.trim(), date],
    );
    if (!saved) return;
    setAmount("");
    setNote("");
  }

  const income = txns
    .filter((t) => t.kind === "income")
    .reduce((s, t) => s + t.amount, 0);
  const expense = txns
    .filter((t) => t.kind === "expense")
    .reduce((s, t) => s + t.amount, 0);
  const byCategory = new Map<string, number>();
  for (const t of txns)
    if (t.kind === "expense")
      byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.amount);
  const top = [...byCategory].sort((a, b) => b[1] - a[1]);

  return (
    <section className="space-y-5">
      <div className="panel-heading">
        <h2 className="section-title">Monthly overview</h2>
        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label="Month"
          className={field}
        />
      </div>
      <div className="money-stats">
        <Stat
          label="Income"
          value={income}
          unavailable={error.startsWith("Database unavailable")}
        />
        <Stat
          label="Expenses"
          value={expense}
          unavailable={error.startsWith("Database unavailable")}
        />
        <Stat
          label="Balance"
          value={income - expense}
          unavailable={error.startsWith("Database unavailable")}
        />
      </div>
      <form onSubmit={add} className={`${card} transaction-form space-y-4 p-5`}>
        <div className="panel-heading mb-0!">
          <div>
            <h2 className="section-title">Add a transaction</h2>
            <p className="section-subtitle">
              The small things add up. Keep track here.
            </p>
          </div>
          <Icon name="plus" size={18} />
        </div>
        <SegmentedControl
          label="Transaction kind"
          options={KINDS}
          value={kind}
          onValueChange={(v) => setKind(v as Txn["kind"])}
          className="interior-tabs w-full max-w-56"
        />
        <div className="flex flex-wrap gap-2">
          <input
            type="number"
            min="1"
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount"
            aria-label="Amount"
            className={`${field} w-32`}
          />
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category"
            aria-label="Category"
            list="categories"
            className={`${field} w-36`}
          />
          <datalist id="categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note (optional)"
            aria-label="Note"
            className={`${field} min-w-0 flex-1`}
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Date"
            required
            className={field}
          />
          <button className={primary}>
            <Icon name="plus" size={15} /> Add entry
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {top.length > 0 && (
        <div className={`${card} space-y-4 p-5`}>
          <h2 className="section-title">Where it goes</h2>
          <ul className="space-y-4">
            {top.map(([c, v]) => (
              <li key={c} className="text-sm">
                <div className="flex justify-between">
                  <span>{c}</span>
                  <span className="tabular-nums">{fmt(v)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-white/[0.08]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${(v / expense) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h2 className="section-title">Transaction history</h2>
      <ul
        className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06] ${txns.length ? "" : "hidden"}`}
      >
        {txns.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="font-mono text-[12px] tabular-nums text-stone-500">
              {t.date}
            </span>
            <span className={chip}>{t.category}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{t.note}</span>
            <span
              className={`text-[14px] font-medium tabular-nums ${t.kind === "income" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
            >
              {t.kind === "income" ? "+" : "−"}
              {fmt(t.amount)}
            </span>
            <HoldToConfirm
              duration={700}
              confirmLabel="Deleted"
              onConfirm={() =>
                run("DELETE FROM transactions WHERE id = $1", [t.id])
              }
            >
              Delete
            </HoldToConfirm>
          </li>
        ))}
      </ul>
      {txns.length === 0 && !error && (
        <p className={`${card} px-4 py-8 text-center text-sm text-stone-500`}>
          A clean slate. Add your first transaction for this month above.
        </p>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  unavailable,
}: {
  label: string;
  value: number;
  unavailable: boolean;
}) {
  return (
    <div className={`${card} money-stat min-w-0`}>
      <div className="money-stat-label">
        {label}
        <span aria-hidden="true">
          {label === "Income" ? "↙" : label === "Expenses" ? "↗" : "="}
        </span>
      </div>
      {unavailable ? (
        <span className="text-3xl muted" aria-label={`${label} unavailable`}>
          —
        </span>
      ) : (
        <ValueFlash
          value={value}
          format={fmt}
          label={label}
          className="stat-value -ml-1.5 text-[30px]! font-medium"
        />
      )}
    </div>
  );
}
