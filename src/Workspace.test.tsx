// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Calendar } from "./Calendar";
import { FocusTimer } from "./FocusTimer";
import { Money } from "./Money";
import { NerdRoom } from "./NerdRoom";
import { Tasks } from "./Tasks";
import { Today } from "./Today";
import { Whiteboard } from "./Whiteboard";
import { today, type Task, type Txn } from "./db";
import { readFocusTarget } from "./focusTarget";
import { saveWorkspacePreferences, workspaceDefaults } from "./workspacePreferences";

const sql = vi.hoisted(() => ({ execute: vi.fn(), select: vi.fn() }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: async () => sql } }));
vi.mock("./NotePreview", () => ({ NotePreview: ({ body }: { body: string }) => <div data-testid="note-preview">{body}</div> }));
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

test("Markdown import appends editable notes without replacing a matching title", async () => {
  const original = { id: "original", title: "Same title", body: "Original body" };
  sql.select.mockResolvedValue([{ value: JSON.stringify([original]) }]);
  render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");
  const files = [
    new File(["# Imported\n\n[[Other]]"], "Same title.md"),
    new File(["Other body"], "Other.markdown"),
  ];
  fireEvent.change(screen.getByLabelText("Markdown files"), { target: { files } });
  await waitFor(() => expect((screen.getByLabelText("Note Markdown") as HTMLTextAreaElement).value).toBe("# Imported\n\n[[Other]]"));
  const write = sql.execute.mock.calls.find(([query]) => query.startsWith("INSERT INTO kv"));
  expect(JSON.parse(write![1][1])).toEqual([
    original,
    { id: expect.any(String), title: "Same title", body: "# Imported\n\n[[Other]]" },
    { id: expect.any(String), title: "Other", body: "Other body" },
  ]);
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

test("pausing past the focus deadline does not stall the timer at zero", () => {
  vi.useFakeTimers();
  try {
    render(<FocusTimer />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    vi.setSystemTime(Date.now() + 25 * 60_000);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    act(() => { vi.advanceTimersByTime(500); });
    expect(screen.getByRole("timer", { name: "break time left" }).textContent).toBe("05:00");
  } finally {
    vi.useRealTimers();
  }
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

test("Money duplicates an older transaction only after the edited copy is saved", async () => {
  vi.setSystemTime(new Date(2026, 0, 5));
  const original: Txn = { id: 3, amount: 20, kind: "expense", category: "Meals", note: "Lunch", date: "2025-12-27" };
  sql.select.mockImplementation(async (query: string, params: string[]) =>
    query.includes("FROM transactions WHERE") && params[0] === "2025-12" ? [original] : []);
  try {
    render(<Money />);
    const addAmount = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.change(addAmount, { target: { value: "99" } });
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(await screen.findByRole("button", { name: "Duplicate Meals 2025-12-27" }));
    expect((screen.getByLabelText("Edit date") as HTMLInputElement).value).toBe("2026-01-05");
    expect(sql.execute.mock.calls.some(([query]) => query.startsWith("INSERT INTO transactions"))).toBe(false);
    fireEvent.change(screen.getByLabelText("Edit amount"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "Save copy" }));
    expect(await screen.findByText("Copy saved for 2026-01-05.")).toBeTruthy();
    expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO transactions"), [25, "expense", "Meals", "Lunch", "2026-01-05"]);
    expect(sql.execute.mock.calls.some(([query]) => query.startsWith("UPDATE transactions"))).toBe(false);
    expect(addAmount.value).toBe("99");
    const duplicate = screen.getByRole("button", { name: "Duplicate Meals 2025-12-27" });
    expect(document.activeElement).toBe(duplicate);
    fireEvent.click(duplicate);
    fireEvent.keyDown(screen.getByLabelText("Edit date"), { key: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Duplicate Meals 2025-12-27" }));
  } finally {
    vi.useRealTimers();
  }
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

test("Money keeps an invalid budget alert after the preceding save completes", async () => {
  const write = deferred<object>();
  sql.execute.mockImplementation((query: string) =>
    query.startsWith("INSERT INTO kv") ? write.promise : Promise.resolve({}));
  render(<Money />);
  const input = screen.getByLabelText("Monthly budget");
  fireEvent.change(input, { target: { value: "100" } });
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO kv"), ["money_budget", "100"]));
  fireEvent.change(input, { target: { value: "-1" } });
  await act(async () => { write.resolve({}); });
  expect(screen.getByRole("alert").textContent).toContain("positive whole number");
});

test("an untouched transaction date uses the new day when submitted after midnight", async () => {
  vi.setSystemTime(new Date(2026, 0, 4, 23, 59));
  try {
    render(<Money />);
    const amount = screen.getByLabelText("Amount");
    fireEvent.change(amount, { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Lunch" } });
    vi.setSystemTime(new Date(2026, 0, 5, 0, 0));
    fireEvent.submit(amount.closest("form")!);
    await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO transactions"), [50, "expense", "Lunch", "", "2026-01-05"]));
  } finally {
    vi.useRealTimers();
  }
});

test("Money keeps a one-unit balance when individually valid entries exceed the safe integer total", async () => {
  const base = { category: "Test", note: "", date: today() };
  sql.select.mockImplementation(async (query: string) => query.includes("FROM transactions WHERE") ? [
    { ...base, id: 1, kind: "income", amount: Number.MAX_SAFE_INTEGER },
    { ...base, id: 2, kind: "income", amount: 2 },
    { ...base, id: 3, kind: "expense", amount: Number.MAX_SAFE_INTEGER },
    { ...base, id: 4, kind: "expense", amount: 1 },
  ] : []);
  render(<Money />);
  expect(await screen.findByText("Balance: 1")).toBeTruthy();
});

test("Calendar week includes every task across month boundaries and can open a day", async () => {
  vi.setSystemTime(new Date(2026, 11, 31));
  const task = { kind: "", done: 0, created_at: "", repeat: "" };
  sql.select.mockResolvedValue([
    ...["First", "Second", "Third"].map((title, id) => ({ ...task, id, title, due: "2027-01-01" })),
    { ...task, id: 4, title: "Following week", due: "2027-01-07" },
  ]);
  try {
    render(<Calendar />);
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    expect(await screen.findByText("Third")).toBeTruthy();
    expect(screen.queryByText("Following week")).toBeNull();
    const friday = screen.getAllByRole("button").find((button) => button.textContent?.includes("Fri"))!;
    fireEvent.click(friday);
    expect(screen.getByRole("checkbox", { name: "Third" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByText("Following week")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test("pasted tasks save atomically, and a failed save preserves the batch", async () => {
  vi.setSystemTime(new Date(2026, 0, 5));
  try {
    render(<Tasks />);
    fireEvent.click(screen.getByText("Add multiple tasks"));
    const input = screen.getByLabelText("Task lines") as HTMLTextAreaElement;
    const batch = "- Review #study tomorrow\n\n* Read weekly\n• Call Kim";
    fireEvent.change(input, { target: { value: batch } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Parse lists, dates, and repeats" }));
    const insert = vi.fn().mockRejectedValueOnce(Error("temporary failure")).mockResolvedValue({});
    sql.execute.mockImplementation((query: string, params: unknown[]) =>
      query.startsWith("INSERT INTO tasks") ? insert(query, params) : Promise.resolve({}));
    fireEvent.click(screen.getByRole("button", { name: "Add tasks" }));
    expect(await screen.findByText("Could not save: Error: temporary failure")).toBeTruthy();
    expect(input.value).toBe(batch);
    fireEvent.click(screen.getByRole("button", { name: "Add tasks" }));
    expect(await screen.findByText("Added 3 tasks.")).toBeTruthy();
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenLastCalledWith(expect.stringContaining("VALUES ($1, $2, $3, $4), ($5, $6, $7, $8), ($9, $10, $11, $12)"),
      ["Review", "study", "2026-01-06", "", "Read", "", "2026-01-05", "weekly", "Call Kim", "", null, ""]);
    expect(input.value).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

test("Calendar opened during a Tasks save sees the new task", async () => {
  const insertion = deferred<object>();
  let rows: Task[] = [];
  sql.select.mockImplementation(async (query: string) => query.includes("FROM tasks") ? rows : []);
  sql.execute.mockImplementation(async (query: string) => {
    if (query.startsWith("INSERT INTO tasks")) {
      await insertion.promise;
      rows = [{ id: 1, title: "Saved before switch", kind: "", due: today(), done: 0, repeat: "", created_at: "" }];
    }
    return {};
  });
  const tasks = render(<Tasks />);
  const title = screen.getByPlaceholderText("New task…");
  fireEvent.change(title, { target: { value: "Saved before switch" } });
  fireEvent.submit(title.closest("form")!);
  tasks.unmount();
  render(<Calendar />);
  await act(async () => {});
  expect(screen.queryByText("No tasks due on this day.")).toBeNull();
  await act(async () => { insertion.resolve({}); });
  expect(await screen.findByRole("checkbox", { name: "Saved before switch" })).toBeTruthy();
});

test("a task edit completing in the background preserves a newer draft", async () => {
  const write = deferred<object>();
  const task = { id: 1, title: "Draft target", kind: "", due: null, done: 0, repeat: "", created_at: "" };
  sql.select.mockImplementation(async (query: string) => query.includes("FROM tasks") ? [task] : []);
  sql.execute.mockImplementation((query: string) =>
    query.startsWith("UPDATE tasks") ? write.promise : Promise.resolve({}));
  render(<Tasks />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Draft target" }));
  const save = screen.getByRole("button", { name: "Save" });
  const title = within(save.closest("form")!).getByRole("textbox", { name: "Task title" }) as HTMLInputElement;
  fireEvent.change(title, { target: { value: "First edit" } });
  fireEvent.click(save);
  fireEvent.change(title, { target: { value: "Newer edit" } });
  await act(async () => { write.resolve({}); });
  expect(title.isConnected).toBe(true);
  expect(title.value).toBe("Newer edit");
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

test("Calendar ignores a late failure from a read superseded by a save", async () => {
  const initial = deferred<Task[]>();
  sql.select.mockImplementation(async (query: string) => query.includes("FROM tasks") ? initial.promise : []);
  render(<Calendar />);
  await waitFor(() => expect(sql.select).toHaveBeenCalledWith(expect.stringContaining("FROM tasks"), undefined));
  const task = { id: 1, title: "Fresh task", kind: "", due: today(), done: 0, repeat: "", created_at: "" };
  sql.select.mockImplementation(async (query: string) => query.includes("FROM tasks") ? [task] : []);
  const title = screen.getByLabelText("Task title");
  fireEvent.change(title, { target: { value: task.title } });
  fireEvent.submit(title.closest("form")!);
  await screen.findByRole("checkbox", { name: task.title });
  await act(async () => { initial.reject(Error("earlier read failed")); });
  expect(screen.queryByRole("alert")).toBeNull();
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
    putImageData, getImageData, fillRect() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {},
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

test("leaving the board during a pointer press persists the mark", async () => {
  const arc = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    getImageData: () => ({}), fillRect() {}, beginPath() {}, arc, fill() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("in-progress");
  const { container, unmount } = render(<Whiteboard />);
  const canvas = container.querySelector("canvas")!;
  canvas.setPointerCapture = vi.fn();
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 160, 100));
  await waitFor(() => expect(screen.getByRole("button", { name: /Clear/ }).getAttribute("aria-disabled")).toBe("false"));
  fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 12, clientY: 8 });
  expect(arc).toHaveBeenCalledTimes(1);
  unmount();
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO kv"), ["whiteboard", "in-progress"]));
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
  sql.select.mockImplementation(async (query: string, params?: string[]) =>
    query.includes("FROM kv") && params?.[0] === "money_budget" ? [{ value: "1e309" }] : []);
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
    putImageData, getImageData, fillRect() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo, stroke() {},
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

test("notes search explains an empty result and clears feedback on a match", async () => {
  render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");
  const search = screen.getByLabelText("Search notes");
  fireEvent.change(search, { target: { value: "missing-phrase" } });
  expect(screen.getByText("No matching notes.")).toBeTruthy();
  fireEvent.change(search, { target: { value: "welcome" } });
  expect(screen.queryByText("No matching notes.")).toBeNull();
});

test("opening a hidden note from the palette reveals its sidebar entry", async () => {
  const id = "selected-note";
  sql.select.mockResolvedValue([{ value: JSON.stringify([{ id, title: "Welcome to Nerd room", body: "" }]) }]);
  const { rerender } = render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");
  const search = screen.getByLabelText("Search notes");
  fireEvent.change(search, { target: { value: "absent" } });
  rerender(<NerdRoom intent={{ kind: "open", seq: 1, id }} />);
  expect(screen.getByRole("button", { name: /Welcome to Nerd room/ })).toBeTruthy();
});

test("calendar describes the total number of tasks on a busy day", async () => {
  sql.select.mockResolvedValue([1, 2, 3].map(id => ({ id, due: today(), title: "Task " + id, done: 0 })));
  render(<Calendar />);
  await screen.findByText("+1 more");
  expect(screen.getByRole("button", { pressed: true, description: "3 tasks" })).toBeTruthy();
});

test("Tasks smart quick-add parses #list, due date, and repeat with a plain-text escape hatch", async () => {
  sql.select.mockResolvedValue([]);
  sql.execute.mockResolvedValue({});
  render(<Tasks />);
  const input = screen.getByPlaceholderText("New task…");
  fireEvent.change(input, { target: { value: "Review PR #coding tomorrow weekly" } });
  const preview = screen.getByRole("status", { name: "Quick-add preview" });
  expect(within(preview).getByText("Review PR")).toBeTruthy();
  expect(within(preview).getByText("#coding")).toBeTruthy();
  expect(within(preview).getByText("Tomorrow")).toBeTruthy();
  expect(within(preview).getByText("↻ weekly")).toBeTruthy();
  fireEvent.submit(input.closest("form")!);
  await waitFor(() =>
    expect(sql.execute).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO tasks"),
      ["Review PR", "coding", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "weekly"],
    ),
  );

  sql.execute.mockClear();
  fireEvent.change(input, { target: { value: "Call mom tomorrow" } });
  fireEvent.click(screen.getByRole("button", { name: "Keep as text" }));
  expect(screen.queryByRole("status", { name: "Quick-add preview" })).toBeNull();
  fireEvent.submit(input.closest("form")!);
  await waitFor(() =>
    expect(sql.execute).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO tasks"),
      ["Call mom tomorrow", "", null, ""],
    ),
  );
});

test("Money supports inline transaction editing, 6-month cash flow navigation, and CSV export", async () => {
  const ym = today().slice(0, 7);
  const txn: Txn = { id: 7, amount: 150, kind: "expense", category: "Groceries", note: "Market", date: `${ym}-02` };
  sql.select.mockImplementation(async (query: string) => {
    if (query.includes("FROM transactions WHERE")) return [txn];
    if (query.includes("GROUP BY month, kind")) {
      return [
        { month: "2026-10", kind: "income", total: 4000 },
        { month: ym, kind: "expense", total: 150 },
      ];
    }
    return [];
  });
  sql.execute.mockResolvedValue({});

  render(<Money />);
  fireEvent.click(await screen.findByRole("button", { name: `Edit Groceries ${ym}-02` }));
  fireEvent.change(screen.getByLabelText("Edit amount"), { target: { value: "225" } });
  fireEvent.change(screen.getByLabelText("Edit note"), { target: { value: "Fresh market" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(sql.execute).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE transactions SET"),
      [225, "expense", "Groceries", "Fresh market", `${ym}-02`, 7],
    ),
  );

  // 6-month chart renders and clicking a bar switches months
  const prevBar = await screen.findByRole("button", { name: /2026-10: income 4,000, expenses 0/ });
  fireEvent.click(prevBar);
  expect((screen.getByLabelText("Month") as HTMLInputElement).value).toBe("2026-10");

  // CSV export button is available and triggers download without throwing
  const createObjectURL = vi.fn(() => "blob:test");
  const revokeObjectURL = vi.fn();
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  try {
    fireEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
});

test("Nerd room Split view live-previews Markdown and Graph view navigates linked notes", async () => {
  const initialNotes = [
    { id: "n1", title: "Vectors", body: "See [[Matrices]] for more." },
    { id: "n2", title: "Matrices", body: "Built from [[Vectors]]." },
  ];
  sql.select.mockResolvedValue([{ value: JSON.stringify(initialNotes) }]);
  sql.execute.mockResolvedValue({});

  render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");

  fireEvent.click(screen.getByRole("button", { name: "Split" }));
  const editor = screen.getByLabelText("Note Markdown");
  fireEvent.change(editor, { target: { value: "# Live Heading\n\nSee [[Matrices]] and [[Tensors]]." } });
  expect(screen.getByTestId("note-preview").textContent).toContain("Live Heading");

  fireEvent.click(screen.getByRole("button", { name: "Graph" }));
  expect(screen.getByRole("img", { name: "Note knowledge graph" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Create linked note tensors" }));
  expect((screen.getByLabelText("Note title") as HTMLInputElement).value).toBe("tensors");
});

test("FocusTimer reacts to custom durations and logs completed focus sessions for today", () => {
  vi.useFakeTimers();
  try {
    render(<FocusTimer />);
    expect(screen.getByRole("timer", { name: "focus time left" }).textContent).toBe("25:00");

    act(() => {
      saveWorkspacePreferences({ ...workspaceDefaults, focusMinutes: 15, breakMinutes: 3 });
    });
    expect(screen.getByRole("timer", { name: "focus time left" }).textContent).toBe("15:00");

    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("progressbar", { name: "Focus session progress" })).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(15 * 60_000 + 600);
    });
    expect(screen.getByRole("timer", { name: "break time left" }).textContent).toBe("03:00");
    expect(screen.getByText("1 session · 15m today")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test("Focus on a task runs the timer on it, logs its minutes and can mark it done", async () => {
  let rows: Task[] = [
    { id: 7, title: "Fix login bug", kind: "", due: null, done: 0, created_at: "", repeat: "" },
    { id: 8, title: "Gym", kind: "", due: null, done: 0, created_at: "", repeat: "" },
  ];
  sql.select.mockImplementation(async (query: string, params: unknown[]) =>
    !query.includes("FROM tasks") ? [] : query.includes("WHERE id") ? rows.filter((r) => r.id === params[0]) : rows);
  sql.execute.mockImplementation(async (query: string, params: unknown[]) => {
    if (query.startsWith("UPDATE tasks SET done")) rows = rows.map((r) => (r.id === params[1] ? { ...r, done: params[0] as 0 | 1 } : r));
    return {};
  });
  render(<><FocusTimer /><Tasks /></>);
  fireEvent.click(await screen.findByRole("button", { name: "Focus on Fix login bug" }));
  expect(screen.getByRole("button", { name: "Stop focusing on Fix login bug" })).toBeTruthy();
  expect(screen.getByText("In focus")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();

  // Switching task mid-session keeps the clock running.
  fireEvent.click(screen.getByRole("button", { name: "Focus on Gym" }));
  fireEvent.click(screen.getByRole("button", { name: "Focus on Fix login bug" }));
  expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();

  const realNow = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(realNow + 26 * 60_000);
  expect(await screen.findByText("Done with “Fix login bug”?")).toBeTruthy();
  expect(screen.getByText("25m focused")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop focusing on Fix login bug" })).toBeNull());
  expect(sql.execute).toHaveBeenCalledWith("UPDATE tasks SET done = $1 WHERE id = $2", [1, 7]);
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Fix login bug" })).toHaveProperty("checked", true));
});

test("Today lists due and carried-over tasks and links to what waits elsewhere", async () => {
  const now = today();
  const [y, m, d] = now.split("-").map(Number);
  const iso = (offset: number) => { const x = new Date(y, m - 1, d + offset); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  let rows: Task[] = [
    { id: 1, title: "Late report", kind: "study", due: iso(-2), done: 0, created_at: "", repeat: "" },
    { id: 2, title: "Call mom", kind: "", due: now, done: 0, created_at: "", repeat: "" },
    { id: 3, title: "Gym", kind: "", due: iso(1), done: 0, created_at: "", repeat: "" },
  ];
  const kv: Record<string, string> = {
    nerd_room_notes_v1: JSON.stringify([{ id: "n", title: "OS", body: "Process :: running program\nThread :: unit of work" }]),
    money_recurring_v1: JSON.stringify([{ id: "r", kind: "expense", amount: 300, category: "Rent", note: "", day: 1, start: now.slice(0, 7), posted: [] }]),
  };
  sql.select.mockImplementation(async (query: string, params: string[]) => {
    if (query.includes("FROM kv")) return kv[params[0]] ? [{ value: kv[params[0]] }] : [];
    if (query.includes("SUM(amount)")) return [{ total: 365 }];
    if (!query.includes("FROM tasks")) return [];
    return rows.filter((r) => !r.done && r.due! <= params[0]);
  });
  sql.execute.mockImplementation(async (query: string, params: unknown[]) => {
    if (query.startsWith("UPDATE tasks SET done")) rows = rows.map((r) => (r.id === params[1] ? { ...r, done: params[0] as 0 | 1 } : r));
    return {};
  });
  const onGo = vi.fn();
  render(<Today onGo={onGo} />);
  expect(await screen.findByText("2 tasks for today, 1 carried over.")).toBeTruthy();
  expect(screen.getByText("Tomorrow: Gym.", { exact: false })).toBeTruthy();
  expect(await screen.findByText("365")).toBeTruthy();
  expect(screen.getByText("2")).toBeTruthy(); // flashcards never reviewed are due
  fireEvent.click(screen.getByRole("button", { name: "1 repeating entry to post" }));
  expect(onGo).toHaveBeenLastCalledWith("money");
  fireEvent.click(screen.getByRole("button", { name: "Review now" }));
  expect(localStorage.getItem("nerd_view")).toBe("review");
  expect(onGo).toHaveBeenLastCalledWith("whiteboard");

  fireEvent.click(screen.getByRole("button", { name: "Focus on Call mom" }));
  expect(readFocusTarget()?.id).toBe(2);
  fireEvent.click(screen.getByRole("checkbox", { name: "Call mom" }));
  expect(await screen.findByText("1 task for today, 1 carried over.")).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "Call mom" })).toBeNull();
  expect(readFocusTarget()).toBeNull(); // a finished task leaves the timer

  // Move the late task to tomorrow, then Undo puts its old date back.
  sql.execute.mockImplementation(async (query: string, params: unknown[]) => {
    if (query.startsWith("UPDATE tasks SET due = $1")) rows = rows.map((r) => (r.id === params[1] ? { ...r, due: params[0] as string } : r));
    if (query.startsWith("UPDATE tasks SET due = CASE")) rows = rows.map((r) => (r.id === params[1] && r.due === params[0] ? { ...r, due: params[2] as string } : r));
    return {};
  });
  fireEvent.click(screen.getByRole("button", { name: "Move Late report to tomorrow" }));
  expect(await screen.findByText("Nothing is due today.")).toBeTruthy();
  expect(screen.getByText("Tomorrow: Late report, Gym.", { exact: false })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findByText("1 task for today, 1 carried over.")).toBeTruthy();
  expect(rows.find((r) => r.id === 1)?.due).toBe(iso(-2));
});

test("Deleting the task in focus clears it from the timer", async () => {
  localStorage.setItem("prototype.focusTarget.v1", JSON.stringify({ id: 9, title: "Gone" }));
  sql.select.mockResolvedValue([]);
  render(<><FocusTimer /><Tasks /></>);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop focusing on Gone" })).toBeNull());
});

test("Review turns `front :: back` note lines into cards and saves the schedule", async () => {
  const notes = [{ id: "n1", title: "Bio", body: "Mitochondria :: power plant\nRibosome :: makes proteins" }];
  sql.select.mockImplementation(async (_q: string, params: string[]) =>
    params?.[0] === "nerd_room_notes_v1" ? [{ value: JSON.stringify(notes) }] : []);
  render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect(await screen.findByText("2 cards to review")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start review" }));
  expect(within(screen.getByLabelText("Flashcard")).getByText("Mitochondria")).toBeTruthy();
  expect(screen.queryByText("power plant")).toBeNull();
  fireEvent.keyDown(window, { key: " " });
  expect(screen.getByText("power plant")).toBeTruthy();
  fireEvent.keyDown(window, { key: "1" }); // Again: comes back at the end of the session
  expect(within(screen.getByLabelText("Flashcard")).getByText("Ribosome")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show answer Space" }));
  fireEvent.click(screen.getByRole("button", { name: /^Good/ }));
  expect(within(screen.getByLabelText("Flashcard")).getByText("Mitochondria")).toBeTruthy();
  await waitFor(() => {
    const writes = sql.execute.mock.calls.filter(([q, p]) => q.startsWith("INSERT INTO kv") && p[0] === "nerd_review_v1");
    const saved = JSON.parse(writes[writes.length - 1][1][1]);
    expect(saved["n1:Mitochondria"]).toMatchObject({ due: today(), reps: 0 });
    expect(saved["n1:Ribosome"]).toMatchObject({ interval: 1, reps: 1 });
  });
});

test("overdue tasks move to today in one step, and Undo skips tasks edited since", async () => {
  const now = today();
  const rows: Task[] = [
    { id: 1, title: "Old report", kind: "", due: "2000-01-01", done: 0, created_at: "", repeat: "" },
    { id: 2, title: "Old call", kind: "", due: "2000-01-02", done: 0, created_at: "", repeat: "" },
    { id: 3, title: "Fresh", kind: "", due: "9999-01-01", done: 0, created_at: "", repeat: "" },
  ];
  sql.select.mockImplementation(async (query: string) => (query.includes("FROM tasks") ? rows.map(r => ({ ...r })) : []));
  sql.execute.mockImplementation(async (query: string, params: unknown[]) => {
    if (query.startsWith("UPDATE tasks SET due = $1 WHERE done = 0")) {
      for (const r of rows) if (params.slice(1).includes(r.id) && !r.done) r.due = params[0] as string;
    } else if (query.startsWith("UPDATE tasks SET due = CASE")) {
      for (let i = 1; i < params.length; i += 2) {
        const r = rows.find(x => x.id === params[i]);
        if (r && r.due === params[0]) r.due = params[i + 1] as string;
      }
    }
    return {};
  });
  render(<Tasks />);
  const strip = await screen.findByRole("region", { name: "Overdue tasks" });
  expect(within(strip).getByText("2 overdue")).toBeTruthy();
  fireEvent.click(within(strip).getByRole("button", { name: "Move all to today" }));
  await screen.findByText("Moved 2 tasks to today.");
  expect(rows.map(r => r.due)).toEqual([now, now, "9999-01-01"]);
  expect(screen.queryByRole("region", { name: "Overdue tasks" })).toBeNull();
  rows[1].due = "9999-02-02"; // edited elsewhere before Undo
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(rows.map(r => r.due)).toEqual(["2000-01-01", "9999-02-02", "9999-01-01"]));
  fireEvent.click(await screen.findByRole("button", { name: "Move Old report to today" }));
  await screen.findByText("Moved 1 task to today.");
  expect(rows[0].due).toBe(now);
});

test("Calendar reschedules a task dragged onto another day", async () => {
  const d = new Date();
  const key = (day: number) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const rows: Task[] = [{ id: 7, title: "Dentist", kind: "", due: key(10), done: 0, created_at: "", repeat: "" }];
  sql.select.mockImplementation(async (query: string) => (query.includes("FROM tasks") ? rows : []));
  render(<Calendar />);
  const task = await screen.findByText("Dentist");
  const store = new Map<string, string>();
  const dataTransfer = {
    setData: (t: string, v: string) => store.set(t, v), getData: (t: string) => store.get(t) ?? "",
    get types() { return [...store.keys()]; }, effectAllowed: "", dropEffect: "",
  };
  const target = screen.getByRole("button", { name: new Date(d.getFullYear(), d.getMonth(), 12).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) });
  fireEvent.dragStart(task, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  expect(target.hasAttribute("data-drop")).toBe(true);
  fireEvent.drop(target, { dataTransfer });
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE tasks SET due"), [key(12), 7]));
  expect(target.hasAttribute("data-drop")).toBe(false);
});

test("Money repeats a transaction monthly and posts it into a later month once", async () => {
  const kv = new Map<string, string>();
  const txn: Txn = { id: 5, amount: 900, kind: "expense", category: "Rent", note: "flat", date: "2027-01-31" };
  sql.select.mockImplementation(async (query: string, params: string[]) => {
    if (query.includes("FROM kv")) return kv.has(params[0]) ? [{ value: kv.get(params[0]) }] : [];
    if (query.startsWith("SELECT * FROM transactions")) return params[0] === "2027-01" ? [txn] : [];
    return [];
  });
  sql.execute.mockImplementation(async (query: string, params: string[]) => {
    if (query.startsWith("INSERT INTO kv")) kv.set(params[0], params[1]);
    return {};
  });
  render(<Money />);
  fireEvent.change(screen.getByLabelText("Month"), { target: { value: "2027-01" } });
  fireEvent.click(await screen.findByRole("button", { name: "Repeat Rent monthly" }));
  const panel = await screen.findByLabelText("Recurring");
  expect(within(panel).getByText("Posted")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Repeat Rent monthly" })); // same entry is not added twice
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  fireEvent.click(await screen.findByRole("button", { name: "Post Rent for 2027-02" }));
  await waitFor(() => expect(sql.execute).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO transactions"), [900, "expense", "Rent", "flat", "2027-02-28"]));
  await waitFor(() => expect(within(screen.getByLabelText("Recurring")).getByText("Posted")).toBeTruthy());
  const saved = JSON.parse(kv.get("money_recurring_v1")!);
  expect(saved).toHaveLength(1);
  expect(saved[0].posted).toEqual(["2027-01", "2027-02"]);
});

test("Review leaves Enter on a focused button to that button", async () => {
  const notes = [{ id: "n1", title: "Bio", body: "Cell :: unit of life" }];
  sql.select.mockImplementation(async (_q: string, params: string[]) =>
    params?.[0] === "nerd_room_notes_v1" ? [{ value: JSON.stringify(notes) }] : []);
  render(<NerdRoom />);
  await screen.findByLabelText("Note Markdown");
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  fireEvent.click(await screen.findByRole("button", { name: "Start review" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "End review" }), { key: "Enter" });
  expect(screen.queryByText("unit of life")).toBeNull();
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(screen.getByText("unit of life")).toBeTruthy();
});
