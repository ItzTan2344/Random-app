import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { dueLabel, isValidIsoDate, readWorkspaceData, today, toggleTask, writeWorkspaceData, type Task } from "./db";
import { readFocusTarget, setFocusTarget, startFocusOn, subscribeFocus, taskFocusMinutes } from "./focusTarget";
import { parseTaskInput } from "./taskParser";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ProgressBar } from "./components/interior/progress-bar";
import { card, check, chip, field, ghost, primary, useToday } from "./ui";
import { Icon } from "./components/Icon";

const ALL = "";
const REPEATS = [
  { value: "", label: "No repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
const repeatOptions = REPEATS.map((r) => (
  <option key={r.value} value={r.value}>
    {r.label}
  </option>
));


export function Tasks({
  focusTask,
  onFocusHandled,
}: {
  focusTask?: { id: number; seq: number } | null;
  onFocusHandled?: (seq: number) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>();
  const [filter, setFilter] = useState(ALL);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("");
  const [due, setDue] = useState("");
  const [repeat, setRepeat] = useState<Task["repeat"]>("");
  const [plainText, setPlainText] = useState(false);
  const [batch, setBatch] = useState("");
  const [parseBatch, setParseBatch] = useState(false);
  const [batchStatus, setBatchStatus] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Task | null>(null); // draft of the row being edited
  const [saving, setSaving] = useState(false);
  const [moved, setMoved] = useState<{ id: number; due: string }[] | null>(null); // last "move to today", for Undo
  const submitting = useRef(false);
  const submittingEdit = useRef(false);
  const focusedRow = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);
  const [focusOn, setFocusOn] = useState(() => readFocusTarget()?.id ?? null);
  const [focusMinutes, setFocusMinutes] = useState(taskFocusMinutes);

  async function reload() {
    const version = ++loadVersion.current;
    try {
      const rows = await readWorkspaceData<Task[]>(
        "SELECT * FROM tasks ORDER BY done, due IS NULL, due, id",
      );
      if (version !== loadVersion.current) return;
      setTasks(rows);
      // Keep the timer's task in step with deletes, completions and renames.
      const target = readFocusTarget();
      const row = target && rows.find((r) => r.id === target.id && !r.done);
      if (target && !row) setFocusTarget(null);
      else if (target && row && row.title !== target.title) setFocusTarget({ id: row.id, title: row.title });
      setEditing((cur) => (cur && rows.some((r) => r.id === cur.id) ? cur : null));
    } catch (e) {
      if (version === loadVersion.current) throw e;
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
    return subscribeFocus((e) => {
      if (e === "target") setFocusOn(readFocusTarget()?.id ?? null);
      if (e === "tasks") {
        setFocusMinutes(taskFocusMinutes());
        reload().catch(() => {});
      }
    });
  }, []);

  useLayoutEffect(() => {
    if (!focusTask || !tasks) return;
    if (filter !== ALL) {
      setFilter(ALL);
      return;
    }
    focusedRow.current?.focus();
    onFocusHandled?.(focusTask.seq);
  }, [filter, focusTask, onFocusHandled, tasks]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const submittedTitle = title;
    const raw = submittedTitle.trim();
    if (!raw) return;
    const parsedInput = !plainText ? parseTaskInput(raw, today()) : null;
    const submittedKind = kind.trim();
    const submittedDue = due;
    const submittedRepeat = repeat;
    const useParsedKind = !submittedKind && !!parsedInput?.kind;
    const useParsedDue = !submittedDue && !!parsedInput?.due;
    const useParsedRepeat = !submittedRepeat && !!parsedInput?.repeat;
    const applyParsed = useParsedKind || useParsedDue || useParsedRepeat;
    const finalTitle = applyParsed && parsedInput ? parsedInput.title : raw;
    const finalKind = submittedKind || (parsedInput?.kind ?? "");
    const finalRepeat = submittedRepeat || (parsedInput?.repeat ?? "");
    const finalDue = submittedDue || (parsedInput?.due ?? "");
    const effectiveDue = finalDue || (finalRepeat ? today() : null);
    if (effectiveDue !== null && !isValidIsoDate(effectiveDue)) {
      setError("Enter a valid due date between 1900 and 9999.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      const saved = await run(
        "INSERT INTO tasks (title, kind, due, repeat) VALUES ($1, $2, $3, $4)",
        [finalTitle, finalKind, effectiveDue, finalRepeat], // a repeating task needs a date to repeat from
      );
      if (!saved) return;
      setTitle((cur) => (cur === submittedTitle ? "" : cur));
      setDue((cur) => (cur === submittedDue ? "" : cur));
      setRepeat((cur) => (cur === submittedRepeat ? "" : cur));
      setPlainText(false);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function addBatch(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const lines = batch.split(/\r?\n/).map(line => line.trimStart().replace(/^[-*•]\s+/, "").trim()).filter(Boolean);
    if (lines.length === 0 || lines.length > 100) {
      setError("Enter between 1 and 100 task lines.");
      return;
    }
    const date = today();
    const params = lines.flatMap(line => {
      const parsed = parseBatch ? parseTaskInput(line, date) : null;
      return [parsed?.hasParsedTokens ? parsed.title : line, parsed?.kind ?? "",
        parsed?.due ?? (parsed?.repeat ? date : null), parsed?.repeat ?? ""];
    });
    const values = lines.map((_, i) => {
      const start = i * 4 + 1;
      return `($${start}, $${start + 1}, $${start + 2}, $${start + 3})`;
    }).join(", ");
    submitting.current = true;
    setSaving(true);
    setBatchStatus("");
    try {
      const saved = await run(`INSERT INTO tasks (title, kind, due, repeat) VALUES ${values}`, params);
      if (!saved) return;
      setBatch("");
      setFilter(ALL);
      setBatchStatus(`Added ${lines.length} ${lines.length === 1 ? "task" : "tasks"}.`);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  // Lists come from the tasks themselves; the original two stay as suggestions.
  const allTasks = tasks ?? [];
  const lists = [...new Set(allTasks.map((t) => t.kind).filter(Boolean))].sort();
  const suggestions = [...new Set([...lists, "study", "coding"])];
  const active = lists.includes(filter) ? filter : ALL; // a list that emptied out stops filtering
  const filters = [{ value: ALL, label: "All" }, ...lists.map((l) => ({ value: l, label: l }))];
  const shown =
    active === ALL ? allTasks : allTasks.filter((t) => t.kind === active);
  const openShown = shown.filter((t) => !t.done);
  const doneShown = shown.filter((t) => t.done);
  const now = useToday();
  const overdueShown = openShown.filter((t) => t.due && t.due < now);

  async function moveToToday(list: Task[]) {
    const date = today();
    const prev = list.filter(t => t.due && t.due < date).map(t => ({ id: t.id, due: t.due! }));
    if (!prev.length) return;
    const ids = prev.map((_, i) => `$${i + 2}`).join(", ");
    if (await run(`UPDATE tasks SET due = $1 WHERE done = 0 AND id IN (${ids})`, [date, ...prev.map(t => t.id)])) setMoved(prev);
  }

  async function undoMove() {
    if (!moved) return;
    // Only rows still on the date they were moved to; anything edited since is left alone.
    const cases = moved.map((_, i) => `WHEN $${i * 2 + 2} THEN $${i * 2 + 3}`).join(" ");
    const ids = moved.map((_, i) => `$${i * 2 + 2}`).join(", ");
    if (await run(`UPDATE tasks SET due = CASE id ${cases} END WHERE due = $1 AND id IN (${ids})`, [today(), ...moved.flatMap(t => [t.id, t.due])])) setMoved(null);
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing || submittingEdit.current) return;
    const t = editing.title.trim();
    if (!t) return;
    const effectiveDue = editing.due || (editing.repeat ? today() : null);
    if (effectiveDue !== null && !isValidIsoDate(effectiveDue)) {
      setError("Enter a valid due date between 1900 and 9999.");
      return;
    }
    submittingEdit.current = true;
    try {
      const saved = await run(
        "UPDATE tasks SET title = $1, kind = $2, due = $3, repeat = $4, repeat_day = CASE WHEN due IS $3 AND repeat = $4 THEN repeat_day END WHERE id = $5",
        [t, editing.kind.trim(), effectiveDue, editing.repeat, editing.id],
      );
      if (saved) setEditing(current => current === editing ? null : current);
    } finally {
      submittingEdit.current = false;
    }
  }

  const row = (t: Task) =>
    editing?.id === t.id ? (
      <li key={t.id} className="task-row">
        <form
          onSubmit={saveEdit}
          onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            autoFocus
            ref={focusTask?.id === t.id ? focusedRow : undefined}
            value={editing.title}
            onChange={(e) => setEditing({ ...editing, title: e.target.value })}
            aria-label="Task title"
            className={`${field} min-w-40 flex-1`}
          />
          <input
            value={editing.kind}
            onChange={(e) => setEditing({ ...editing, kind: e.target.value })}
            placeholder="List"
            aria-label="List"
            list="task-lists"
            className={`${field} w-28`}
          />
          <input
            type="date"
            min="1900-01-01"
            max="9999-12-31"
            value={editing.due ?? ""}
            onChange={(e) => setEditing({ ...editing, due: e.target.value })}
            aria-label="Due date"
            className={field}
          />
          <select
            value={editing.repeat}
            onChange={(e) =>
              setEditing({ ...editing, repeat: e.target.value as Task["repeat"] })
            }
            aria-label="Repeat"
            className={field}
          >
            {repeatOptions}
          </select>
          <button className={primary}>Save</button>
          <button type="button" className={ghost} onClick={() => setEditing(null)}>
            Cancel
          </button>
        </form>
      </li>
    ) : (
      <li key={t.id} className="task-row flex items-center gap-3 text-[13px]">
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <input
            type="checkbox"
            ref={focusTask?.id === t.id ? focusedRow : undefined}
            checked={t.done === 1}
            onChange={() => run(...toggleTask(t))}
            className={check}
          />
          <span
            className={`break-words ${t.done ? "text-stone-400 line-through" : ""}`}
          >
            {t.title}
          </span>
        </label>
        {t.kind && <span className={chip}>{t.kind}</span>}
        {t.repeat && (
          <span
            className="text-[12px] text-stone-500"
            title={`Repeats ${t.repeat}. Checking it off moves it to the next date.`}
          >
            ↻ {t.repeat}
          </span>
        )}
        {t.due && (
          <span
            title={t.due}
            className={`text-[12px] tabular-nums ${!t.done && t.due < now ? "text-red-600" : "text-stone-500"}`}
          >
            {dueLabel(t.due, now)}
          </span>
        )}
        {focusMinutes[t.id] > 0 && (
          <span className="text-[12px] tabular-nums text-stone-500" title="Time spent in focus sessions on this task">
            {focusMinutes[t.id] >= 60 ? `${Math.floor(focusMinutes[t.id] / 60)}h ${focusMinutes[t.id] % 60}m` : `${focusMinutes[t.id]}m`} focused
          </span>
        )}
        {!t.done && t.due && t.due < now && (
          <button className={ghost} onClick={() => void moveToToday([t])} aria-label={`Move ${t.title} to today`}>
            Do today
          </button>
        )}
        {!t.done && (focusOn === t.id ? (
          <span className="text-[12px] text-[var(--accent)]">In focus</span>
        ) : (
          <button className={ghost} onClick={() => startFocusOn({ id: t.id, title: t.title })} aria-label={`Focus on ${t.title}`}>
            Focus
          </button>
        ))}
        <button
          className={ghost}
          onClick={() => setEditing(t)}
          aria-label={`Edit ${t.title}`}
        >
          Edit
        </button>
        <HoldToConfirm
          duration={700}
          confirmLabel="Deleting…"
          onConfirm={() => run("DELETE FROM tasks WHERE id = $1", [t.id])}
        >
          Delete
        </HoldToConfirm>
      </li>
    );
  const unavailable = error.startsWith("Database unavailable");
  const open = allTasks.filter((t) => !t.done);
  const completed = allTasks.length - open.length;
  const dueToday = open.filter((t) => t.due === now).length;
  const overdue = open.filter((t) => t.due && t.due < now).length;
  const parsed = !plainText && title.trim() ? parseTaskInput(title, now) : null;
  const previewKind = !kind.trim() && parsed?.kind ? parsed.kind : null;
  const previewDue = !due && parsed?.due ? parsed.due : null;
  const previewRepeat = !repeat && parsed?.repeat ? parsed.repeat : null;
  const hasPreview = Boolean(previewKind || previewDue || previewRepeat);

  return (
    <section className="task-layout">
      <div className="task-main">
        <div className={`${card} capture-panel`}>
          <form onSubmit={add} className="capture-form">
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (!e.target.value.trim()) setPlainText(false);
              }}
              placeholder="New task…"
              autoFocus={!focusTask}
              aria-label="Task title"
              className={`${field} task-title min-w-0 w-full`}
            />
            <input
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              placeholder="List"
              aria-label="List"
              list="task-lists"
              className={`${field} w-28`}
            />
            <datalist id="task-lists">
              {suggestions.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
            <input
              type="date"
              min="1900-01-01"
              max="9999-12-31"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              aria-label="Due date"
              className={field}
            />
            <select
              value={repeat}
              onChange={(e) => setRepeat(e.target.value as Task["repeat"])}
              aria-label="Repeat"
              className={field}
            >
              {repeatOptions}
            </select>
            <button className={primary} disabled={saving}>
              <Icon name="plus" size={15} /> Add task
            </button>
          </form>
          {hasPreview && parsed ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-stone-500" role="status" aria-label="Quick-add preview">
              <span>Quick add:</span>
              <strong className="font-medium text-stone-800 dark:text-stone-200">{parsed.title}</strong>
              {previewKind && <span className={chip}>#{previewKind}</span>}
              {previewDue && <span className={chip} title={previewDue}>{dueLabel(previewDue, now)}</span>}
              {previewRepeat && <span className={chip}>↻ {previewRepeat}</span>}
              <button
                type="button"
                className={`${ghost} ml-auto h-6! px-2! text-[11px]!`}
                onClick={() => setPlainText(true)}
              >
                Keep as text
              </button>
            </div>
          ) : (
            <p className="mt-2 text-[11px] text-stone-400">
              Tip: type <code>#list</code>, <code>tomorrow</code>, <code>fri</code>, <code>in 3d</code>, or <code>weekly</code> to auto-fill.
            </p>
          )}
          <details className="mt-3 border-t border-stone-200 pt-2 dark:border-white/15">
            <summary className="w-fit cursor-pointer text-sm">Add multiple tasks</summary>
            <form onSubmit={addBatch} className="mt-2 space-y-2">
              <textarea
                value={batch}
                onChange={e => setBatch(e.target.value)}
                aria-label="Task lines"
                aria-describedby="task-lines-hint"
                placeholder="Buy groceries&#10;Review lecture notes"
                rows={4}
                disabled={saving}
                className={`${field} h-auto! w-full resize-y py-2!`}
              />
              <p id="task-lines-hint" className="muted text-xs">One task per line, up to 100.</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className={check} checked={parseBatch} disabled={saving} onChange={e => setParseBatch(e.target.checked)} />
                  Parse lists, dates, and repeats
                </label>
                <button className={primary} disabled={saving || !batch.trim()}>Add tasks</button>
              </div>
              {batchStatus && <p role="status" className="muted text-sm">{batchStatus}</p>}
            </form>
          </details>
        </div>
        <div className="task-toolbar">
          {filters.length === 1 ? (
            <span />
          ) : filters.length <= 5 ? (
            <SegmentedControl
              label="Filter tasks"
              options={filters}
              value={active}
              onValueChange={setFilter}
              className="interior-tabs"
            />
          ) : (
            <select
              value={active}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter tasks"
              className={field}
            >
              {filters.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
          <span className="task-count">
            {openShown.length} open
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        {overdueShown.length > 0 && (
          <div className="overdue-strip" role="region" aria-label="Overdue tasks">
            <span>{overdueShown.length} overdue</span>
            <button className={primary} onClick={() => void moveToToday(overdueShown)}>Move all to today</button>
          </div>
        )}
        {moved && (
          <p role="status" className="task-count flex items-center gap-2 px-1">
            Moved {moved.length} {moved.length === 1 ? "task" : "tasks"} to today.
            <button className={ghost} onClick={() => void undoMove()}>Undo</button>
          </p>
        )}
        {openShown.length > 0 && (
          <ul className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06]`}>
            {openShown.map(row)}
          </ul>
        )}
        {openShown.length === 0 && doneShown.length > 0 && (
          <p className="task-count px-1">All caught up. Nothing open here.</p>
        )}
        {doneShown.length > 0 && (
          <details className="mt-4">
            <summary className="task-count cursor-pointer px-1 py-2">
              Completed ({doneShown.length})
            </summary>
            <ul className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06]`}>
              {doneShown.map(row)}
            </ul>
            <div className="mt-3 flex justify-end">
              <HoldToConfirm
                duration={900}
                confirmLabel="Clearing…"
                onConfirm={() => {
                  setEditing((cur) =>
                    cur?.done && (active === ALL || cur.kind === active) ? null : cur,
                  );
                  return active === ALL
                    ? run("DELETE FROM tasks WHERE done = 1", [])
                    : run("DELETE FROM tasks WHERE done = 1 AND kind = $1", [active]);
                }}
              >
                Clear completed
              </HoldToConfirm>
            </div>
          </details>
        )}
        {tasks !== undefined && shown.length === 0 && !error && (
          <div className={`${card} task-empty`}>
            <div className="empty-icon">
              <Icon name="tasks" size={24} />
            </div>
            <h3>
              {active === ALL ? "A fresh page." : "Room for something new."}
            </h3>
            <p>
              {active === ALL
                ? "Start with one small thing. Add a task above and take it from there."
                : `No ${active} tasks yet. Add one above when you’re ready.`}
            </p>
          </div>
        )}
      </div>
      <aside className="task-aside">
        <div className={`${card} focus-panel`}>
          <p className="eyebrow">AT A GLANCE</p>
          <div className="focus-number">{unavailable || tasks === undefined ? "—" : open.length}</div>
          <p className="focus-label">
            {unavailable ? "Tasks unavailable" : "tasks to make room for"}
          </p>
          <div className="focus-stats">
            <div>
              <strong>{unavailable || tasks === undefined ? "—" : dueToday}</strong>
              <span>Due today</span>
            </div>
            <div>
              <strong>{unavailable || tasks === undefined ? "—" : overdue}</strong>
              <span>Overdue</span>
            </div>
          </div>
          {!unavailable && tasks !== undefined && (
            <div className="focus-progress">
              <ProgressBar
                value={completed}
                max={allTasks.length || 1}
                label={`${completed} of ${allTasks.length} complete`}
                completeLabel="All done"
              />
            </div>
          )}
        </div>
      </aside>
    </section>
  );
}
