import { describe, expect, it } from "vitest";
import { parseTaskInput } from "./taskParser";

describe("parseTaskInput", () => {
  const NOW = "2026-12-02"; // Wednesday

  it("extracts #list, due date, and repeat together", () => {
    expect(parseTaskInput("Review PR #coding tomorrow weekly", NOW)).toEqual({
      title: "Review PR",
      kind: "coding",
      due: "2026-12-03",
      repeat: "weekly",
      hasParsedTokens: true,
    });
  });

  it("supports relative day offsets and explicit ISO dates", () => {
    expect(parseTaskInput("Pay rent in 5d monthly", NOW)).toEqual({
      title: "Pay rent",
      kind: null,
      due: "2026-12-07",
      repeat: "monthly",
      hasParsedTokens: true,
    });
    expect(parseTaskInput("Submit report 2027-01-15 #study", NOW)).toEqual({
      title: "Submit report",
      kind: "study",
      due: "2027-01-15",
      repeat: null,
      hasParsedTokens: true,
    });
  });

  it("resolves weekday names to the next occurrence strictly after today", () => {
    // 2026-12-02 is Wednesday -> Fri is Dec 4, Wed is Dec 9
    expect(parseTaskInput("Demo prep fri", NOW).due).toBe("2026-12-04");
    expect(parseTaskInput("Sync next wednesday", NOW)).toMatchObject({
      title: "Sync",
      due: "2026-12-09",
    });
    expect(parseTaskInput("Standup every day", NOW)).toMatchObject({
      title: "Standup",
      repeat: "daily",
    });
  });

  it("preserves non-tag hashes like C# and falls back when input is only tokens", () => {
    expect(parseTaskInput("Learn C# generics", NOW)).toEqual({
      title: "Learn C# generics",
      kind: null,
      due: null,
      repeat: null,
      hasParsedTokens: false,
    });
    expect(parseTaskInput("tomorrow", NOW)).toEqual({
      title: "tomorrow",
      kind: null,
      due: null,
      repeat: null,
      hasParsedTokens: false,
    });
  });
});
