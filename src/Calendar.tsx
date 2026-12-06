import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { isValidIsoDate, localDate, readWorkspaceData, toggleTask, writeWorkspaceData, type Task } from "./db";
import { card, check, field, ghost, useToday } from "./ui";
import { SegmentedControl } from "./components/interior/segmented-control";

import { readWorkspacePreferences } from "./workspacePreferences";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const iso = localDate;

// 6x7 grid of dates covering the month.
function monthGrid(year: number, month: number, firstDay: number) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - ((first.getDay() + 7 - firstDay) % 7));
  return Array.from(
    { length: 42 },
    (_, i) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
}

export function Calendar() {
  const [firstDay] = useState(() => readWorkspacePreferences().sundayFirst ? 0 : 1);
  const now = useToday();
  const [cursor, setCursor] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [selected, setSelected] = useState(now);
  const [view, setView] = useState("month");
  const [tasks, setTasks] = useState<Task[]>();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [dropDay, setDropDay] = useState<string | null>(null); // day under a dragged task
  const submitting = useRef(false);
  const loadVersion = useRef(0);

  async function reload() {
    const version = ++loadVersion.current;
    try {
      const rows = await readWorkspaceData<Task[]>(
        "SELECT * FROM tasks WHERE due IS NOT NULL ORDER BY done, id",
      );
      if (version === loadVersion.current) setTasks(rows);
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
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const submittedTitle = title;
    const t = submittedTitle.trim();
    if (!t || !isValidIsoDate(selected)) return;
    submitting.current = true;
    setSaving(true);
    try {
      const saved = await run("INSERT INTO tasks (title, kind, due) VALUES ($1, $2, $3)", [
        t,
        kind.trim(),
        selected,
      ]);
      if (!saved) return;
      setTitle((cur) => (cur === submittedTitle ? "" : cur));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const byDay = new Map<string, Task[]>();
  for (const t of tasks ?? []) {
    if (!t.due) continue;
    const day = byDay.get(t.due);
    if (day) day.push(t);
    else byDay.set(t.due, [t]);
  }
  const month = cursor.getMonth();
  const week = view === "week";
  const selectedDate = new Date(selected + "T00:00");
  const weekOffset = (selectedDate.getDay() + 7 - firstDay) % 7;
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() - weekOffset + i));
  const weekLabel = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const shiftWeek = (n: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + 7 * n);
    return iso(next);
  };
  const shift = (n: number) => {
    if (week) {
      const key = shiftWeek(n);
      if (!isValidIsoDate(key)) return;
      const d = new Date(key + "T00:00");
      setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
      setSelected(key);
      return;
    }
    const next = new Date(cursor.getFullYear(), month + n, 1);
    if (!isValidIsoDate(iso(next))) return;
    setCursor(next);
    setSelected(iso(next));
  };
  const dayTasks = byDay.get(selected) ?? [];

  const DRAG_TYPE = "application/x-task-id";
  const dragSource = (t: Task) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.stopPropagation();
      e.dataTransfer.setData(DRAG_TYPE, String(t.id));
      e.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => setDropDay(null),
  });
  const dropTarget = (key: string) => ({
    "data-drop": dropDay === key || undefined,
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (dropDay !== key) setDropDay(key);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropDay(d => (d === key ? null : d));
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setDropDay(null);
      const t = tasks?.find(x => x.id === Number(e.dataTransfer.getData(DRAG_TYPE)));
      if (!t || t.due === key || !isValidIsoDate(key)) return;
      void run("UPDATE tasks SET due = $1, repeat_day = NULL WHERE id = $2", [key, t.id]).then(ok => ok && setSelected(key));
    },
  });

  return (
    <section className="grid gap-5 min-[1150px]:grid-cols-[minmax(0,1fr)_17rem]">
      <div className={`${card} calendar-panel min-w-0`}>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <button
            onClick={() => shift(-1)}
            disabled={week ? !isValidIsoDate(shiftWeek(-1)) : cursor.getFullYear() === 1900 && month === 0}
            aria-label={week ? "Previous week" : "Previous month"}
            className={`${ghost} month-step`}
          >
            ‹
          </button>
          <h2 className="calendar-month">
            {week ? `${weekLabel(days[0])} – ${weekLabel(days[6])}` : cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
          </h2>
          <button
            onClick={() => shift(1)}
            disabled={week ? !isValidIsoDate(shiftWeek(1)) : cursor.getFullYear() === 9999 && month === 11}
            aria-label={week ? "Next week" : "Next month"}
            className={`${ghost} month-step`}
          >
            ›
          </button>
          <button
            onClick={() => {
              const d = new Date();
              setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
              setSelected(iso(d));
            }}
            className={`${ghost} ml-auto border border-stone-200 dark:border-white/15`}
          >
            Today
          </button>
          <SegmentedControl
            label="Calendar view"
            options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }]}
            value={view}
            onValueChange={setView}
          />
        </div>
        {week ? (
          <ol className="divide-y divide-stone-200 dark:divide-white/15">
            {days.filter((d) => isValidIsoDate(iso(d))).map((d) => {
              const key = iso(d);
              const items = byDay.get(key) ?? [];
              return (
                <li key={key} {...dropTarget(key)} className="calendar-drop grid gap-1 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <button
                    className={`${ghost} justify-self-start aria-pressed:font-bold aria-pressed:underline`}
                    aria-pressed={key === selected}
                    aria-current={key === now ? "date" : undefined}
                    onClick={() => {
                      setSelected(key);
                      setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
                    }}
                  >
                    {d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                  </button>
                  <ul className="space-y-1 break-words text-sm">
                    {items.map((t) => <li key={t.id} {...dragSource(t)} className={`cursor-grab ${t.done ? "muted line-through" : ""}`}>{t.title}</li>)}
                    {tasks && !items.length && <li className="muted">No tasks</li>}
                  </ul>
                </li>
              );
            })}
          </ol>
        ) : <>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-stone-500">
          {WEEKDAYS.map((_, i) => (
            <div key={i}>{WEEKDAYS[(firstDay + i) % 7]}</div>
          ))}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {monthGrid(cursor.getFullYear(), month, firstDay).map((d) => {
            const key = iso(d);
            const items = byDay.get(key) ?? [];
            return (
              <button
                key={key}
                {...dropTarget(key)}
                disabled={!isValidIsoDate(key)}
                onClick={() => {
                  setSelected(key);
                  if (d.getMonth() !== month)
                    setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
                }}
                aria-describedby={items.length ? `count-${key}` : undefined}
                aria-pressed={key === selected}
                aria-current={key === now ? "date" : undefined}
                aria-label={d.toLocaleDateString(undefined, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
                data-outside={d.getMonth() !== month || undefined}
                className="calendar-day flex flex-col items-start gap-0.5 overflow-hidden rounded-md border p-1.5 text-left text-xs"
              >
                {items.length > 0 && <span id={`count-${key}`} className="sr-only">{items.length} {items.length === 1 ? "task" : "tasks"}</span>}
                <span className="font-medium tabular-nums">{d.getDate()}</span>
                {items.slice(0, 2).map((t) => (
                  <span
                    key={t.id}
                    {...dragSource(t)}
                    className={`w-full cursor-grab truncate ${t.done ? "text-stone-400 line-through" : !t.done && key < now ? "text-red-600" : ""}`}
                  >
                    {t.title}
                  </span>
                ))}
                {items.length > 2 && (
                  <span className="muted">
                    +{items.length - 2} more
                  </span>
                )}
              </button>
            );
          })}
        </div>
        </>}
      </div>

      <aside className={`${card} h-fit space-y-4 p-5`}>
        <h3 className="calendar-agenda-date">
          {selectedDate.toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </h3>
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add task this day…"
            aria-label="Task title"
            className={`${field} w-full min-w-0`}
          />
          <input
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            placeholder="List"
            aria-label="List"
            list="calendar-lists"
            className={`${field} w-24`}
          />
          <datalist id="calendar-lists">
            {[...new Set([...(tasks ?? []).map((t) => t.kind).filter(Boolean), "study", "coding"])].map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <button
            className={`${ghost} ml-auto border border-stone-200 dark:border-white/15`}
            type="submit"
            disabled={saving}
          >
            + Add task
          </button>
        </form>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <ul className="space-y-1">
          {dayTasks.map((t) => (
            <li key={t.id} {...dragSource(t)} className="flex cursor-grab items-center gap-1">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={t.done === 1}
                  onChange={() => run(...toggleTask(t))}
                  className={check}
                />
                <span className={t.done ? "text-stone-400 line-through" : ""}>
                  {t.title}
                </span>
                <span className="ml-auto text-xs text-stone-500">{t.kind}</span>
              </label>
              <button
                className={`${ghost} px-1.5!`}
                title="Move to the next day"
                aria-label={`Move ${t.title} to the next day`}
                onClick={() => {
                  const d = new Date(selected + "T00:00");
                  d.setDate(d.getDate() + 1);
                  run("UPDATE tasks SET due = $1, repeat_day = NULL WHERE id = $2", [iso(d), t.id]);
                }}
              >
                →
              </button>
            </li>
          ))}
        </ul>
        {tasks && !error && dayTasks.length === 0 && (
          <p className="text-sm text-stone-500">
            No tasks due on this day.
          </p>
        )}
      </aside>
    </section>
  );
}
