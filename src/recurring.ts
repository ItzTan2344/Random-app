import { getKv, setKv, type Txn } from "./db";

export type Recurring = {
  id: string;
  kind: Txn["kind"];
  amount: number;
  category: string;
  note: string;
  day: number; // requested day of month, clamped to short months
  start: string; // first YYYY-MM it applies to
  posted: string[]; // YYYY-MM months already turned into transactions
};

const KEY = "money_recurring_v1";

export async function loadRecurring(): Promise<Recurring[]> {
  const raw = await getKv(KEY);
  if (!raw) return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data) || !data.every(r => r && typeof r.id === "string" && Number.isSafeInteger(r.amount) && r.amount > 0
    && (r.kind === "income" || r.kind === "expense") && typeof r.category === "string" && Number.isInteger(r.day)
    && typeof r.start === "string" && Array.isArray(r.posted))) throw new Error("Invalid recurring data");
  return data;
}

// Read-modify-write calls run one at a time so two quick clicks can't drop each other's change.
let chain: Promise<unknown> = Promise.resolve();
export function mutateRecurring(change: (list: Recurring[]) => Recurring[]) {
  const next = chain.catch(() => {}).then(async () => {
    const list = change(await loadRecurring());
    await setKv(KEY, JSON.stringify(list));
    return list;
  });
  chain = next;
  return next;
}

export function recurringFromTxn(t: Txn): Recurring {
  const month = t.date.slice(0, 7);
  return { id: crypto.randomUUID(), kind: t.kind, amount: t.amount, category: t.category, note: t.note, day: Number(t.date.slice(8, 10)), start: month, posted: [month] };
}

export const sameRecurring = (a: Recurring, b: Recurring) =>
  a.kind === b.kind && a.amount === b.amount && a.category === b.category && a.note === b.note && a.day === b.day;

export function recurringDate(r: Recurring, month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${month}-${String(Math.min(r.day, last)).padStart(2, "0")}`;
}

export const pendingFor = (list: Recurring[], month: string) => list.filter(r => r.start <= month && !r.posted.includes(month));
