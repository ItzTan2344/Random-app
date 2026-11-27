import Database from "@tauri-apps/plugin-sql";

export type Task = {
  id: number;
  title: string;
  kind: string; // free-form list name, "" for none
  due: string | null; // YYYY-MM-DD, local date
  done: 0 | 1;
  created_at: string;
  repeat: "" | "daily" | "weekly" | "monthly";
  repeat_day?: number | null; // requested day of the month before clamping
};

// ponytail: CREATE IF NOT EXISTS plus the idempotent ALTERs in db(); switch to PRAGMA user_version migrations if changes stop being simple added columns.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  due TEXT,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  amount INTEGER NOT NULL CHECK (amount > 0),
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense')),
  category TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

export type Txn = {
  id: number;
  amount: number; // whole currency units
  kind: "income" | "expense";
  category: string;
  note: string;
  date: string; // YYYY-MM-DD
};

export const localDate = (d: Date) => `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => localDate(new Date()); // YYYY-MM-DD
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParts(s: string) {
  if (!ISO_DATE_RE.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1) return null;
  const probe = new Date(0);
  probe.setUTCFullYear(y, m - 1, d);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() + 1 !== m || probe.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function isValidIsoDate(s: string) {
  const p = parseDateParts(s);
  return p !== null && p.y >= 1900 && p.y <= 9999;
}

const toUtcDay = (y: number, m: number, d: number) => {
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, m - 1, d);
  return Math.floor(dt.getTime() / 86_400_000);
};

const fromUtcDay = (day: number) => {
  const dt = new Date(day * 86_400_000);
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
};

const addMonths = (y: number, m: number, offset: number, targetDay: number) => {
  const total = y * 12 + (m - 1) + offset;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const maxD = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return { y: ny, m: nm, d: Math.min(targetDay, maxD) };
};

// "Today" / "Tomorrow" / "Yesterday", otherwise a short date (year only when it differs).
export function dueLabel(due: string, now = today()) {
  const dp = parseDateParts(due);
  const np = parseDateParts(now);
  if (!dp || !np) return due;
  const days = Math.round((Date.UTC(dp.y, dp.m - 1, dp.d) - Date.UTC(np.y, np.m - 1, np.d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  const date = new Date(2000, 0, 1);
  date.setFullYear(dp.y, dp.m - 1, dp.d);
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: dp.y === np.y ? undefined : "numeric",
  });
}

// Next occurrence of a repeating task: steps from its due date until it lands after today.
export function nextDue(due: string | null, repeat: Task["repeat"], now = today(), repeatDay?: number) {
  const np = parseDateParts(now) ?? parseDateParts(today())!;
  const bp = (due ? parseDateParts(due) : null) ?? np;
  const nowDay = toUtcDay(np.y, np.m, np.d);
  const baseDay = toUtcDay(bp.y, bp.m, bp.d);
  if (repeat === "monthly") {
    const day = Number.isInteger(repeatDay) && repeatDay! >= 1 ? Math.min(31, repeatDay!) : bp.d;
    const offset = baseDay > nowDay ? 1 : Math.max(1, (np.y - bp.y) * 12 + (np.m - bp.m));
    let next = addMonths(bp.y, bp.m, offset, day);
    if (toUtcDay(next.y, next.m, next.d) <= nowDay) {
      next = addMonths(bp.y, bp.m, offset + 1, day);
    }
    return `${String(next.y).padStart(4, "0")}-${String(next.m).padStart(2, "0")}-${String(next.d).padStart(2, "0")}`;
  }
  if (repeat === "weekly") {
    const steps = baseDay > nowDay ? 1 : Math.floor((nowDay - baseDay) / 7) + 1;
    return fromUtcDay(baseDay + steps * 7);
  }
  return fromUtcDay(baseDay > nowDay ? baseDay + 1 : nowDay + 1);
}

// Checking off a repeating task moves it to its next date instead of completing it.
export function toggleTask(t: Task, now = today()): [string, unknown[]] {
  if (!t.done && t.repeat) {
    const repeatDay = t.repeat === "monthly" ? t.repeat_day ?? Number((t.due ?? now).split("-")[2]) : null;
    return ["UPDATE tasks SET due = $1, repeat_day = $2 WHERE id = $3", [nextDue(t.due, t.repeat, now, repeatDay ?? undefined), repeatDay, t.id]];
  }
  return ["UPDATE tasks SET done = $1 WHERE id = $2", [t.done ? 0 : 1, t.id]];
}

let conn: Promise<Database> | undefined;

// Lives in the app data folder (%APPDATA%\dev.prototype.app\app.db). Throws outside the Tauri window.
export function db() {
  conn ??= Database.load("sqlite:app.db").then(async (d) => {
    for (const stmt of SCHEMA.split(";").filter((x) => x.trim())) await d.execute(stmt);
    await d.execute("DELETE FROM kv WHERE key = $1", ["anthropic_api_key"]);
    // Added after the first release; existing databases already have it on later starts.
    for (const column of ["repeat TEXT NOT NULL DEFAULT ''", "repeat_day INTEGER"]) {
      await d.execute(`ALTER TABLE tasks ADD COLUMN ${column}`).catch((e) => {
        if (!/duplicate column/i.test(String(e))) throw e;
      });
    }
    // Lists used to be limited to study/coding by a CHECK. SQLite can't drop a CHECK, so rebuild the table once,
    // after taking a backup copy next to the database.
    const [table] = await d.select<{ sql: string }[]>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'");
    if (table?.sql?.includes("CHECK (kind IN")) {
      const [main] = (await d.select<{ name: string; file: string }[]>("PRAGMA database_list")).filter((f) => f.name === "main");
      if (main?.file) await d.execute("VACUUM INTO $1", [`${main.file}.before-lists-${Date.now()}-${crypto.randomUUID()}.db`]);
      try {
        await d.execute(`BEGIN IMMEDIATE;
          DROP TABLE IF EXISTS tasks_new;
          CREATE TABLE tasks_new (
            id INTEGER PRIMARY KEY,
            title TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT '',
            due TEXT,
            done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            repeat TEXT NOT NULL DEFAULT '',
            repeat_day INTEGER
          );
          INSERT INTO tasks_new (id, title, kind, due, done, created_at, repeat, repeat_day)
            SELECT id, title, kind, due, done, created_at, repeat, repeat_day FROM tasks;
          DROP TABLE tasks;
          ALTER TABLE tasks_new RENAME TO tasks;
          COMMIT;`);
      } catch (err) {
        await d.execute("ROLLBACK").catch(() => {});
        throw err;
      }
    }
    return d;
  }).catch((error) => { conn = undefined; throw error; });
  return conn;
}

// Key/value writes are serialized, including across component remounts.
let writes: Promise<unknown> = Promise.resolve();
type KvDraft = { id: symbol; value: string };
const pending = new Map<string, KvDraft>();

async function writeKv(d: Database, key: string, draft: KvDraft) {
  await d.execute(
    "INSERT INTO kv (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, draft.value],
  );
  if (pending.get(key) === draft) pending.delete(key);
}

export async function getKv(key: string) {
  await writes.catch(() => {});
  // Retry a failed draft before a remounted view can report it as saved.
  const draft = pending.get(key);
  if (draft) await queueKvWrite(key, draft.id);
  const rows = await (await db()).select<{ value: string }[]>("SELECT value FROM kv WHERE key = $1", [key]);
  return rows[0]?.value ?? "";
}

export function setKv(key: string, value: string) {
  const id = Symbol();
  pending.set(key, { id, value });
  return queueKvWrite(key, id);
}

function queueKvWrite(key: string, id: symbol) {
  const write = writes.catch(() => {}).then(async () => {
    const d = await db();
    const draft = pending.get(key);
    if (draft?.id === id) await writeKv(d, key, draft);
  });
  writes = write;
  return write;
}

// SQLite creates a consistent snapshot, including committed WAL contents.
// A unique destination avoids overwriting any previous recovery copy.
export function backupDatabase() {
  const backup = writes.catch(() => {}).then(async () => {
    const d = await db();
    for (const [key, draft] of [...pending]) await writeKv(d, key, draft);
    const files = await d.select<{ name: string; file: string }[]>("PRAGMA database_list");
    const file = files.find(f => f.name === "main")?.file;
    if (!file) throw new Error("Database path unavailable");
    const destination = `${file}.backup-${Date.now()}-${crypto.randomUUID()}.db`;
    await d.execute("VACUUM INTO $1", [destination]);
    return destination;
  });
  writes = backup;
  return backup;
}
