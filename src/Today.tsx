import { useEffect, useState } from "react";
import { dueLabel, getKv, localDate, readWorkspaceData, toggleTask, writeWorkspaceData, type Task } from "./db";
import { readFocusTarget, setFocusTarget, startFocusOn, subscribeFocus } from "./focusTarget";
import { readDailyLog } from "./FocusTimer";
import { focusStreak, lastWeek, readFocusHistory } from "./focusHistory";
import { dueCards, extractCards, parseReviewState } from "./flashcards";
import { loadRecurring, pendingFor } from "./recurring";
import { card, check, chip, ghost, remember, useToday } from "./ui";
import { Icon } from "./components/Icon";

type Go = (section: "tasks" | "money" | "whiteboard") => void;
type Extras = { cards: number | null; bills: number | null; spent: number | null };

const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// One screen for the day: what's due, plus what's waiting in the other workspaces.
export function Today({ onGo }: { onGo: Go }) {
  const now = useToday();
  const [y, m, d] = now.split("-").map(Number);
  const tomorrow = localDate(new Date(y, m - 1, d + 1));
  const [tasks, setTasks] = useState<Task[]>();
  const [error, setError] = useState("");
  const [extras, setExtras] = useState<Extras>({ cards: null, bills: null, spent: null });
  const [focusOn, setFocusOn] = useState(() => readFocusTarget()?.id ?? null);
  const [focusLog, setFocusLog] = useState(() => readDailyLog(now));
  const [moved, setMoved] = useState<{ id: number; due: string; to: string }[] | null>(null); // last move to tomorrow, for Undo

  async function reload() {
    try {
      setTasks(await readWorkspaceData<Task[]>("SELECT * FROM tasks WHERE done = 0 AND due IS NOT NULL AND due <= $1 ORDER BY due, id", [tomorrow]));
      setError("");
    } catch (e) {
      setError(`Database unavailable (run inside the desktop app): ${e}`);
    }
  }

  useEffect(() => {
    void reload();
    // Each source is optional on this page: one failing leaves its card blank, not the page.
    const month = now.slice(0, 7);
    void (async () => {
      const [notes, review, bills, spent] = await Promise.allSettled([
        getKv("nerd_room_notes_v1"),
        getKv("nerd_review_v1"),
        loadRecurring(),
        readWorkspaceData<{ total: number | null }[]>("SELECT SUM(amount) AS total FROM transactions WHERE kind = 'expense' AND date LIKE $1", [`${month}-%`]),
      ]);
      let cards: number | null = null;
      try {
        if (notes.status === "fulfilled" && review.status === "fulfilled") {
          const list = notes.value ? JSON.parse(notes.value) : [];
          cards = dueCards(extractCards(Array.isArray(list) ? list : []), parseReviewState(review.value), now).length;
        }
      } catch {
        cards = null;
      }
      setExtras({
        cards,
        bills: bills.status === "fulfilled" ? pendingFor(bills.value, month).length : null,
        spent: spent.status === "fulfilled" ? Number(spent.value[0]?.total ?? 0) : null,
      });
    })();
    setFocusLog(readDailyLog(now));
    return subscribeFocus((e) => {
      if (e === "target") setFocusOn(readFocusTarget()?.id ?? null);
      if (e === "tasks") {
        setFocusLog(readDailyLog(now));
        void reload();
      }
    });
  }, [now]);

  async function toggle(t: Task) {
    try {
      await writeWorkspaceData(...toggleTask(t, now));
      if (focusOn === t.id && !t.repeat) setFocusTarget(null); // a repeating task stays open on its next date
      await reload();
    } catch (e) {
      setError(`Could not save: ${e}`);
    }
  }

  // Same shape as Tasks' "Move all to today": one UPDATE, and Undo skips rows edited since.
  async function moveToTomorrow(list: Task[]) {
    const prev = list.map((t) => ({ id: t.id, due: t.due!, to: tomorrow }));
    const ids = prev.map((_, i) => `$${i + 2}`).join(", ");
    try {
      await writeWorkspaceData(`UPDATE tasks SET due = $1 WHERE done = 0 AND id IN (${ids})`, [tomorrow, ...prev.map((t) => t.id)]);
      setMoved(prev);
      await reload();
    } catch (e) {
      setError(`Could not save: ${e}`);
    }
  }

  async function undoMove() {
    if (!moved) return;
    const cases = moved.map((_, i) => `WHEN $${i * 2 + 2} THEN $${i * 2 + 3}`).join(" ");
    const ids = moved.map((_, i) => `$${i * 2 + 2}`).join(", ");
    try {
      await writeWorkspaceData(`UPDATE tasks SET due = CASE id ${cases} END WHERE due = $1 AND id IN (${ids})`, [moved[0].to, ...moved.flatMap((t) => [t.id, t.due])]);
      setMoved(null);
      await reload();
    } catch (e) {
      setError(`Could not save: ${e}`);
    }
  }

  const history = readFocusHistory();
  // Sessions logged before the history existed still count for today.
  if (focusLog.minutes > (history[now] ?? 0)) history[now] = focusLog.minutes;
  const streak = focusStreak(history, now);
  const week = lastWeek(history, now);
  const weekMax = Math.max(...week.map((w) => w.minutes), 1);
  const dueNow = tasks?.filter((t) => t.due! <= now) ?? [];
  const later = tasks?.filter((t) => t.due === tomorrow) ?? [];
  const overdue = dueNow.filter((t) => t.due! < now).length;
  const summary = tasks === undefined
    ? "Loading your day…"
    : dueNow.length === 0
      ? "Nothing is due today."
      : `${plural(dueNow.length, "task")} for today${overdue ? `, ${overdue} carried over` : ""}.`;

  return (
    <section className="task-layout today">
      <div className="task-main">
        <div className="today-hello">
          <h2>{greeting(new Date().getHours())}.</h2>
          <p>{summary}</p>
        </div>
        {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
        {dueNow.length > 0 && (
          <ul className={`${card} task-list`} aria-label="Due today">
            {dueNow.map((t) => (
              <li key={t.id} className="task-row flex items-center gap-3 text-[13px]">
                <label className="flex min-w-0 flex-1 items-center gap-3">
                  <input type="checkbox" checked={false} onChange={() => void toggle(t)} className={check} />
                  <span className="break-words">{t.title}</span>
                </label>
                {t.kind && <span className={chip}>{t.kind}</span>}
                <span title={t.due!} className={`text-[12px] tabular-nums ${t.due! < now ? "text-red-600" : "text-stone-500"}`}>
                  {dueLabel(t.due!, now)}
                </span>
                <button className={ghost} onClick={() => void moveToTomorrow([t])} aria-label={`Move ${t.title} to tomorrow`}>
                  Tomorrow
                </button>
                {focusOn === t.id ? (
                  <span className="text-[12px] text-[var(--accent)]">In focus</span>
                ) : (
                  <button className={ghost} onClick={() => startFocusOn({ id: t.id, title: t.title })} aria-label={`Focus on ${t.title}`}>
                    Focus
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {tasks !== undefined && dueNow.length === 0 && !error && (
          <div className={`${card} task-empty`}>
            <div className="empty-icon">
              <Icon name="today" size={24} />
            </div>
            <h3>A clear day.</h3>
            <p>Pull something forward from Tasks, or enjoy the space.</p>
          </div>
        )}
        {moved && (
          <p role="status" className="today-later flex items-center gap-2">
            Moved {plural(moved.length, "task")} to tomorrow.
            <button className={ghost} onClick={() => void undoMove()}>Undo</button>
          </p>
        )}
        <p className="today-later">
          {later.length > 0 && <>Tomorrow: {later.map((t) => t.title).join(", ")}. </>}
          {dueNow.length > 1 && (
            <button className={ghost} onClick={() => void moveToTomorrow(dueNow)}>
              Move all {dueNow.length} to tomorrow
            </button>
          )}
          <button className={ghost} onClick={() => onGo("tasks")}>All tasks</button>
        </p>
      </div>
      <aside className="task-aside today-aside" aria-label="Waiting elsewhere">
        <div className={`${card} today-tile`}>
          <p className="eyebrow">FOCUS</p>
          <strong>{focusLog.minutes}m</strong>
          <span>{focusLog.count ? `${plural(focusLog.count, "session")} today` : "No sessions yet today"}</span>
          <div
            className="today-week"
            role="img"
            aria-label={`Focus minutes, last 7 days: ${week.map((w) => w.minutes).join(", ")}`}
          >
            {week.map((w) => (
              <span
                key={w.day}
                title={`${dueLabel(w.day, now)}: ${w.minutes}m`}
                className={w.day === now ? "is-today" : undefined}
                style={{ height: `${Math.max(8, (w.minutes / weekMax) * 100)}%`, opacity: w.minutes ? 1 : 0.35 }}
              />
            ))}
          </div>
          <span>
            {streak === 0
              ? "Focus today to start a streak"
              : !history[now]
                ? `${streak}-day streak · focus today to keep it`
                : streak === 1
                  ? "Day one of a streak"
                  : `${streak}-day streak`}
          </span>
        </div>
        <div className={`${card} today-tile`}>
          <p className="eyebrow">FLASHCARDS</p>
          <strong>{extras.cards ?? "—"}</strong>
          <span>{extras.cards === null ? "Unavailable" : "due for review"}</span>
          {!!extras.cards && (
            <button className={ghost} onClick={() => { remember("nerd_view", "review"); onGo("whiteboard"); }}>
              Review now
            </button>
          )}
        </div>
        <div className={`${card} today-tile`}>
          <p className="eyebrow">MONEY</p>
          <strong>{extras.spent === null ? "—" : extras.spent.toLocaleString()}</strong>
          <span>spent this month</span>
          {!!extras.bills && (
            <button className={ghost} onClick={() => onGo("money")}>
              {plural(extras.bills, "repeating entry", "repeating entries")} to post
            </button>
          )}
        </div>
      </aside>
    </section>
  );
}
