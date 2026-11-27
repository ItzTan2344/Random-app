// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Calendar } from "./Calendar";
import { Money } from "./Money";
import { NerdRoom } from "./NerdRoom";
import { Tasks } from "./Tasks";
import { Whiteboard } from "./Whiteboard";
import { today, type Task, type Txn } from "./db";

const sql = vi.hoisted(() => ({ execute: vi.fn(), select: vi.fn() }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: async () => sql } }));
vi.mock("./NotePreview", () => ({ NotePreview: () => null }));
vi.mock("./study/StudySessions", () => ({ StudySessions: () => null }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  sql.execute.mockReset().mockResolvedValue({});
  sql.select.mockReset().mockResolvedValue([]);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a failed older note write cannot discard the latest draft or report it saved", async () => {
  const older = deferred<object>();
  const newer = deferred<object>();
  let stored = JSON.stringify([{ id: "n1", title: "Example", body: "Original" }]);
  const attempted: string[] = [];
  sql.select.mockImplementation(async () => [{ value: stored }]);
  sql.execute.mockImplementation(async (query: string, params: string[]) => {
    if (!query.startsWith("INSERT INTO kv")) return {};
    const [, value] = params;
    attempted.push(JSON.parse(value)[0].body);
    await (attempted.length === 1 ? older.promise : newer.promise);
    stored = value;
    return {};
  });
  const first = render(<NerdRoom />);
  const editor = await screen.findByLabelText("Note Markdown");
  fireEvent.change(editor, { target: { value: "Draft A" } });
  await waitFor(() => expect(attempted).toEqual(["Draft A"]));
  fireEvent.change(editor, { target: { value: "Draft B" } });
  await act(async () => { older.reject(Error("temporary write failure")); });
  expect(attempted).toEqual(["Draft A", "Draft B"]);
  expect(screen.queryByText("Saved locally")).toBeNull();
  await act(async () => { newer.resolve({}); });
  expect(screen.getByText("Saved locally")).toBeTruthy();
  first.unmount();
  render(<NerdRoom />);
  expect((await screen.findByLabelText("Note Markdown") as HTMLTextAreaElement).value).toBe("Draft B");
});

test("Money discards a slow result from the previously selected month", async () => {
  const previous = deferred<Txn[]>();
  const current = deferred<Txn[]>();
  const date = today();
  sql.select.mockImplementation((query: string, params: string[]) =>
    query.includes("FROM transactions WHERE") ? (params[0] === date.slice(0, 7) ? previous.promise : current.promise) : Promise.resolve([]));
  render(<Money />);
  await waitFor(() => expect(sql.select).toHaveBeenCalledWith(expect.stringContaining("FROM transactions WHERE"), [date.slice(0, 7)]));
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  const month = (screen.getByLabelText("Month") as HTMLInputElement).value;
  const row = { id: 1, amount: 10, kind: "expense" as const, category: "Meals" };
  await act(async () => { current.resolve([{ ...row, note: "Selected month row", date: month + "-01" }]); });
  await act(async () => { previous.resolve([{ ...row, note: "Old month row", date }]); });
  expect(screen.getByText("Selected month row")).toBeTruthy();
  expect(screen.queryByText("Old month row")).toBeNull();
});

test("Money ignores duplicate submissions while an insert is pending", async () => {
  const insertion = deferred<object>();
  const inserts = vi.fn(() => insertion.promise);
  sql.execute.mockImplementation((query: string) =>
    query.startsWith("INSERT INTO transactions") ? inserts() : Promise.resolve({}));
  render(<Money />);
  const amount = screen.getByLabelText("Amount");
  fireEvent.change(amount, { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Lunch" } });
  fireEvent.submit(amount.closest("form")!);
  fireEvent.submit(amount.closest("form")!);
  await act(async () => { insertion.resolve({}); });
  expect(inserts).toHaveBeenCalledTimes(1);
});

test("Calendar waits for a successful read before declaring the day empty", async () => {
  const read = deferred<unknown[]>();
  sql.select.mockImplementation((query: string) => query.includes("FROM tasks") ? read.promise : Promise.resolve([]));
  render(<Calendar />);
  expect(screen.queryByText("No tasks due on this day.")).toBeNull();
  await act(async () => read.reject(Error("offline")));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.queryByText("No tasks due on this day.")).toBeNull();
});

test("Calendar adds to the selected day in the month it navigates to", async () => {
  render(<Calendar />);
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  const destination = new Date();
  destination.setDate(1);
  destination.setMonth(destination.getMonth() + 2);
  const day = destination.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  expect(screen.getByRole("button", { name: day, pressed: true })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "Scheduled task" } });
  fireEvent.click(screen.getByRole("button", { name: "+ Add task" }));
  const due = `${destination.getFullYear()}-${String(destination.getMonth() + 1).padStart(2, "0")}-01`;
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO tasks"), ["Scheduled task", "", due]));
});

