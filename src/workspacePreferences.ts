export type WorkspacePreferences = { sundayFirst: boolean; timerSound: boolean };
export const workspaceDefaults: WorkspacePreferences = { sundayFirst: false, timerSound: true };
const key = "prototype.workspacePreferences";

export function readWorkspacePreferences(): WorkspacePreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    return { sundayFirst: stored?.sundayFirst === true, timerSound: stored?.timerSound !== false };
  } catch {
    return workspaceDefaults;
  }
}

export function saveWorkspacePreferences(next: WorkspacePreferences) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}
