type Base = { id: string };
export type StudyBlock = Base & (
  | { type: "markdown"; body: string }
  | { type: "diagram"; source: string }
  | { type: "quiz"; question: string; choices: string[]; answer: number; explanation: string }
  | { type: "reveal"; label: string; body: string }
  | { type: "slider"; label: string; min: number; max: number; step: number; value: number; minLabel?: string; maxLabel?: string; description?: string }
  | { type: "html"; title: string; html: string }
);
export type StudyResponse = { id: string; title: string; prompt?: string; blocks: StudyBlock[] };
export type StudySession = { id: string; title: string; revision: number; createdAt: string; updatedAt: string; responses: StudyResponse[] };
export type SessionSummary = Omit<StudySession, "responses"> & { responseCount: number };
export type Interaction = { responseId: string; blockId: string; definition: StudyBlock; value: number | boolean };
export type ConnectionStatus = { enabled: boolean; discoveryPath: string; adapterPath: string; url?: string; agents?: number };
