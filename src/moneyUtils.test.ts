import { describe, expect, it } from "vitest";
import { buildCashFlowSeries, recentMonths, transactionsToCsv } from "./moneyUtils";

describe("moneyUtils", () => {
  it("generates 6 consecutive months crossing year boundaries", () => {
    expect(recentMonths("2026-02", 6)).toEqual([
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("aggregates income and expense rows into a 6-month series", () => {
    const series = buildCashFlowSeries("2026-12", [
      { month: "2026-10", kind: "income", total: 5000 },
      { month: "2026-10", kind: "expense", total: 2100 },
      { month: "2026-12", kind: "expense", total: 800 },
    ]);
    expect(series).toHaveLength(6);
    expect(series[0].month).toBe("2026-07");
    expect(series[3]).toMatchObject({ month: "2026-10", income: 5000n, expense: 2100n });
    expect(series[5]).toMatchObject({ month: "2026-12", income: 0n, expense: 800n });
  });

  it("exports RFC 4180 CSV with formula-injection protection", () => {
    const csv = transactionsToCsv([
      { id: 1, date: "2026-12-02", kind: "expense", category: "Food, Dining", amount: 120, note: 'Lunch "special"' },
      { id: 2, date: "2026-12-01", kind: "income", category: "Salary", amount: 5000, note: "=SUM(A1:A2)" },
    ]);
    expect(csv).toBe(
      [
        "date,kind,category,amount,note",
        '2026-12-02,expense,"Food, Dining",120,"Lunch ""special"""',
        "2026-12-01,income,Salary,5000,'=SUM(A1:A2)",
      ].join("\r\n"),
    );
  });
});
