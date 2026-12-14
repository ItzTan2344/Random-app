import { localDate } from "./db";

// Focus minutes per local day, kept for the streak and the week chart on Today.
export type FocusHistory = Record<string, number>;
const KEY = "prototype.focusHistory.v1";
const KEEP_DAYS = 90;

const shift = (day: string, offset: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + offset));
};

export function readFocusHistory(): FocusHistory {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => Number.isInteger(v) && (v as number) > 0)) as FocusHistory;
  } catch {
    return {};
  }
}

// Stores the day's total from the daily focus log, which also covers sessions from before this history existed.
export function setFocusDay(day: string, totalMinutes: number) {
  const history = readFocusHistory();
  history[day] = Math.max(history[day] ?? 0, totalMinutes);
  const oldest = shift(day, -KEEP_DAYS);
  for (const d of Object.keys(history)) if (d < oldest) delete history[d];
  try {
    localStorage.setItem(KEY, JSON.stringify(history));
  } catch {
    // Storage full or blocked: the streak just won't count this session.
  }
}

// Consecutive focus days ending today, or ending yesterday while today is still open.
export function focusStreak(history: FocusHistory, today: string) {
  let day = history[today] ? today : shift(today, -1);
  let streak = 0;
  while (history[day]) {
    streak++;
    day = shift(day, -1);
  }
  return streak;
}

// The last seven days, oldest first.
export const lastWeek = (history: FocusHistory, today: string) =>
  Array.from({ length: 7 }, (_, i) => {
    const day = shift(today, i - 6);
    return { day, minutes: history[day] ?? 0 };
  });
