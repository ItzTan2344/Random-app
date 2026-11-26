// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useStudySessions } from "./useStudySessions";

const mock = vi.hoisted(() => ({ list: vi.fn(), workspace: vi.fn(), setInteraction: vi.fn(), subscribe: vi.fn(), listener: (_: unknown) => {} }));
vi.mock("./api", () => ({
  studyApi: { list: mock.list, workspace: mock.workspace, setInteraction: mock.setInteraction },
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
