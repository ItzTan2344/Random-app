import { isValidIsoDate, today, type Task } from "./db";

export type ParsedTask = {
  title: string;
  kind: string | null;
  due: string | null;
  repeat: Task["repeat"] | null;
  hasParsedTokens: boolean;
};

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

function addDays(iso: string, days: number): string | null {
  if (!isValidIsoDate(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const out = `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  return isValidIsoDate(out) ? out : null;
}

function dayOfWeek(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function nextWeekday(iso: string, targetDow: number): string | null {
  const cur = dayOfWeek(iso);
  const delta = ((targetDow - cur + 7) % 7) || 7;
  return addDays(iso, delta);
}

/**
 * Parse natural-language tokens out of a quick-add task input:
 * - `#list` (e.g. `#coding`, `#home-errands`)
 * - Repeat: `daily`, `every day`, `weekly`, `every week`, `monthly`, `every month`
 * - Due date: `today`, `tomorrow`/`tmr`, `next week`, `in N days`/`in Nd`,
 *   weekday names (`mon`..`sun`, optionally prefixed by `next`), or `YYYY-MM-DD`.
 */
export function parseTaskInput(raw: string, now = today()): ParsedTask {
  let working = raw;
  let kind: string | null = null;
  let due: string | null = null;
  let repeat: Task["repeat"] | null = null;

  // 1. Extract first #list tag (preceded by start of string or whitespace so C# is preserved)
  working = working.replace(/(^|\s)#([A-Za-z0-9][A-Za-z0-9_-]*)(?=\s|$)/, (match, lead: string, tag: string) => {
    if (kind !== null) return match;
    kind = tag;
    return lead;
  });

  // 2. Extract repeat keyword
  const repeatPatterns: [RegExp, Task["repeat"]][] = [
    [/(^|\s)(?:every\s+day|daily)(?=\s|$)/i, "daily"],
    [/(^|\s)(?:every\s+week|weekly)(?=\s|$)/i, "weekly"],
    [/(^|\s)(?:every\s+month|monthly)(?=\s|$)/i, "monthly"],
  ];
  for (const [re, value] of repeatPatterns) {
    if (repeat !== null) break;
    working = working.replace(re, (_, lead: string) => {
      repeat = value;
      return lead;
    });
  }

  // 3. Extract due date token
  const tryDate = (re: RegExp, resolve: (m: RegExpExecArray) => string | null) => {
    if (due !== null) return;
    const match = re.exec(working);
    if (!match) return;
    const resolved = resolve(match);
    if (!resolved) return;
    due = resolved;
    const lead = match[1] ?? "";
    working = working.slice(0, match.index) + lead + working.slice(match.index + match[0].length);
  };

  tryDate(/(^|\s)(\d{4}-\d{2}-\d{2})(?=\s|$)/, (m) => (isValidIsoDate(m[2]) ? m[2] : null));
  tryDate(/(^|\s)in\s+(\d{1,3})\s*(?:days?|d)(?=\s|$)/i, (m) => {
    const n = Number(m[2]);
    return n >= 1 && n <= 365 ? addDays(now, n) : null;
  });
  tryDate(/(^|\s)next\s+week(?=\s|$)/i, () => addDays(now, 7));
  tryDate(/(^|\s)(?:today|tod)(?=\s|$)/i, () => now);
  tryDate(/(^|\s)(?:tomorrow|tmr|tom)(?=\s|$)/i, () => addDays(now, 1));
  tryDate(
    /(^|\s)(?:next\s+)?(sun(?:day)?|mon(?:day)?|tues?(?:day)?|wed(?:nesday)?|thurs?(?:day)?|fri(?:day)?|sat(?:urday)?)(?=\s|$)/i,
    (m) => {
      const dow = WEEKDAYS[m[2].toLowerCase()];
      return dow === undefined ? null : nextWeekday(now, dow);
    },
  );

  const cleaned = working.replace(/\s+/g, " ").trim();
  const hasParsedTokens = kind !== null || due !== null || repeat !== null;

  // Never collapse the entire input into an empty title; if nothing remains, treat as plain text.
  if (!cleaned) {
    return { title: raw.trim(), kind: null, due: null, repeat: null, hasParsedTokens: false };
  }

  return { title: cleaned, kind, due, repeat, hasParsedTokens };
}
