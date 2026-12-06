import { localDate } from "./db";

export type Card = { key: string; noteId: string; noteTitle: string; front: string; back: string };
export type CardState = { due: string; interval: number; ease: number; reps: number };
export type ReviewState = Record<string, CardState>;
export type Rating = "again" | "hard" | "good" | "easy";

// `Question :: Answer` on its own line. Spaces around `::` keep `std::vector` and `a::b` paths out.
const CARD_RE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(.+?)\s+::\s+(.+?)\s*$/;

export function extractCards(notes: { id: string; title: string; body: string }[]): Card[] {
  const cards: Card[] = [];
  for (const note of notes) {
    const seen = new Set<string>();
    let fence = "";
    for (const line of note.body.split(/\r?\n/)) {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if (marker && (!fence || marker[0] === fence[0] && marker.length >= fence.length)) { fence = fence ? "" : marker; continue; }
      if (fence) continue;
      const m = line.match(CARD_RE);
      if (!m) continue;
      const key = `${note.id}:${m[1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push({ key, noteId: note.id, noteTitle: note.title || "Untitled note", front: m[1], back: m[2] });
    }
  }
  return cards;
}

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + n));
};

// Simplified SM-2: "again" resets and stays due today; the others grow the interval by the card's ease.
export function rate(prev: CardState | undefined, rating: Rating, today: string): CardState {
  const ease = prev?.ease ?? 2.5;
  const reps = prev?.reps ?? 0;
  const interval = prev?.interval ?? 0;
  if (rating === "again") return { due: today, interval: 0, ease: Math.max(1.3, ease - 0.2), reps: 0 };
  let next: number;
  let nextEase = ease;
  if (rating === "hard") { next = Math.max(1, Math.round(interval * 1.2)); nextEase = Math.max(1.3, ease - 0.15); }
  else if (rating === "good") next = reps === 0 ? 1 : reps === 1 ? 3 : Math.round(interval * ease);
  else { next = reps === 0 ? 4 : Math.round(Math.max(1, interval) * ease * 1.3); nextEase = ease + 0.15; }
  next = Math.min(3650, Math.max(1, next));
  return { due: addDays(today, next), interval: next, ease: Math.round(nextEase * 100) / 100, reps: reps + 1 };
}

// Due cards first (oldest first), then cards never reviewed.
export function dueCards(cards: Card[], state: ReviewState, today: string) {
  const due = cards.filter(c => state[c.key] && state[c.key].due <= today).sort((a, b) => state[a.key].due.localeCompare(state[b.key].due));
  return [...due, ...cards.filter(c => !state[c.key])];
}

export function parseReviewState(raw: string): ReviewState {
  if (!raw) return {};
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid review data");
  return data as ReviewState;
}

export const intervalLabel = (days: number) => days < 30 ? `${days}d` : days < 365 ? `${Math.round(days / 30)}mo` : `${Math.round(days / 365)}y`;
