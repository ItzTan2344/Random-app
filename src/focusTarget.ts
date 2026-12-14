// The task the sidebar focus timer is working on, shared between Tasks and FocusTimer.
export type FocusTarget = { id: number; title: string };

const TARGET_KEY = "prototype.focusTarget.v1";
const MINUTES_KEY = "prototype.taskFocusMinutes.v1";
type Event = "target" | "start" | "tasks";
const listeners = new Set<(e: Event) => void>();
const emit = (e: Event) => { for (const fn of listeners) fn(e); };

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the in-memory session still works.
  }
}

export function readFocusTarget(): FocusTarget | null {
  const t = read<Partial<FocusTarget> | null>(TARGET_KEY, null);
  return t && Number.isInteger(t.id) && typeof t.title === "string" ? { id: t.id!, title: t.title } : null;
}

export function setFocusTarget(target: FocusTarget | null) {
  if (target) write(TARGET_KEY, target);
  else try { localStorage.removeItem(TARGET_KEY); } catch { /* ignore */ }
  emit("target");
}

// Tasks asks the timer to start a focus session on this task.
export function startFocusOn(target: FocusTarget) {
  setFocusTarget(target);
  emit("start");
}

export function taskFocusMinutes(): Record<string, number> {
  const m = read<unknown>(MINUTES_KEY, {});
  return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, number>) : {};
}

export function addTaskFocusMinutes(id: number, minutes: number) {
  const all = taskFocusMinutes();
  all[id] = (Number.isFinite(all[id]) ? all[id] : 0) + minutes;
  write(MINUTES_KEY, all);
  emit("tasks");
}

// The timer changed a task in the database (marked it done): open views should reload.
export const notifyTasksChanged = () => emit("tasks");

export function subscribeFocus(listener: (e: Event) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
