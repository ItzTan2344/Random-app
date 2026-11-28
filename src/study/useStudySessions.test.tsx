// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useStudySessions } from "./useStudySessions";

const mock = vi.hoisted(() => ({ list: vi.fn(), workspace: vi.fn(), setInteraction: vi.fn(), remove: vi.fn(), rename: vi.fn(), subscribe: vi.fn(), listener: (_: unknown) => {} }));
vi.mock("./api", () => ({
  studyApi: { list: mock.list, workspace: mock.workspace, setInteraction: mock.setInteraction, remove: mock.remove, rename: mock.rename },
  subscribeStudyChanges: mock.subscribe,
  errorMessage: (e: unknown) => String(e),
}));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
const session = (revision: number, question = "Question?") => ({ id: "s1", title: "Topic", revision, createdAt: "now", updatedAt: "now", responses: [{ id: "r1", title: "Response", blocks: [{ id: "b1", type: "quiz" as const, question, choices: ["A", "B"], answer: 0, explanation: "A" }] }] });
function setup() {
  mock.subscribe.mockImplementation(async (listener: typeof mock.listener) => { mock.listener = listener; return () => {}; });
  mock.list.mockResolvedValue([{ ...session(0), responseCount: 1 }]);
  mock.workspace.mockResolvedValue({ session: session(0), interactions: [] });
}
test("subscribes before fetching and discards a stale fetch after an agent update", async () => {
  setup();
  let stale!: (v: unknown) => void;
  mock.workspace.mockImplementationOnce(() => new Promise(resolve => { stale = resolve; }));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(mock.workspace).toHaveBeenCalledTimes(1));
  expect(mock.subscribe.mock.invocationCallOrder[0]).toBeLessThan(mock.list.mock.invocationCallOrder[0]);
  mock.workspace.mockResolvedValue({ session: session(2), interactions: [] });
  await act(async () => { mock.listener({ sessionId: "s1", revision: 2 }); });
  await waitFor(() => expect(result.current.session?.revision).toBe(2));
  await act(async () => { stale({ session: session(0), interactions: [] }); });
  expect(result.current.session?.revision).toBe(2);
});
test("a failed interaction stays visible for retry but resets when its block changes", async () => {
  setup(); mock.setInteraction.mockRejectedValue(Error("disk full"));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.session?.revision).toBe(0));
  act(() => result.current.setInteraction("r1",session(0).responses[0].blocks[0],1));
  await waitFor(() => expect(result.current.error).toContain("disk full"));
  expect(result.current.interactions[0].value).toBe(1);
  mock.workspace.mockResolvedValue({ session: session(1,"Changed?"), interactions: [] });
  await act(async () => { mock.listener({ sessionId: "s1", revision: 1 }); });
  await waitFor(() => expect(result.current.session?.revision).toBe(1));
  expect(result.current.interactions).toEqual([]);
});
test("selecting the current session keeps its loaded content", async () => {
  setup();
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.session?.id).toBe("s1"));
  act(() => result.current.select("s1"));
  expect(result.current.session?.id).toBe("s1");
});
test("failed interaction drafts and their retry message survive remount", async () => {
  setup(); mock.setInteraction.mockRejectedValue(Error("offline disk"));
  const first = renderHook(useStudySessions);
  await waitFor(() => expect(first.result.current.session?.id).toBe("s1"));
  act(() => first.result.current.setInteraction("r1",session(0).responses[0].blocks[0],1));
  await waitFor(() => expect(first.result.current.error).toContain("offline disk"));
  first.unmount();
  const second = renderHook(useStudySessions);
  await waitFor(() => expect(second.result.current.session?.id).toBe("s1"));
  expect(second.result.current.interactions[0].value).toBe(1);
  expect(second.result.current.error).toContain("offline disk");
  mock.setInteraction.mockResolvedValue({ saved: true });
  await act(async () => { await second.result.current.retry(); });
  await waitFor(() => expect(second.result.current.error).toBe(""));
});
test("restoring a selected session waits for event subscription before reading", async () => {
  setup(); localStorage.setItem("study-selected-session","s1");
  let subscribed!: (stop: () => void) => void;
  mock.subscribe.mockImplementationOnce(() => new Promise(resolve => { subscribed = resolve; }));
  const { result } = renderHook(useStudySessions);
  expect(mock.workspace).not.toHaveBeenCalled();
  await act(async () => { subscribed(() => {}); });
  await waitFor(() => expect(result.current.session?.id).toBe("s1"));
});
test("retry reconnects a failed study subscription and opens the selected session", async () => {
  setup();
  mock.subscribe.mockRejectedValueOnce(Error("subscription offline"));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.error).toContain("subscription offline"));
  await act(async () => { await result.current.retry(); });
  await waitFor(() => expect(result.current.session?.id).toBe("s1"));
  expect(mock.subscribe).toHaveBeenCalledTimes(2);
});
test("a workspace read started before a save completes cannot hide the committed interaction", async () => {
  setup();
  const definition = session(0).responses[0].blocks[0];
  const interaction = { responseId: "r1", blockId: "b1", definition, value: 1 };
  let commit!: () => void;
  mock.setInteraction.mockImplementationOnce(() => new Promise<void>(resolve => { commit = resolve; }));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.session?.revision).toBe(0));
  act(() => result.current.setInteraction("r1", definition, 1));
  await waitFor(() => expect(mock.setInteraction).toHaveBeenCalled());
  let stale!: (v: unknown) => void;
  mock.workspace.mockImplementationOnce(() => new Promise(resolve => { stale = resolve; }));
  act(() => mock.listener({ sessionId: "s1", revision: 1 }));
  await act(async () => { commit(); });
  mock.workspace.mockResolvedValue({ session: session(1), interactions: [interaction] });
  await act(async () => { stale({ session: session(1), interactions: [] }); });
  expect(result.current.interactions).toEqual([interaction]);
});
test("interaction errors are scoped per session and superseded slider writes coalesce", async () => {
  const s1 = session(0);
  const s2 = { ...session(0), id: "s2", title: "Second" };
  mock.subscribe.mockImplementation(async (listener: typeof mock.listener) => { mock.listener = listener; return () => {}; });
  mock.list.mockResolvedValue([{ ...s1, responseCount: 1 }, { ...s2, responseCount: 1 }]);
  mock.workspace.mockImplementation(async (sid: string) => ({ session: sid === "s2" ? s2 : s1, interactions: [], canUndo: false }));

  let rejectFirst!: (e: Error) => void;
  mock.setInteraction
    .mockImplementationOnce(() => new Promise((_, no) => { rejectFirst = no; }))
    .mockResolvedValue({ saved: true });

  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.session?.id).toBe("s1"));

  const slider = { id: "sl", type: "slider" as const, label: "Rate", min: 0, max: 10, step: 1, value: 0 };
  act(() => {
    result.current.setInteraction("r1", s1.responses[0].blocks[0], 1, "s1");
    result.current.setInteraction("r1", slider, 2, "s1");
    result.current.setInteraction("r1", slider, 3, "s1");
    result.current.setInteraction("r1", slider, 8, "s1");
  });
  await waitFor(() => expect(rejectFirst).toBeTypeOf("function"));
  await act(async () => { rejectFirst(Error("transient")); });
  await waitFor(() => expect(result.current.error).toContain("transient"));
  await waitFor(() => expect(mock.setInteraction).toHaveBeenCalledTimes(2));

  // Only first (1) and latest coalesced slider value (8) should hit setInteraction.
  expect(mock.setInteraction.mock.calls.map(c => c[3])).toEqual([1, 8]);

  // Switching to s2 hides s1's draft error; refresh() does not re-submit s1's failed draft.
  act(() => result.current.select("s2"));
  await waitFor(() => expect(result.current.session?.id).toBe("s2"));
  expect(result.current.error).toBe("");
  const callsBeforeRefresh = mock.setInteraction.mock.calls.length;
  await act(async () => { await result.current.refresh(); });
  expect(mock.setInteraction.mock.calls.length).toBe(callsBeforeRefresh);
});

