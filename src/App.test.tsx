// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App";

const sql = vi.hoisted(() => {
  // appearance.ts reads the system theme when it is imported.
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  return { execute: vi.fn(), select: vi.fn() };
});
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: async () => sql } }));
vi.mock("./NotePreview", () => ({ NotePreview: () => null }));
vi.mock("./study/StudySessions", () => ({ StudySessions: () => null }));
vi.mock("./Whiteboard", () => ({ Whiteboard: () => null }));

beforeEach(() => {
  sql.execute.mockReset().mockResolvedValue({});
  sql.select.mockReset().mockResolvedValue([]);
});
afterEach(() => { cleanup(); localStorage.clear(); });

const pick = async (label: string) => {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(label) }));
};

test("palette New note opens a fresh note in Nerd room", async () => {
  render(<App />);
  await pick("New note");
  await waitFor(async () => expect((await screen.findByLabelText("Note title") as HTMLInputElement).value).toBe("Untitled note"));
  expect(screen.getAllByRole("button", { name: /Untitled note/ })).toHaveLength(1);
});

test("palette toggles between light and dark", async () => {
  render(<App />);
  const before = document.documentElement.dataset.theme;
  await pick("Toggle light");
  expect(document.documentElement.dataset.theme).toBe(before === "dark" ? "light" : "dark");
});