test("Sketch board applies the same history budget to strokes and Clear", async () => {
  const putImageData = vi.fn();
  const getImageData = vi.fn(() => ({}));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    putImageData, getImageData, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("fixture");
  const { container } = render(<Whiteboard />);
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  const clear = screen.getByRole("button", { name: /Clear/ });
  await waitFor(() => expect(clear.getAttribute("aria-disabled")).toBe("false"));
  for (let i = 0; i < 6; i++) {
    fireEvent.pointerDown(canvas, { pointerId: 1 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });
  }
  fireEvent.keyDown(clear, { key: " " });
  await waitFor(() => expect(getImageData).toHaveBeenCalledTimes(7), { timeout: 2000 });
  fireEvent.keyUp(clear, { key: " " });
  await act(async () => {
    for (let i = 0; i < 7; i++) fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  });
  expect(putImageData).toHaveBeenCalledTimes(5);
});

test("Tasks list named 'all' stays isolated from All filter and Clear completed, and guards duplicate submits", async () => {
  const rows: Task[] = [
    { id: 1, title: "Coding done", kind: "coding", due: null, done: 1, created_at: "", repeat: "" },
    { id: 2, title: "All-list done", kind: "all", due: null, done: 1, created_at: "", repeat: "" },
  ];
  const deletes: unknown[][] = [];
  const insertion = deferred<object>();
  const inserts = vi.fn(() => insertion.promise);
  sql.select.mockImplementation(async (query: string) => (query.includes("FROM tasks") ? rows : []));
  sql.execute.mockImplementation(async (query: string, params: unknown[]) => {
    if (query.startsWith("INSERT INTO tasks")) return inserts();
    if (query.startsWith("DELETE FROM tasks")) deletes.push([query, params]);
    return {};
  });
  render(<Tasks />);
  await screen.findByText(/Completed \(2\)/);
  fireEvent.click(screen.getByRole("radio", { name: "all" }));
  fireEvent.click(screen.getByText(/Completed \(1\)/));
  expect(screen.queryByText("Coding done")).toBeNull();
  expect(screen.getByText("All-list done")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Edit All-list done" }));
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();

  const clear = screen.getByRole("button", { name: /Clear completed/ });
  fireEvent.keyDown(clear, { key: " " });
  await waitFor(() => expect(deletes).toHaveLength(1), { timeout: 2000 });
  fireEvent.keyUp(clear, { key: " " });
  expect(deletes[0][1]).toEqual(["all"]);
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();

  const title = screen.getByPlaceholderText("New task…");
  fireEvent.change(title, { target: { value: "Single" } });
  fireEvent.submit(title.closest("form")!);
  fireEvent.submit(title.closest("form")!);
  await act(async () => { insertion.resolve({}); });
  expect(inserts).toHaveBeenCalledTimes(1);
});

test("Money rejects invalid/Infinity budgets without NaN progressbar", async () => {
  sql.select.mockImplementation(async (query: string) =>
    query.includes("FROM kv") ? [{ value: "1e309" }] : []);
  render(<Money />);
  await waitFor(() => expect(sql.select).toHaveBeenCalledWith(expect.stringContaining("FROM kv"), ["money_budget"]));
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("No budget")).toBeTruthy();

  const budgetInput = screen.getByLabelText("Monthly budget");
  fireEvent.change(budgetInput, { target: { value: "-5" } });
  expect(screen.getByRole("alert").textContent).toContain("positive whole number");
  fireEvent.change(budgetInput, { target: { value: "1.5" } });
  expect(screen.getByRole("alert").textContent).toContain("positive whole number");
  expect(sql.execute).not.toHaveBeenCalledWith(expect.stringContaining("INSERT INTO kv"), expect.anything());
});

test("Whiteboard ignores right-click and supports Caps Lock Ctrl+Z", async () => {
  const putImageData = vi.fn();
  const getImageData = vi.fn(() => ({}));
  const lineTo = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    putImageData, getImageData, fillRect() {}, beginPath() {}, moveTo() {}, lineTo, stroke() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("fixture");
  const { container } = render(<Whiteboard />);
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500, right: 800, bottom: 500, x: 0, y: 0, toJSON() {} });
  const clear = screen.getByRole("button", { name: /Clear/ });
  await waitFor(() => expect(clear.getAttribute("aria-disabled")).toBe("false"));

  fireEvent.pointerDown(canvas, { pointerId: 1, button: 2, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 50 });
  expect(getImageData).not.toHaveBeenCalled();
  expect(lineTo).not.toHaveBeenCalled();

  fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerUp(canvas, { pointerId: 1 });
  fireEvent.keyDown(window, { key: "Z", ctrlKey: true });
  expect(putImageData).toHaveBeenCalledTimes(1);
});
