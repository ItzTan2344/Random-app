// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

test("inherited localStorage section key does not crash and malformed notes do not hide tasks", async () => {
  localStorage.setItem("section", "toString");
  sql.select.mockImplementation(async (query: string) => {
    if (query.includes("FROM tasks")) return [{ id: 1, title: "Open Task", kind: "", due: null, done: 0, created_at: "", repeat: "" }];
    if (query.includes("FROM kv")) return [{ value: "{malformed" }];
    return [];
  });
  render(<App />);
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(await screen.findByRole("option", { name: /Open Task/ })).toBeTruthy();
});

test("CommandPalette resets active selection on reopen and ignores Ctrl+K while a modal is open", async () => {
  render(<App />);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const input = screen.getByRole("combobox", { name: "Command palette" });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Escape" });

  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const options = within(screen.getByRole("listbox", { name: "Command palette" })).getAllByRole("option");
  expect(options[0].getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Command palette" }), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("combobox", { name: "Command palette" })).toBeNull());

  const modal = document.createElement("div");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  document.body.appendChild(modal);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(screen.queryByRole("combobox", { name: "Command palette" })).toBeNull();
  modal.remove();
});
