import { useEffect, useState } from "react";
import { today } from "./db";

// Shared visual tokens. Interior components retain their original behavior.
export const field = "ui-field";
export const primary = "ui-primary";
export const ghost = "ui-ghost";
export const card = "ui-card";
export const chip = "ui-chip";
export const check = "ui-check";

// Small "where was I" preferences. Storage can be unavailable; the app works without it.
export function recall(key: string) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
export function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

// Today's date (YYYY-MM-DD) that rolls over at midnight while a view stays open.
export function useToday() {
  const [date, setDate] = useState(today);
  useEffect(() => {
    const timer = window.setInterval(() => setDate(today()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return date;
}
