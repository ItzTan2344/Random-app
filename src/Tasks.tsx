import { useEffect, useState, type FormEvent } from "react";
import { db, dueLabel, today, toggleTask, type Task } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ProgressBar } from "./components/interior/progress-bar";
import { card, check, chip, field, ghost, primary } from "./ui";
import { Icon } from "./components/Icon";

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

const FILTERS = [
  { value: "all", label: "All" },
  { value: "study", label: "Study" },
  { value: "coding", label: "Coding" },
];

export function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState("all");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Task["kind"]>("study");
  const [due, setDue] = useState("");
  const [repeat, setRepeat] = useState<Task["repeat"]>("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Task | null>(null); // draft of the row being edited

  async function reload() {
    const d = await db();
    setTasks(
      await d.select<Task[]>(
        "SELECT * FROM tasks ORDER BY done, due IS NULL, due, id",
      ),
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
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    const saved = await run(
      "INSERT INTO tasks (title, kind, due, repeat) VALUES ($1, $2, $3, $4)",
      [t, kind, due || (repeat ? today() : null), repeat], // a repeating task needs a date to repeat from
    );
    if (!saved) return;
    setTitle("");
    setDue("");
    setRepeat("");
  }

  const shown =
    filter === "all" ? tasks : tasks.filter((t) => t.kind === filter);
  const openShown = shown.filter((t) => !t.done);
  const doneShown = shown.filter((t) => t.done);
  const now = today();

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const t = editing.title.trim();
    if (!t) return;
    const saved = await run(
      "UPDATE tasks SET title = $1, kind = $2, due = $3, repeat = $4 WHERE id = $5",
      [t, editing.kind, editing.due || (editing.repeat ? today() : null), editing.repeat, editing.id],
    );
    if (saved) setEditing(null);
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
            value={editing.title}
            onChange={(e) => setEditing({ ...editing, title: e.target.value })}
            aria-label="Task title"
            className={`${field} min-w-40 flex-1`}
          />
          <select
            value={editing.kind}
            onChange={(e) =>
              setEditing({ ...editing, kind: e.target.value as Task["kind"] })
            }
            aria-label="Kind"
            className={field}
          >
            <option value="study">Study</option>
            <option value="coding">Coding</option>
          </select>
          <input
            type="date"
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
        <span className={chip}>{t.kind}</span>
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
        <button
          className={ghost}
          onClick={() => setEditing(t)}
          aria-label={`Edit ${t.title}`}
        >
          Edit
        </button>
        <HoldToConfirm
          duration={700}
          confirmLabel="Deleted"
          onConfirm={() => run("DELETE FROM tasks WHERE id = $1", [t.id])}
        >
          Delete
        </HoldToConfirm>
      </li>
    );
  const unavailable = error.startsWith("Database unavailable");
  const open = tasks.filter((t) => !t.done);
  const completed = tasks.length - open.length;
  const dueToday = open.filter((t) => t.due === now).length;
  const overdue = open.filter((t) => t.due && t.due < now).length;

  return (
    <section className="task-layout">
      <div className="task-main">
        <div className={`${card} capture-panel`}>
          <div className="panel-heading">
            <div>
              <h2 className="section-title">What’s on your mind?</h2>
              <p className="section-subtitle">
                Get it out of your head and into your day.
              </p>
            </div>
            <Icon name="plus" size={19} />
          </div>
          <form onSubmit={add} className="capture-form">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="New task…"
              autoFocus
              aria-label="Task title"
              className={`${field} task-title min-w-0 w-full`}
            />
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as Task["kind"])}
              aria-label="Kind"
              className={field}
            >
              <option value="study">Study</option>
              <option value="coding">Coding</option>
            </select>
            <input
              type="date"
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
            <button className={primary}>
              <Icon name="plus" size={15} /> Add task
            </button>
          </form>
        </div>
        <div className="task-toolbar">
          <SegmentedControl
            label="Filter tasks"
            options={FILTERS}
            value={filter}
            onValueChange={setFilter}
            className="interior-tabs w-full max-w-64"
          />
          <span className="task-count">
            {openShown.length} open
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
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
                confirmLabel="Cleared"
                onConfirm={() =>
                  filter === "all"
                    ? run("DELETE FROM tasks WHERE done = 1", [])
                    : run("DELETE FROM tasks WHERE done = 1 AND kind = $1", [filter])
                }
              >
                Clear completed
              </HoldToConfirm>
            </div>
          </details>
        )}
        {shown.length === 0 && !error && (
          <div className={`${card} task-empty`}>
            <div className="empty-icon">
              <Icon name="tasks" size={24} />
            </div>
            <h3>
              {filter === "all" ? "A fresh page." : "Room for something new."}
            </h3>
            <p>
              {filter === "all"
                ? "Start with one small thing. Add a task above and take it from there."
                : `No ${filter} tasks yet. Add one above when you’re ready.`}
            </p>
          </div>
        )}
      </div>
      <aside className="task-aside">
        <div className={`${card} focus-panel`}>
          <p className="eyebrow">AT A GLANCE</p>
          <div className="focus-number">{unavailable ? "—" : open.length}</div>
          <p className="focus-label">
            {unavailable ? "Tasks unavailable" : "tasks to make room for"}
          </p>
          <div className="focus-stats">
            <div>
              <strong>{unavailable ? "—" : dueToday}</strong>
              <span>Due today</span>
            </div>
            <div>
              <strong>{unavailable ? "—" : overdue}</strong>
              <span>Overdue</span>
            </div>
          </div>
          {!unavailable && (
            <div className="focus-progress">
              <ProgressBar
                value={completed}
                max={tasks.length || 1}
                label={`${completed} of ${tasks.length} complete`}
                completeLabel="All done"
              />
            </div>
          )}
        </div>
        <div className="quiet-note">
          <h3>Small steps count.</h3>
          <p>
            A study session. A few lines of code. You don’t have to do it all at
            once.
          </p>
        </div>
      </aside>
    </section>
  );
}
