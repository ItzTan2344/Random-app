import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { getKv, isValidIsoDate, readWorkspaceData, setKv, today, writeWorkspaceData, type Txn } from "./db";
import { buildCashFlowSeries, recentMonths, transactionsToCsv, type MonthSummary, type TrendRow } from "./moneyUtils";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ValueFlash } from "./components/interior/value-flash";
import { ProgressBar } from "./components/interior/progress-bar";
import { card, chip, field, ghost, primary, useToday } from "./ui";
import { Icon } from "./components/Icon";
import { RecurringBills } from "./RecurringBills";
import { mutateRecurring, recurringFromTxn, sameRecurring } from "./recurring";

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
const INSERT_TRANSACTION = "INSERT INTO transactions (amount, kind, category, note, date) VALUES ($1, $2, $3, $4, $5)";

export function Money() {
  const [rows, setRows] = useState<{ month: string; txns: Txn[] }>();
  const [categories, setCategories] = useState<string[]>([]);
  const [trend, setTrend] = useState<MonthSummary[]>([]);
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
  const [editing, setEditing] = useState<{
    id: number;
    copy?: boolean;
    kind: Txn["kind"];
    amount: string;
    category: string;
    note: string;
    date: string;
  } | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const [copySaving, setCopySaving] = useState(false);
  const [recurringVersion, setRecurringVersion] = useState(0);
  const restoreCopyFocus = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const submittingEdit = useRef(false);
  const budgetDirty = useRef(false);
  const budgetSaveVersion = useRef(0);
  const monthLoaded = rows?.month === month;
  const txns = monthLoaded ? rows.txns : [];

  useLayoutEffect(() => {
    if (editing || restoreCopyFocus.current === null) return;
    const id = restoreCopyFocus.current;
    restoreCopyFocus.current = null;
    document.getElementById(`duplicate-transaction-${id}`)?.focus();
  }, [editing]);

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
      setEditing((cur) => (cur && txns.some((t) => t.id === cur.id) ? cur : null));
      setError(message => message.startsWith("Database unavailable") ? "" : message);
      const categories = await readWorkspaceData<{ category: string }[]>(
        "SELECT DISTINCT category FROM transactions ORDER BY category",
      );
      if (!current()) return;
      setCategories(categories.map((r) => r.category));
      const months = recentMonths(forMonth, 6);
      if (months.length > 0) {
        const trendRows = await readWorkspaceData<TrendRow[]>(
          "SELECT substr(date, 1, 7) AS month, kind, SUM(amount) AS total FROM transactions GROUP BY month, kind HAVING month >= $1 AND month <= $2",
          [months[0], months[months.length - 1]],
        );
        if (current()) setTrend(buildCashFlowSeries(forMonth, trendRows, 6));
      }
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
        INSERT_TRANSACTION,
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

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing || submittingEdit.current) return;
    const form = e.currentTarget;
    const n = Number(editing.amount);
    const c = editing.category.trim();
    if (!Number.isSafeInteger(n) || !(n > 0) || !c || !isValidIsoDate(editing.date)) {
      setError("Enter a positive whole amount, category, and valid date (1900–9999).");
      return;
    }
    submittingEdit.current = true;
    if (editing.copy) setCopySaving(true);
    try {
      const target = editing;
      const values = [n, target.kind, c, target.note.trim(), target.date];
      const saved = target.copy
        ? await run(INSERT_TRANSACTION, values)
        : await run("UPDATE transactions SET amount = $1, kind = $2, category = $3, note = $4, date = $5 WHERE id = $6", [...values, target.id]);
      if (saved) {
        if (target.copy && form.isConnected && (form.contains(document.activeElement) || document.activeElement === document.body)) {
          restoreCopyFocus.current = target.id;
        }
        setEditing((cur) => (cur === target ? null : cur));
        if (target.copy) setCopyStatus(`Copy saved for ${target.date}.`);
      }
    } finally {
      submittingEdit.current = false;
      if (editing.copy) setCopySaving(false);
    }
  }

  function cancelEdit() {
    if (copySaving) return;
    if (editing?.copy) restoreCopyFocus.current = editing.id;
    setEditing(null);
  }

  function exportCsv() {
    const csv = transactionsToCsv(history);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = active ? `transactions-${month}-${active}.csv` : `transactions-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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

      {trend.some((m) => m.income > 0n || m.expense > 0n) && (
        <div className={`${card} space-y-3 p-5`} aria-label="6-month cash flow">
          <div className="flex items-center justify-between gap-2">
            <h2 className="section-title">6-month cash flow</h2>
            <div className="flex items-center gap-3 text-xs text-stone-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-[var(--accent)]" /> Expenses
              </span>
            </div>
          </div>
          {(() => {
            const maxVal = trend.reduce(
              (mx, m) => (m.income > mx ? m.income : m.expense > mx ? m.expense : mx),
              1n,
            );
            const pct = (v: bigint) => (v === 0n ? 0 : Math.max(4, Number((v * 100n) / maxVal)));
            return (
              <div className="grid grid-cols-6 gap-2 pt-1">
                {trend.map((m) => {
                  const isCurrent = m.month === month;
                  return (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => chooseMonth(m.month)}
                      aria-pressed={isCurrent}
                      aria-label={`${m.month}: income ${fmt(m.income)}, expenses ${fmt(m.expense)}`}
                      title={`${m.month} · Income ${fmt(m.income)} · Expenses ${fmt(m.expense)}`}
                      className={`flex flex-col items-center gap-1.5 rounded-lg p-2 transition-colors ${isCurrent ? "bg-stone-100 dark:bg-white/[0.08]" : "hover:bg-stone-50 dark:hover:bg-white/[0.04]"}`}
                    >
                      <div className="flex h-24 w-full items-end justify-center gap-1.5">
                        <div
                          className="w-3 rounded-t bg-emerald-500/85 transition-all"
                          style={{ height: `${pct(m.income)}%` }}
                        />
                        <div
                          className="w-3 rounded-t bg-[var(--accent)] transition-all"
                          style={{ height: `${pct(m.expense)}%` }}
                        />
                      </div>
                      <span className={`text-xs tabular-nums ${isCurrent ? "font-semibold" : "text-stone-500"}`}>
                        {m.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      <RecurringBills
        month={month}
        version={recurringVersion}
        onPosted={() => void reload().catch((e) => setError(`Saved, but could not refresh. Reopen this view: ${e}`))}
      />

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
        {history.length > 0 && (
          <button
            type="button"
            className={`${ghost} ml-auto`}
            onClick={exportCsv}
          >
            Export CSV
          </button>
        )}
      </div>
      {copyStatus && <p role="status" className="muted text-sm">{copyStatus}</p>}
      <ul
        className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06] ${txns.length ? "" : "hidden"}`}
      >
        {history.map((t) =>
          editing?.id === t.id ? (
            <li key={t.id} className="px-3.5 py-2.5">
              <form
                onSubmit={saveEdit}
                onKeyDown={(e) => e.key === "Escape" && cancelEdit()}
                aria-label={editing.copy ? "Transaction copy" : undefined}
              >
                <fieldset disabled={editing.copy && copySaving} className="flex flex-wrap items-center gap-2">
                  <select
                    value={editing.kind}
                    onChange={(e) => setEditing({ ...editing, kind: e.target.value as Txn["kind"] })}
                    aria-label="Edit kind"
                    className={field}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={editing.amount}
                    onChange={(e) => setEditing({ ...editing, amount: e.target.value })}
                    aria-label="Edit amount"
                    className={`${field} w-28`}
                  />
                  <input
                    value={editing.category}
                    onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                    aria-label="Edit category"
                    list="categories"
                    className={`${field} w-32`}
                  />
                  <input
                    value={editing.note}
                    onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                    placeholder="Note"
                    aria-label="Edit note"
                    className={`${field} min-w-32 flex-1`}
                  />
                  <input
                    type="date"
                    min="1900-01-01"
                    max="9999-12-31"
                    value={editing.date}
                    onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                    aria-label="Edit date"
                    autoFocus={editing.copy}
                    className={field}
                  />
                  <button className={primary}>{editing.copy ? (copySaving ? "Saving copy…" : "Save copy") : "Save"}</button>
                  <button type="button" className={ghost} onClick={cancelEdit}>
                    Cancel
                  </button>
                </fieldset>
              </form>
            </li>
          ) : (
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
              <button
                type="button"
                className={ghost}
                aria-label={`Edit ${t.category} ${t.date}`}
                onClick={() =>
                  setEditing({
                    id: t.id,
                    kind: t.kind,
                    amount: String(t.amount),
                    category: t.category,
                    note: t.note,
                    date: t.date,
                  })
                }
              >
                Edit
              </button>
              <button
                type="button"
                id={`duplicate-transaction-${t.id}`}
                className={ghost}
                aria-label={`Duplicate ${t.category} ${t.date}`}
                disabled={!!editing}
                onClick={() => {
                  setCopyStatus("");
                  setEditing({ ...t, copy: true, amount: String(t.amount), date: today() });
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                className={ghost}
                aria-label={`Repeat ${t.category} monthly`}
                disabled={!!editing}
                onClick={() => {
                  const r = recurringFromTxn(t);
                  mutateRecurring((l) => (l.some((x) => sameRecurring(x, r)) ? l : [...l, r])).then(
                    () => setRecurringVersion((v) => v + 1),
                    (e) => setError(`Could not save recurring entry: ${e}`),
                  );
                }}
              >
                Repeat monthly
              </button>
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
          ),
        )}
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
