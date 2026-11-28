import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getKv, isValidIsoDate, readWorkspaceData, setKv, today, writeWorkspaceData, type Txn } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ValueFlash } from "./components/interior/value-flash";
import { ProgressBar } from "./components/interior/progress-bar";
import { card, chip, field, ghost, primary, useToday } from "./ui";
import { Icon } from "./components/Icon";

const isValidMonth = (v: string) => {
  if (!/^\d{4}-\d{2}$/.test(v)) return false;
  const [y, m] = v.split("-").map(Number);
  return y >= 1900 && y <= 9999 && m >= 1 && m <= 12;
};

const KINDS = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
];

const fmt = (n: number | bigint) => n.toLocaleString(); // ponytail: no currency symbol; add Intl currency once one is picked

export function Money() {
  const [rows, setRows] = useState<{ month: string; txns: Txn[] }>();
  const [categories, setCategories] = useState<string[]>([]);
  const [month, setMonth] = useState(() => today().slice(0, 7)); // YYYY-MM
  const selectedMonth = useRef(month);
  const loadVersion = useRef(0);
  const [kind, setKind] = useState<Txn["kind"]>("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [dateOverride, setDateOverride] = useState<string>();
  const now = useToday();
  const thisMonth = now.slice(0, 7);
  const date = dateOverride ?? (month === thisMonth ? now : `${month}-01`);
  const [error, setError] = useState("");
  const [budgetError, setBudgetError] = useState("");
  const [budget, setBudget] = useState(""); // monthly spending limit, same for every month
  const [only, setOnly] = useState(""); // category filter for the history list
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const budgetDirty = useRef(false);
  const budgetSaveVersion = useRef(0);
  const monthLoaded = rows?.month === month;
  const txns = monthLoaded ? rows.txns : [];

  async function reload() {
    const forMonth = selectedMonth.current;
    const version = ++loadVersion.current;
    const current = () => version === loadVersion.current && forMonth === selectedMonth.current;
    try {
      const txns = await readWorkspaceData<Txn[]>(
        "SELECT * FROM transactions WHERE substr(date, 1, 7) = $1 ORDER BY date DESC, id DESC",
        [forMonth],
      );
      if (!current()) return;
      setRows({ month: forMonth, txns });
      setError(message => message.startsWith("Database unavailable") ? "" : message);
      const categories = await readWorkspaceData<{ category: string }[]>(
        "SELECT DISTINCT category FROM transactions ORDER BY category",
      );
      if (current()) setCategories(categories.map((r) => r.category));
    } catch (e) {
      if (current()) throw e;
    }
  }

  async function run(sql: string, params: unknown[]) {
    try {
      await writeWorkspaceData(sql, params);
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
  useEffect(() => {
    getKv("money_budget").then((val) => {
      if (!budgetDirty.current) setBudget(val);
    }, (e) => { if (!budgetDirty.current) setBudgetError(`Could not load budget: ${e}`); });
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const n = Number(amount);
    const c = category.trim();
    const currentDate = today();
    const submittedDate = dateOverride ?? (month === currentDate.slice(0, 7) ? currentDate : `${month}-01`);
    if (!Number.isSafeInteger(n) || !(n > 0) || !c || !isValidIsoDate(submittedDate))
      return setError("Enter a positive whole amount, category, and valid date (1900–9999).");
    submitting.current = true;
    setSaving(true);
    try {
      const saved = await run(
        "INSERT INTO transactions (amount, kind, category, note, date) VALUES ($1, $2, $3, $4, $5)",
        [n, kind, c, note.trim(), submittedDate],
      );
      if (saved) {
        setAmount(value => value === amount ? "" : value);
        setNote(value => value === note ? "" : value);
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const income = txns
    .filter((t) => t.kind === "income")
    .reduce((s, t) => s + BigInt(t.amount), 0n);
  const expense = txns
    .filter((t) => t.kind === "expense")
    .reduce((s, t) => s + BigInt(t.amount), 0n);
  const byCategory = new Map<string, bigint>();
  for (const t of txns)
    if (t.kind === "expense")
      byCategory.set(t.category, (byCategory.get(t.category) ?? 0n) + BigInt(t.amount));
  const top = [...byCategory].sort((a, b) => Number(b[1] - a[1]));
  const parsedBudget = Number(budget.trim());
  const limit = Number.isSafeInteger(parsedBudget) && parsedBudget > 0 ? BigInt(parsedBudget) : 0n;
  // A filter left over from another month simply stops applying.
  const active = txns.some((t) => t.category === only) ? only : "";
  const history = active ? txns.filter((t) => t.category === active) : txns;
  const toggle = (c: string) => setOnly(c === active ? "" : c);
  const chooseMonth = (next: string) => {
    if (!isValidMonth(next)) return;
    selectedMonth.current = next;
    setMonth(next);
  };
  const shiftMonth = (n: number) => {
    const [y, m] = selectedMonth.current.split("-").map(Number);
    const total = y * 12 + (m - 1) + n;
    const rawYear = Math.floor(total / 12);
    const ny = Math.max(1900, Math.min(9999, rawYear));
    const nm = rawYear === ny ? (total % 12) + 1 : ny === 1900 ? 1 : 12;
    chooseMonth(`${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}`);
  };

  return (
    <section className="space-y-5">
      <div className="panel-heading">
        <h2 className="section-title">Monthly overview</h2>
        <div className="flex items-center gap-1">
          {month !== thisMonth && (
            <button className={ghost} onClick={() => chooseMonth(thisMonth)}>
              This month
            </button>
          )}
          <button className={`${ghost} month-step`} aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            ‹
          </button>
          <input
            type="month"
            min="1900-01"
            max="9999-12"
            value={month}
            onChange={(e) => e.target.value && chooseMonth(e.target.value)}
            aria-label="Month"
            className={field}
          />
          <button className={`${ghost} month-step`} aria-label="Next month" onClick={() => shiftMonth(1)}>
            ›
          </button>
        </div>
      </div>
      <div className="money-stats">
        <Stat
          label="Income"
          value={income}
          unavailable={!monthLoaded || error.startsWith("Database unavailable")}
        />
        <Stat
          label="Expenses"
          value={expense}
          unavailable={!monthLoaded || error.startsWith("Database unavailable")}
        >
          {limit > 0n && monthLoaded && (
            <ProgressBar
              value={Number(expense)}
              max={Number(limit)}
              label={`${fmt(expense)} of ${fmt(limit)} spent`}
              completeLabel={expense > limit ? "Over budget" : "Budget reached"}
            />
          )}
          <div className="budget-row">
            <span>
              {!limit
                ? "No budget"
                : !monthLoaded
                  ? "Budget"
                  : expense > limit
                    ? `Over by ${fmt(expense - limit)}`
                    : `${fmt(limit - expense)} left`}
            </span>
            <input
              type="number"
              min="0"
              step="1"
              value={budget}
              onChange={(e) => {
                const val = e.target.value;
                const version = ++budgetSaveVersion.current;
                budgetDirty.current = true;
                setBudget(val);
                const trimmed = val.trim();
                const parsed = Number(trimmed);
                if (trimmed !== "" && (!Number.isSafeInteger(parsed) || parsed <= 0)) {
                  setBudgetError("Enter a positive whole number for the monthly budget.");
                  return;
                }
                setKv("money_budget", trimmed).then(
                  () => {
                    if (version === budgetSaveVersion.current) setBudgetError("");
                  },
                  (err) => {
                    if (version === budgetSaveVersion.current) setBudgetError(`Could not save budget: ${err}`);
                  },
                );
              }}
              placeholder="Set budget"
              aria-label="Monthly budget"
              className={`${field} w-28`}
            />
          </div>
          {budgetError && <p role="alert" className="text-sm text-red-600">{budgetError}</p>}
        </Stat>
        <Stat
          label="Balance"
          value={income - expense}
          unavailable={!monthLoaded || error.startsWith("Database unavailable")}
        />
      </div>
      <form onSubmit={add} className={`${card} transaction-form grid gap-3 p-5`}>
        <h2 className="section-title">Add a transaction</h2>
        <div className="flex flex-wrap gap-2">
          <SegmentedControl
            label="Transaction kind"
            options={KINDS}
            value={kind}
            onValueChange={(v) => setKind(v as Txn["kind"])}
            className="interior-tabs w-48"
          />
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
            min="1900-01-01"
            max="9999-12-31"
            value={date}
            onChange={(e) => setDateOverride(e.target.value)}
            aria-label="Date"
            required
            className={field}
          />
          <button className={primary} disabled={saving}>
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
                <button
                  className="block w-full text-left"
                  aria-pressed={c === active}
                  title="Show only this category below"
                  onClick={() => toggle(c)}
                >
                  <div className="flex justify-between">
                    <span className={c === active ? "font-semibold" : ""}>{c}</span>
                    <span className="tabular-nums">
                    {fmt(v)} · {Math.round((Number(v) / Number(expense)) * 100)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${(Number(v) / Number(expense)) * 100}%` }}
                    />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex min-h-8 items-center gap-2">
        <h2 className="section-title">Transaction history</h2>
        {active && (
          <button className={ghost} onClick={() => setOnly("")}>
            {active} only · show all
          </button>
        )}
      </div>
      <ul
        className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06] ${txns.length ? "" : "hidden"}`}
      >
        {history.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="font-mono text-[12px] tabular-nums text-stone-500">
              {t.date}
            </span>
            <button
              className={chip}
              title="Show only this category"
              onClick={() => toggle(t.category)}
            >
              {t.category}
            </button>
            <span className="min-w-0 flex-1 truncate text-sm">{t.note}</span>
            <span
              className={`text-[14px] font-medium tabular-nums ${t.kind === "income" ? "text-emerald-600 dark:text-emerald-400" : ""}`}
            >
              {t.kind === "income" ? "+" : "−"}
              {fmt(t.amount)}
            </span>
            <HoldToConfirm
              duration={700}
              confirmLabel="Deleting…"
              onConfirm={() =>
                run("DELETE FROM transactions WHERE id = $1", [t.id])
              }
            >
              Delete
            </HoldToConfirm>
          </li>
        ))}
      </ul>
      {monthLoaded && txns.length === 0 && !error && (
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
  children,
}: {
  label: string;
  value: bigint;
  unavailable: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`${card} money-stat min-w-0`}>
      <div className="money-stat-label">{label}</div>
      {unavailable ? (
        <span className="text-3xl muted" aria-label={`${label} unavailable`}>
          —
        </span>
      ) : (
        <ValueFlash
          value={Number(value)}
          format={() => fmt(value)}
          label={label}
          className="stat-value -ml-1.5 text-[30px]! font-medium"
        />
      )}
      {children}
    </div>
  );
}
