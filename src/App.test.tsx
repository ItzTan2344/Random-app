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
  expect((await screen.findByDisplayValue("Untitled note") as HTMLInputElement).value).toBe("Untitled note");
  expect(screen.getAllByRole("button", { name: /Untitled note/ })).toHaveLength(1);
  await pick("New note");
  await waitFor(() => expect(screen.getAllByRole("button", { name: /Untitled note/ })).toHaveLength(2));
});

test("palette focuses the selected task once the Tasks workspace has loaded", async () => {
  localStorage.setItem("section", "calendar");
  sql.select.mockImplementation(async (query: string) =>
    query.includes("FROM tasks") ? [{ id: 32, title: "Search target", kind: "work", due: null, done: 0, repeat: "", created_at: "" }] : [],
  );
  render(<App />);
  await pick("Search target");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Search target" })));
});

test("the welcome note is persisted as soon as it appears", async () => {
  localStorage.setItem("section", "whiteboard");
  render(<App />);
  await screen.findByDisplayValue("Welcome to Nerd room");
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO kv"), ["nerd_room_notes_v1", expect.stringContaining("Welcome to Nerd room")]));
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
  expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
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

test("workspace preferences survive reopening and reset to the original defaults", async () => {
  localStorage.setItem("section", "settings");
  const first = render(<App />);
  fireEvent.click(await screen.findByRole("radio", { name: "Sunday" }, { timeout: 5000 }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Timer sound/ }));
  first.unmount();
  render(<App />);
  expect((await screen.findByRole("checkbox", { name: /Timer sound/ }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: /^Calendar/ }));
  const sunday = await screen.findByText("Sun", { exact: true });
  expect(sunday.parentElement?.firstElementChild).toBe(sunday);
  const firstDate = new Date();
  firstDate.setDate(1);
  firstDate.setDate(1 - firstDate.getDay());
  const dateLabel = firstDate.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  expect(document.querySelector(".calendar-day")?.getAttribute("aria-label")).toBe(dateLabel);
  fireEvent.click(screen.getByRole("button", { name: /^Settings/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Reset to defaults" }));
  expect(screen.getByRole("radio", { name: "Monday" }).getAttribute("aria-checked")).toBe("true");
  expect((screen.getByRole("checkbox", { name: /Timer sound/ }) as HTMLInputElement).checked).toBe(true);
});

test("Escape removes palette commands immediately and returns focus", async () => {
  render(<App />);
  const search = screen.getByRole("button", { name: "Search" });
  search.focus();
  fireEvent.click(search);
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Command palette" }), { key: "Escape" });
  expect(screen.queryByRole("listbox", { name: "Command palette" })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(search));
});
