import { useEffect, useRef, useState } from "react";
import { getKv, setKv } from "./db";
import { Whiteboard } from "./Whiteboard";
import { NotePreview } from "./NotePreview";
import { StudySessions } from "./study/StudySessions";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { field, ghost, primary, recall, remember } from "./ui";

type Note = { id: string; title: string; body: string };
const KEY = "nerd_room_notes_v1";
const VIEWS = ["write", "preview", "board", "sessions"] as const;
type View = (typeof VIEWS)[number];
let noteWrites = Promise.resolve();
let queuedNotes: string | null = null; // latest unsaved notes JSON; keystrokes during a write collapse into one follow-up write
const welcome = (): Note => ({ id: crypto.randomUUID(), title: "Welcome to Nerd room", body: "# A little room to understand\n\nA notebook for things you're learning. Write freely, connect ideas, and sketch when words aren't enough.\n\n## Make yourself at home\n\n- Create a note for each topic\n- Connect ideas with [[linked notes]]\n- Use **bold**, *italics*, lists, and fenced code blocks\n- Switch to **Preview** to read your notes\n- Open **Sketch board** for handwritten work\n\n## Draw with text\n\nUse a fenced `mermaid` block to turn an idea into a diagram:\n\n```mermaid\nflowchart LR\n  Question --> Explore\n  Explore --> Understand\n  Understand --> Question\n```\n\n> Tutor connections are coming later. For now, this space is yours.\n" });

export function NerdRoom() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Loading notes…");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(() => { const v = recall("nerd_view") as View; return VIEWS.includes(v) ? v : "write"; });
  useEffect(() => remember("nerd_view", view), [view]);
  useEffect(() => { if (selected) remember("nerd_note", selected); }, [selected]);
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    noteWrites.then(() => getKv(KEY)).then(raw => {
      const data: unknown = raw ? JSON.parse(raw) : [welcome()];
      if (!Array.isArray(data) || !data.every(n => n && typeof n.id === "string" && typeof n.title === "string" && typeof n.body === "string")) throw new Error("Invalid notes data");
      if (active) { setNotes(data); setSelected(data.find(n => n.id === recall("nerd_note"))?.id || data[0]?.id || ""); setReady(true); setStatus("Saved locally"); }
    }).catch(e => { if (active) { setError(`Could not load notes. Open the desktop app to use local storage. ${e}`); setStatus("Notes unavailable"); } });
    return () => { active = false; };
  }, []);
  function update(next: Note[]) {
    setNotes(next);
    setStatus("Saving…");
    const version = ++revision.current;
    // Enqueue immediately so switching workspaces cannot discard a pending debounce.
    const idle = queuedNotes === null;
    queuedNotes = JSON.stringify(next);
    // Enqueue a flush only when none is pending; it always writes the newest text, so fast typing doesn't queue a write per key.
    if (idle) noteWrites = noteWrites.catch(() => {}).then(async () => {
      try { while (queuedNotes !== null) { const raw = queuedNotes; await setKv(KEY, raw); if (queuedNotes === raw) queuedNotes = null; } }
      catch (e) { queuedNotes = null; throw e; }
    });
    noteWrites = noteWrites.then(() => {
      if (version === revision.current) { setStatus("Saved locally"); setError(""); }
    }).catch(e => { setStatus("Not saved"); setError(`Could not save notes: ${e}`); });
  }
  const note = notes.find(n => n.id === selected);
  function create(title = "Untitled note") {
    const next = { id: crypto.randomUUID(), title, body: "" };
    update([...notes, next]); setSelected(next.id); setView("write"); setQuery("");
  }
  function openNote(title: string) {
    const found = notes.find(n => n.title.trim().toLowerCase() === title.toLowerCase());
    if (found) { setSelected(found.id); setView("preview"); } else create(title);
  }
  const backlinks = note ? notes.filter(n => n.id !== note.id && [...n.body.matchAll(/\[\[([^\]\n|]+)(?:\|[^\]\n]+)?\]\]/g)].some(m => m[1].trim().toLowerCase() === note.title.trim().toLowerCase())) : [];
  return <section className={`nerd-room ${view === "sessions" ? "nerd-room-sessions" : ""}`}>
    <aside className="nerd-shelf">
      <div className="nerd-shelf-heading"><span>YOUR NOTES</span><button className={ghost} disabled={!ready} onClick={() => create()} aria-label="Create note">+ New</button></div>
      <input className={field} value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a thought…" aria-label="Search notes" />
      <div className="nerd-note-list">{notes.filter(n => `${n.title} ${n.body}`.toLowerCase().includes(query.toLowerCase())).map(n => <button key={n.id} className={`nerd-note-item ${n.id === selected ? "is-selected" : ""}`} onClick={() => { setSelected(n.id); if (view === "board") setView("write"); }}><span>{n.title || "Untitled note"}</span><small>{n.body.replace(/[#*`>]/g, "").trim().slice(0, 65) || "A fresh page"}</small></button>)}{ready && !notes.length && <p className="nerd-hint">Start with one thing you're curious about.</p>}</div>
      <p className="nerd-shelf-footer">Connect a thought.<br />Follow it somewhere new.</p>
    </aside>
    <div className="nerd-desk">
      <header className="nerd-toolbar"><div className="nerd-view-switch" aria-label="Workspace view">{VIEWS.map(v => <button key={v} className={view === v ? primary : ghost} aria-pressed={view === v} onClick={() => setView(v)}>{v === "board" ? "Sketch board" : v === "sessions" ? "Study sessions" : v === "write" ? "Write" : "Preview"}</button>)}</div>{view !== "sessions" && <span role="status" className="nerd-save-status">{status}</span>}</header>
      {error && view !== "sessions" && <p role="alert" className="px-5 py-2 text-sm text-red-600">{error}</p>}
      {view === "sessions" ? <StudySessions /> : view === "board" ? <div className="nerd-board"><Whiteboard /></div> : note ? <>
        <div className="nerd-page-heading"><span className="nerd-hint">NOTE / {String(notes.findIndex(n => n.id === note.id) + 1).padStart(2, "0")}</span><input aria-label="Note title" value={note.title} onChange={e => update(notes.map(n => n.id === note.id ? { ...n, title: e.target.value } : n))} placeholder="Untitled note" /></div>
        {view === "write" ? <textarea className="nerd-editor" aria-label="Note Markdown" spellCheck value={note.body} onChange={e => update(notes.map(n => n.id === note.id ? { ...n, body: e.target.value } : n))} placeholder="What are you learning? Write in Markdown, link with [[note title]], or add a mermaid diagram." /> : <NotePreview body={note.body} openNote={openNote} />}
        <footer className="nerd-page-footer"><span>{note.body.trim() ? note.body.trim().split(/\s+/).length : 0} words · Markdown</span><HoldToConfirm key={note.id} duration={900} onConfirm={() => { const next = notes.filter(n => n.id !== note.id); update(next); setSelected(next[0]?.id || ""); }}>Delete note</HoldToConfirm></footer>
        <div className="nerd-backlinks"><span className="nerd-hint">LINKED FROM</span>{backlinks.length ? backlinks.map(n => <button className={ghost} key={n.id} onClick={() => { setSelected(n.id); setView("preview"); }}>{n.title || "Untitled note"}</button>) : <p>No backlinks yet. Use [[{note.title || "note title"}]] in another note.</p>}</div>
      </> : <div className="nerd-empty"><h2>A fresh page awaits.</h2><p>Give your next idea a place to live.</p><button className={primary} disabled={!ready} onClick={() => create()}>Create a note</button></div>}
    </div>
  </section>;
}
