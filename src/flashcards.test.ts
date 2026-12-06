import { expect, test } from "vitest";
import { dueCards, extractCards, rate } from "./flashcards";

test("extracts `front :: back` lines, skipping code fences and `::` paths", () => {
  const cards = extractCards([{ id: "n", title: "Rust", body: [
    "# Rust",
    "- Ownership :: each value has one owner",
    "1. Borrow :: a reference",
    "use std::vector; and a::b",
    "```",
    "Inside :: fence",
    "```",
    "Ownership :: duplicate",
  ].join("\n") }]);
  expect(cards.map(c => [c.front, c.back])).toEqual([
    ["Ownership", "each value has one owner"],
    ["Borrow", "a reference"],
  ]);
  expect(cards[0].key).toBe("n:Ownership");
});

test("rating grows intervals, and again resets to today", () => {
  const day = "2026-12-31";
  const first = rate(undefined, "good", day);
  expect(first).toMatchObject({ due: "2027-01-01", interval: 1, reps: 1 });
  const second = rate(first, "good", day);
  expect(second.interval).toBe(3);
  const third = rate(second, "good", day);
  expect(third.interval).toBe(8);
  expect(rate(third, "again", day)).toMatchObject({ due: day, interval: 0, reps: 0, ease: 2.3 });
  expect(rate(undefined, "easy", day).interval).toBe(4);
  expect(rate({ due: day, interval: 10, ease: 1.3, reps: 5 }, "hard", day).ease).toBe(1.3);
});

test("due cards come before new ones; future cards are hidden", () => {
  const cards = extractCards([{ id: "n", title: "", body: "A :: 1\nB :: 2\nC :: 3" }]);
  const state = { "n:A": { due: "2026-12-10", interval: 1, ease: 2.5, reps: 1 }, "n:B": { due: "2026-12-01", interval: 1, ease: 2.5, reps: 1 } };
  expect(dueCards(cards, state, "2026-12-06").map(c => c.front)).toEqual(["B", "C"]);
});
