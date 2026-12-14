// @vitest-environment jsdom
import { afterEach, expect, test } from "vitest";
import { setFocusDay, focusStreak, lastWeek, readFocusHistory } from "./focusHistory";

afterEach(() => localStorage.clear());

test("streak counts back from today, or from yesterday while today is still empty", () => {
  const h = { "2026-02-27": 25, "2026-02-28": 50, "2026-03-01": 25 };
  expect(focusStreak(h, "2026-03-01")).toBe(3); // crosses a month end
  expect(focusStreak(h, "2026-03-02")).toBe(3); // today not started yet
  expect(focusStreak(h, "2026-03-03")).toBe(0); // missed yesterday
  expect(focusStreak({}, "2026-03-01")).toBe(0);
});

test("history keeps the daily total, drops old days and ignores bad data", () => {
  setFocusDay("2026-01-01", 25);
  setFocusDay("2026-05-01", 25);
  setFocusDay("2026-05-01", 40);
  expect(readFocusHistory()).toEqual({ "2026-05-01": 40 });
  localStorage.setItem("prototype.focusHistory.v1", JSON.stringify({ "2026-05-01": "x", "2026-05-02": 10 }));
  expect(readFocusHistory()).toEqual({ "2026-05-02": 10 });
  expect(lastWeek({ "2026-05-02": 10 }, "2026-05-02").map((d) => d.minutes)).toEqual([0, 0, 0, 0, 0, 0, 10]);
});
