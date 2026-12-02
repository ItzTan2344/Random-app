export type WorkspacePreferences = {
  sundayFirst: boolean;
  timerSound: boolean;
  focusMinutes: number;
  breakMinutes: number;
};

export const workspaceDefaults: WorkspacePreferences = {
  sundayFirst: false,
  timerSound: true,
  focusMinutes: 25,
  breakMinutes: 5,
};

const key = "prototype.workspacePreferences";
const listeners = new Set<() => void>();

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function readWorkspacePreferences(): WorkspacePreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    return {
      sundayFirst: stored?.sundayFirst === true,
      timerSound: stored?.timerSound !== false,
      focusMinutes: clampInt(stored?.focusMinutes, 1, 120, workspaceDefaults.focusMinutes),
      breakMinutes: clampInt(stored?.breakMinutes, 1, 60, workspaceDefaults.breakMinutes),
    };
  } catch {
    return workspaceDefaults;
  }
}

export function saveWorkspacePreferences(next: WorkspacePreferences) {
  const normalized: WorkspacePreferences = {
    sundayFirst: next.sundayFirst === true,
    timerSound: next.timerSound !== false,
    focusMinutes: clampInt(next.focusMinutes, 1, 120, workspaceDefaults.focusMinutes),
    breakMinutes: clampInt(next.breakMinutes, 1, 60, workspaceDefaults.breakMinutes),
  };
  try {
    localStorage.setItem(key, JSON.stringify(normalized));
    for (const fn of listeners) fn();
    return true;
  } catch {
    return false;
  }
}

export function subscribeWorkspacePreferences(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