test("renaming a shelf session does not interrupt a different session's load", async () => {
  setup();
  const next = session(9);
  const other = { ...session(0), id: "s2", title: "Other", responseCount: 1 };
  mock.list.mockResolvedValue([{ ...next, responseCount: 1 }, other]);
  mock.rename.mockResolvedValue({ ...other, title: "Renamed" });
  let finish!: (v: unknown) => void;
  mock.workspace.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(mock.workspace).toHaveBeenCalledTimes(1));
  await act(async () => { await result.current.rename("s2", "Renamed"); });
  await act(async () => { finish({ session: next, interactions: [] }); });
  expect(result.current.loading).toBe(false);
  expect(result.current.session?.revision).toBe(9);
});

test("a failed deletion cannot discard interaction writes already queued for that session", async () => {
  setup();
  let finish!: () => void;
  mock.setInteraction.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  mock.setInteraction.mockResolvedValue({ saved: true });
  mock.remove.mockRejectedValue(Error("delete failed"));
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.loading).toBe(false));
  const block = session(0).responses[0].blocks[0];
  act(() => result.current.setInteraction("r1", block, 0));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  act(() => result.current.setInteraction("r1", block, 1));
  await act(async () => {
    const rejected = expect(result.current.remove("s1")).rejects.toThrow("delete failed");
    finish();
    await rejected;
  });
  expect(mock.setInteraction.mock.calls.map(call => call[3])).toEqual([0, 1]);
  expect(mock.setInteraction.mock.invocationCallOrder[1]).toBeLessThan(mock.remove.mock.invocationCallOrder[0]);
});

test("a successful shelf refresh does not clear a workspace read failure", async () => {
  setup();
  const { result } = renderHook(useStudySessions);
  await waitFor(() => expect(result.current.loading).toBe(false));
  let finishList!: (v: unknown) => void;
  mock.list.mockImplementationOnce(() => new Promise(resolve => { finishList = resolve; }));
  mock.workspace.mockRejectedValueOnce(Error("workspace unavailable"));
  act(() => { mock.listener({ sessionId: "s1", revision: 2 }); });
  await waitFor(() => expect(result.current.error).toContain("workspace unavailable"));
  await act(async () => { finishList([{ ...session(0), responseCount: 1 }]); });
  expect(result.current.error).toContain("workspace unavailable");
});
