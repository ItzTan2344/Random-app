import { useSyncExternalStore } from "react";

export type Appearance = {
  theme: "system" | "light" | "dark";
  accent: "forest" | "teal" | "charcoal";
};
export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  accent: "forest",
};
const STORAGE_KEY = "prototype.appearance";
const listeners = new Set<() => void>();
function readAppearance(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return {
      theme: ["system", "light", "dark"].includes(saved?.theme)
        ? saved.theme
        : "system",
      accent: ["forest", "teal", "charcoal"].includes(saved?.accent)
        ? saved.accent
        : "forest",
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}
let appearance = readAppearance();
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
function applyAppearance() {
  document.documentElement.dataset.theme =
    appearance.theme === "system"
      ? systemDark.matches
        ? "dark"
        : "light"
      : appearance.theme;
  document.documentElement.dataset.accent = appearance.accent;
}
// Apply before React mounts so the saved colors are present on the first paint.
applyAppearance();
systemDark.addEventListener("change", applyAppearance);
export function setAppearance(next: Appearance): boolean {
  appearance = next;
  applyAppearance();
  let saved = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    saved = false;
  }
  listeners.forEach((notify) => notify());
  return saved;
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export function useAppearance() {
  return useSyncExternalStore(subscribe, () => appearance);
}
