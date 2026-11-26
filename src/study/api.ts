import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ConnectionStatus, Interaction, SessionSummary, StudyBlock, StudySession } from "./types";

export function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const e = error as { message: unknown; field?: string };
    return `${e.field ? `${e.field}: ` : ""}${String(e.message)}`;
  }
  return String(error);
}
export const studyRequest = <T,>(operation: string, args: Record<string, unknown> = {}) => invoke<T>("study_request", { operation, arguments: args });
export const studyApi = {
  list: () => studyRequest<SessionSummary[]>("study_list_sessions"),
  get: (sessionId: string) => studyRequest<StudySession>("study_get_session", { sessionId }),
  workspace: (sessionId: string) => studyRequest<{ session: StudySession; interactions: Interaction[]; canUndo: boolean }>("study_get_workspace", { sessionId }),
  create: (title: string) => studyRequest<StudySession>("study_create_session", { title, requestId: crypto.randomUUID() }),
  rename: (sessionId: string, title: string) => studyRequest<StudySession>("study_rename_session", { sessionId, title }),
  remove: (sessionId: string) => studyRequest("study_delete_session", { sessionId }),
  undo: (session: StudySession) => studyRequest<StudySession>("study_undo", { sessionId: session.id, expectedRevision: session.revision, requestId: crypto.randomUUID() }),
  interactions: (sessionId: string) => studyRequest<Interaction[]>("study_get_interactions", { sessionId }),
  setInteraction: (sessionId: string, responseId: string, block: StudyBlock, value: number | boolean) => studyRequest("study_set_interaction", { sessionId, responseId, blockId: block.id, definition: block, value }),
  connection: () => invoke<ConnectionStatus>("study_connection_status"),
  setConnection: (enabled: boolean) => invoke<ConnectionStatus>(enabled ? "study_connection_start" : "study_connection_stop"),
};
export const subscribeStudyChanges = (listener: (event: { sessionId: string; revision: number }) => void) => listen<{ sessionId: string; revision: number }>("study-session-changed", event => listener(event.payload));
