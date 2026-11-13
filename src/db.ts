import Database from "@tauri-apps/plugin-sql";

export type Task = {
  id: number;
  title: string;
  kind: "study" | "coding";
  due: string | null; // YYYY-MM-DD, local date
  done: 0 | 1;
  created_at: string;
  repeat: "" | "daily" | "weekly" | "monthly";
};

// ponytail: CREATE IF NOT EXISTS plus the idempotent ALTERs in db(); switch to PRAGMA user_version migrations if changes stop being simple added columns.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('study', 'coding')),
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

export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => localDate(new Date()); // YYYY-MM-DD

// "Today" / "Tomorrow" / "Yesterday", otherwise a short date (year only when it differs).
export function dueLabel(due: string, now = today()) {
  const days = Math.round((Date.parse(due) - Date.parse(now)) / 86_400_000); // both parse as UTC midnight
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return new Date(due + "T00:00").toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: due.slice(0, 4) === now.slice(0, 4) ? undefined : "numeric",
  });
}

// Next occurrence of a repeating task: steps from its due date until it lands after today.
export function nextDue(due: string | null, repeat: Task["repeat"], now = today()) {
  let d = due ?? now;
  do {
    const [y, m, day] = d.split("-").map(Number);
    d = localDate(
      repeat === "monthly"
        ? new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())) // 31st clamps to shorter months
        : new Date(y, m - 1, day + (repeat === "weekly" ? 7 : 1)),
    );
  } while (d <= now);
  return d;
}

// Checking off a repeating task moves it to its next date instead of completing it.
export function toggleTask(t: Task): [string, unknown[]] {
  return !t.done && t.repeat
    ? ["UPDATE tasks SET due = $1 WHERE id = $2", [nextDue(t.due, t.repeat), t.id]]
    : ["UPDATE tasks SET done = $1 WHERE id = $2", [t.done ? 0 : 1, t.id]];
}

let conn: Promise<Database> | undefined;

// Lives in the app data folder (%APPDATA%\dev.prototype.app\app.db). Throws outside the Tauri window.
export function db() {
  conn ??= Database.load("sqlite:app.db").then(async (d) => {
    for (const stmt of SCHEMA.split(";").filter((x) => x.trim())) await d.execute(stmt);
    await d.execute("DELETE FROM kv WHERE key = $1", ["anthropic_api_key"]);
    // Added after the first release; existing databases already have it on later starts.
    await d.execute("ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT ''").catch((e) => {
      if (!/duplicate column/i.test(String(e))) throw e;
    });
    return d;
  }).catch((error) => { conn = undefined; throw error; });
  return conn;
}

// Key/value writes are serialized, including across component remounts.
let writes: Promise<unknown> = Promise.resolve();
const pending = new Map<string, string>();
export async function getKv(key: string) {
  await writes.catch(() => {});
  // Retry a failed draft before a remounted view can report it as saved.
  if (pending.has(key)) await setKv(key, pending.get(key)!);
  const rows = await (await db()).select<{ value: string }[]>("SELECT value FROM kv WHERE key = $1", [key]);
  return rows[0]?.value ?? "";
}

export function setKv(key: string, value: string) {
  pending.set(key, value);
  const write = writes.catch(() => {}).then(async () => (await db()).execute(
    "INSERT INTO kv (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  )).then(result => {
    if (pending.get(key) === value) pending.delete(key);
    return result;
  });
  writes = write;
  return write;
}

// SQLite creates a consistent snapshot, including committed WAL contents.
// A unique destination avoids overwriting any previous recovery copy.
export async function backupDatabase() {
  await writes;
  const d = await db();
  const files = await d.select<{ name: string; file: string }[]>("PRAGMA database_list");
  const file = files.find(f => f.name === "main")?.file;
  if (!file) throw new Error("Database path unavailable");
  const destination = `${file}.backup-${Date.now()}-${crypto.randomUUID()}.db`;
  await d.execute("VACUUM INTO $1", [destination]);
  return destination;
}
