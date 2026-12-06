import { useEffect, useMemo, useRef, useState } from "react";
import { dueLabel, getKv, setKv } from "./db";
import { NotePreview } from "./NotePreview";
import { dueCards, extractCards, intervalLabel, parseReviewState, rate, type Rating, type ReviewState } from "./flashcards";
import { ghost, primary, useToday } from "./ui";

const KEY = "nerd_review_v1";
const RATINGS: { value: Rating; label: string }[] = [
  { value: "again", label: "Again" },
  { value: "hard", label: "Hard" },
  { value: "good", label: "Good" },
  { value: "easy", label: "Easy" },
];

export function Review({ notes, openNote }: { notes: { id: string; title: string; body: string }[]; openNote: (id: string) => void }) {
  const today = useToday();
  const [state, setState] = useState<ReviewState>();
  const [error, setError] = useState("");
  const [queue, setQueue] = useState<string[] | null>(null); // card keys left in this session
  const [revealed, setRevealed] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const stateRef = useRef<ReviewState>({});
  const cards = useMemo(() => extractCards(notes), [notes]);
  const byKey = useMemo(() => new Map(cards.map(c => [c.key, c])), [cards]);

  useEffect(() => {
    let active = true;
    getKv(KEY).then(raw => {
      if (!active) return;
      stateRef.current = parseReviewState(raw);
      setState(stateRef.current);
    }).catch(e => { if (active) setError(`Could not load review progress: ${e}`); });
    return () => { active = false; };
  }, []);

  const due = state ? dueCards(cards, state, today) : [];
  const fresh = due.filter(c => !state?.[c.key]).length;
  const nextDue = state && cards.map(c => state[c.key]?.due).filter((d): d is string => !!d && d > today).sort()[0];
  const current = queue?.map(k => byKey.get(k)).find(Boolean);

  function start() {
    setQueue(due.map(c => c.key));
    setRevealed(false);
    setReviewed(0);
  }

  function grade(rating: Rating) {
    if (!current) return;
    const next = { ...stateRef.current, [current.key]: rate(stateRef.current[current.key], rating, today) };
    stateRef.current = next;
    setState(next);
    setKv(KEY, JSON.stringify(next)).then(() => setError(""), e => setError(`Could not save review progress: ${e}`));
    setQueue(q => {
      const rest = (q ?? []).filter(k => k !== current.key && byKey.has(k));
      return rating === "again" ? [...rest, current.key] : rest; // missed cards come back this session
    });
    setRevealed(false);
    setReviewed(n => n + 1);
  }

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.ctrlKey || e.altKey || e.metaKey || target.closest?.("input, textarea, select, [contenteditable]")) return;
      // A focused button keeps its own Space/Enter behaviour.
      if (!revealed && (e.key === " " || e.key === "Enter") && !target.closest?.("button, a")) { e.preventDefault(); setRevealed(true); }
      else if (revealed && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(RATINGS[Number(e.key) - 1].value); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (error && !state) return <div className="nerd-review"><p role="alert" className="text-sm text-red-600">{error}</p></div>;
  if (!state) return <div className="nerd-review"><p className="nerd-hint" role="status">Loading review…</p></div>;

  if (current) {
    const preview = (r: Rating) => intervalLabel(Math.max(0, rate(state[current.key], r, today).interval));
    return <div className="nerd-review">
      <p className="nerd-hint" role="status">{queue!.length} left · {reviewed} reviewed</p>
      <article className="nerd-review-card" aria-label="Flashcard">
        <NotePreview body={current.front} openNote={() => {}} />
        {revealed && <><hr /><NotePreview body={current.back} openNote={() => {}} /></>}
      </article>
      {revealed
        ? <div className="nerd-review-ratings" role="group" aria-label="How well did you remember?">{RATINGS.map((r, i) =>
          <button key={r.value} className={r.value === "good" ? primary : ghost} onClick={() => grade(r.value)}>
            {r.label} <small>{r.value === "again" ? "now" : preview(r.value)} · {i + 1}</small>
          </button>)}</div>
        : <button className={primary} onClick={() => setRevealed(true)}>Show answer <small>Space</small></button>}
      <div className="flex items-center justify-between gap-3">
        <button className={ghost} onClick={() => openNote(current.noteId)}>From “{current.noteTitle}”</button>
        <button className={ghost} onClick={() => setQueue(null)}>End review</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>;
  }

  return <div className="nerd-review">
    {queue && reviewed > 0 && <p role="status">Session done. You reviewed {reviewed} {reviewed === 1 ? "card" : "cards"}.</p>}
    <h2>{due.length ? `${due.length} ${due.length === 1 ? "card" : "cards"} to review` : cards.length ? "All caught up." : "No flashcards yet."}</h2>
    <p className="nerd-hint">
      {cards.length
        ? `${cards.length} cards across your notes · ${fresh} new${!due.length && nextDue ? ` · next review ${dueLabel(nextDue, today)}` : ""}`
        : "Write a line like  Mitochondria :: the cell's power plant  in any note. Each one becomes a card, and reviews space out as you remember it."}
    </p>
    {due.length > 0 && <button className={`${primary} self-start`} onClick={start}>Start review</button>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </div>;
}
