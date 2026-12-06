import { expect, test } from "vitest";
import { pendingFor, recurringDate, recurringFromTxn, sameRecurring } from "./recurring";

test("a recurring entry clamps to short months and is pending once per month", () => {
  const r = recurringFromTxn({ id: 1, amount: 900, kind: "expense", category: "Rent", note: "", date: "2027-01-31" });
  expect(r).toMatchObject({ day: 31, start: "2027-01", posted: ["2027-01"] });
  expect(recurringDate(r, "2027-02")).toBe("2027-02-28");
  expect(recurringDate(r, "2028-02")).toBe("2028-02-29");
  expect(recurringDate(r, "2027-04")).toBe("2027-04-30");
  expect(pendingFor([r], "2026-12")).toEqual([]); // before it started
  expect(pendingFor([r], "2027-01")).toEqual([]); // the source month is already posted
  expect(pendingFor([r], "2027-03")).toEqual([r]);
  expect(sameRecurring(r, { ...r, id: "other" })).toBe(true);
  expect(sameRecurring(r, { ...r, amount: 901 })).toBe(false);
});
