import { useEffect, useState, type FormEvent } from "react";
import { db, today, type Task } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { ProgressBar } from "./components/interior/progress-bar";
import { card, check, chip, field, primary } from "./ui";
import { Icon } from "./components/Icon";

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
  const [error, setError] = useState("");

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
    const saved = await run("INSERT INTO tasks (title, kind, due) VALUES ($1, $2, $3)", [
      t,
      kind,
      due || null,
    ]);
    if (!saved) return;
    setTitle("");
    setDue("");
  }

  const shown =
    filter === "all" ? tasks : tasks.filter((t) => t.kind === filter);
  const now = today();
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
            {shown.length} {shown.length === 1 ? "task" : "tasks"}
          </span>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}

        <ul
          className={`${card} divide-y divide-stone-100 dark:divide-white/[0.06] ${shown.length ? "" : "hidden"}`}
        >
          {shown.map((t) => (
            <li
              key={t.id}
              className="task-row flex items-center gap-3 text-[13px]"
            >
              <label className="flex min-w-0 flex-1 items-center gap-3">
                <input
                  type="checkbox"
                  checked={t.done === 1}
                  onChange={() =>
                    run("UPDATE tasks SET done = $1 WHERE id = $2", [
                      t.done ? 0 : 1,
                      t.id,
                    ])
                  }
                  className={check}
                />
                <span
                  className={`break-words ${t.done ? "text-stone-400 line-through" : ""}`}
                >
                  {t.title}
                </span>
              </label>
              <span className={chip}>{t.kind}</span>
              {t.due && (
                <span
                  className={`font-mono text-[12px] tabular-nums ${!t.done && t.due < now ? "text-red-600" : "text-stone-500"}`}
                >
                  {t.due}
                </span>
              )}
              <HoldToConfirm
                duration={700}
                confirmLabel="Deleted"
                onConfirm={() => run("DELETE FROM tasks WHERE id = $1", [t.id])}
              >
                Delete
              </HoldToConfirm>
            </li>
          ))}
        </ul>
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
