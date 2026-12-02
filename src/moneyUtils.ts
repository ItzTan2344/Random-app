import type { Txn } from "./db";

export type MonthSummary = {
  month: string; // YYYY-MM
  label: string; // e.g. "Dec"
  income: bigint;
  expense: bigint;
};

export type TrendRow = {
  month: string;
  kind: Txn["kind"];
  total: number;
};

/** Return `count` consecutive YYYY-MM strings ending with `endMonth` (oldest first). */
export function recentMonths(endMonth: string, count = 6): string[] {
  const [y, m] = endMonth.split("-").map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return [];
  const base = y * 12 + (m - 1);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const total = base - i;
    const ny = Math.floor(total / 12);
    const nm = ((total % 12) + 12) % 12 + 1;
    if (ny >= 1900 && ny <= 9999) {
      out.push(`${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}`);
    }
  }
  return out;
}

export function shortMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short" });
}

export function buildCashFlowSeries(endMonth: string, rows: TrendRow[], count = 6): MonthSummary[] {
  const months = recentMonths(endMonth, count);
  const map = new Map<string, { income: bigint; expense: bigint }>();
  for (const m of months) map.set(m, { income: 0n, expense: 0n });
  for (const r of rows) {
    if (!r || typeof r.month !== "string") continue;
    const slot = map.get(r.month);
    if (!slot) continue;
    const val = Number.isSafeInteger(r.total) && r.total > 0 ? BigInt(r.total) : 0n;
    if (r.kind === "income") slot.income += val;
    else if (r.kind === "expense") slot.expense += val;
  }
  return months.map((month) => {
    const slot = map.get(month)!;
    return { month, label: shortMonthLabel(month), income: slot.income, expense: slot.expense };
  });
}

function escapeCsvCell(value: string): string {
  // Neutralize spreadsheet formula triggers in free-text cells.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function transactionsToCsv(txns: Txn[]): string {
  const header = "date,kind,category,amount,note";
  const lines = txns.map((t) =>
    [
      t.date,
      t.kind,
      escapeCsvCell(t.category),
      String(t.amount),
      escapeCsvCell(t.note),
    ].join(","),
  );
  return [header, ...lines].join("\r\n");
}
