import { useCallback, useEffect, useRef, useState } from "react";
import { getKv, setKv } from "./db";
import { Whiteboard } from "./Whiteboard";
import { NotePreview } from "./NotePreview";
import { NoteGraph } from "./NoteGraph";
import { Review } from "./Review";
import { outgoingNoteTitles } from "./noteLinks";
import { StudySessions } from "./study/StudySessions";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";
import { field, ghost, primary, recall, remember } from "./ui";

type Note = { id: string; title: string; body: string };
const KEY = "nerd_room_notes_v1";
const VIEWS = ["write", "split", "preview", "graph", "review", "board", "sessions"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABELS: Record<View, string> = {
  write: "Write",
  split: "Split",
  preview: "Preview",
  graph: "Graph",
  review: "Review",
  board: "Sketch board",
  sessions: "Study sessions",
};
const welcome = (): Note => ({ id: crypto.randomUUID(), title: "Welcome to Nerd room", body: "# A little room to understand\n\nA notebook for things you're learning. Write freely, connect ideas, and sketch when words aren't enough.\n\n## Make yourself at home\n\n- Create a note for each topic\n- Connect ideas with [[linked notes]]\n- Use **bold**, *italics*, lists, and fenced code blocks\n- Switch to **Preview** to read your notes\n- Open **Sketch board** for handwritten work\n\n## Draw with text\n\nUse a fenced `mermaid` block to turn an idea into a diagram:\n\n```mermaid\nflowchart LR\n  Question --> Explore\n  Explore --> Understand\n  Understand --> Question\n```\n\n> Want a tutor? Open **Study sessions** and connect an agent.\n" });

export function NerdRoom({
  intent,
  onIntentHandled,
}: {
  intent?: { kind: "new" | "open"; id?: string; seq: number } | null;
  onIntentHandled?: (seq: number) => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selected, setSelected] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Loading notes…");
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>(() => { const v = recall("nerd_view") as View; return VIEWS.includes(v) ? v : "write"; });
  useEffect(() => remember("nerd_view", view), [view]);
  useEffect(() => { if (selected) remember("nerd_note", selected); }, [selected]);
  const revision = useRef(0);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const handledIntent = useRef<number | null>(null);
  const update = useCallback((next: Note[]) => {
    setNotes(next);
    notesRef.current = next;
    setStatus("Saving…");
    const version = ++revision.current;
    void setKv(KEY, JSON.stringify(next)).then(() => {
      if (version === revision.current) { setStatus("Saved locally"); setError(""); }
    }, e => {
      if (version === revision.current) { setStatus("Not saved"); setError(`Could not save notes: ${e}`); }
    });
  }, []);
  useEffect(() => {
    let active = true;
    remember("nerd_new", "");
    getKv(KEY).then(raw => {
      const data: unknown = raw ? JSON.parse(raw) : [welcome()];
      if (!Array.isArray(data) || !data.every(n => n && typeof n.id === "string" && typeof n.title === "string" && typeof n.body === "string")) throw new Error("Invalid notes data");
      if (!active) return;
      notesRef.current = data;
      setNotes(data);
      setSelected(data.find(n => n.id === recall("nerd_note"))?.id || data[0]?.id || "");
      setReady(true);
      if (raw) setStatus("Saved locally");
      else update(data);
    }).catch(e => { if (active) { setError(`Could not load notes. Open the desktop app to use local storage. ${e}`); setStatus("Notes unavailable"); } });
    return () => { active = false; };
  }, [update]);
  useEffect(() => {
    if (!ready || !intent || handledIntent.current === intent.seq) return;
    handledIntent.current = intent.seq;
    if (intent.kind === "new") {
      const fresh = { id: crypto.randomUUID(), title: "Untitled note", body: "" };
      update([...notesRef.current, fresh]);
      setSelected(fresh.id);
      setView("write");
      setQuery("");
    } else if (intent.kind === "open" && intent.id) {
      if (notesRef.current.some(n => n.id === intent.id)) {
        setQuery("");
        setSelected(intent.id);
        setView("write");
      }
    }
    onIntentHandled?.(intent.seq);
  }, [ready, intent, onIntentHandled, update]);
  const note = notes.find(n => n.id === selected);
  function create(title = "Untitled note") {
    const next = { id: crypto.randomUUID(), title, body: "" };
    update([...notesRef.current, next]); setSelected(next.id); setView("write"); setQuery("");
  }
  const openNote = useCallback((rawTitle: string) => {
    const title = rawTitle.trim();
    if (!title) return;
    const current = notesRef.current;
    const found = current.find(n => n.title.trim().toLowerCase() === title.toLowerCase());
    if (found) { setSelected(found.id); setView("preview"); }
    else {
      const next = { id: crypto.randomUUID(), title, body: "" };
      update([...current, next]); setSelected(next.id); setView("write"); setQuery("");
    }
  }, [update]);
  const targetTitle = note?.title.trim().toLowerCase() ?? "";
  const matchingNotes = notes.filter(n => `${n.title} ${n.body}`.toLowerCase().includes(query.toLowerCase()));
  const backlinks = note && targetTitle ? notes.filter(n => n.id !== note.id && outgoingNoteTitles(n).includes(targetTitle)) : [];
  async function importMarkdown(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!ready || importing || !files.length) return;
    setImporting(true);
    setImportError("");
    try {
      if (files.some(file => !/\.(md|markdown)$/i.test(file.name))) {
        throw new Error("Choose .md or .markdown files.");
      }
      const imported = await Promise.all(files.map(async file => ({
        id: crypto.randomUUID(),
        title: file.name.replace(/\.(md|markdown)$/i, "").trim() || "Untitled note",
        body: await file.text(),
      })));
      if (!input.isConnected) return;
      update([...notesRef.current, ...imported]);
      setSelected(imported[0].id);
      setView("write");
      setQuery("");
    } catch (e) {
      setImportError(`Could not import notes: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setImporting(false);
    }
  }
  function exportMarkdown(n: Note) {
    const title = n.title.trim() || "Untitled note";
    const slug = title.replace(/[<>:"/\\|?*]+/g, "-").replace(/\s+/g, "-").slice(0, 64) || "note";
    const content = n.body.trimStart().startsWith("# ") ? n.body : `# ${title}\n\n${n.body}`;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return <section className={`nerd-room ${view === "sessions" ? "nerd-room-sessions" : ""}`}>
    <aside className="nerd-shelf">
      <div className="nerd-shelf-heading"><span>YOUR NOTES</span><button className={ghost} disabled={!ready} onClick={() => create()} aria-label="Create note">+ New</button></div>
      <input ref={importInput} type="file" accept=".md,.markdown" multiple hidden aria-label="Markdown files" onChange={e => void importMarkdown(e.currentTarget)} />
      <button type="button" className={`${ghost} self-start`} disabled={!ready || importing} onClick={() => importInput.current?.click()}>
        {importing ? "Reading files…" : "Import Markdown"}
      </button>
      {importError && <p role="alert" className="text-sm text-red-600">{importError}</p>}
      <input className={field} value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a thought…" aria-label="Search notes" />
      <div className="nerd-note-list">{matchingNotes.map(n => <button key={n.id} className={`nerd-note-item ${n.id === selected ? "is-selected" : ""}`} onClick={() => { setSelected(n.id); if (view === "board" || view === "graph" || view === "review") setView("write"); }}><span>{n.title || "Untitled note"}</span><small>{n.body.replace(/[#*`>]/g, "").trim().slice(0, 65) || "A fresh page"}</small></button>)}{ready && notes.length > 0 && !matchingNotes.length && <p className="nerd-hint" role="status">No matching notes.</p>}{ready && !notes.length && <p className="nerd-hint">Start with one thing you're curious about.</p>}</div>
      <p className="nerd-shelf-footer">Connect a thought.<br />Follow it somewhere new.</p>
    </aside>
    <div className="nerd-desk">
      <header className="nerd-toolbar"><div className="nerd-view-switch" aria-label="Workspace view">{VIEWS.map(v => <button key={v} className={view === v ? primary : ghost} aria-pressed={view === v} onClick={() => setView(v)}>{VIEW_LABELS[v]}</button>)}</div>{view !== "sessions" && <span role="status" className="nerd-save-status">{status}</span>}</header>
      {error && view !== "sessions" && <p role="alert" className="px-5 py-2 text-sm text-red-600">{error}</p>}
      {view === "sessions" ? <StudySessions /> : view === "board" ? <div className="nerd-board"><Whiteboard /></div> : view === "review" ? <Review notes={notes} openNote={id => { setSelected(id); setView("write"); }} /> : view === "graph" ? <NoteGraph notes={notes} selectedId={selected} onSelectNote={(id) => { setSelected(id); setView("write"); }} onCreateNote={(title) => create(title)} /> : note ? <>
        <div className="nerd-page-heading"><span className="nerd-hint">NOTE / {String(notes.findIndex(n => n.id === note.id) + 1).padStart(2, "0")}</span><input aria-label="Note title" value={note.title} onChange={e => update(notes.map(n => n.id === note.id ? { ...n, title: e.target.value } : n))} placeholder="Untitled note" /></div>
        {view === "write" ? (
          <textarea className="nerd-editor" aria-label="Note Markdown" spellCheck value={note.body} onChange={e => update(notes.map(n => n.id === note.id ? { ...n, body: e.target.value } : n))} placeholder="What are you learning? Write in Markdown, link with [[note title]], or add a mermaid diagram." />
        ) : view === "split" ? (
          <div className="nerd-split">
            <textarea className="nerd-editor" aria-label="Note Markdown" spellCheck value={note.body} onChange={e => update(notes.map(n => n.id === note.id ? { ...n, body: e.target.value } : n))} placeholder="What are you learning? Write in Markdown, link with [[note title]], or add a mermaid diagram." />
            <div className="nerd-split-preview">
              <NotePreview body={note.body} openNote={openNote} />
            </div>
          </div>
        ) : (
          <NotePreview body={note.body} openNote={openNote} />
        )}
        <footer className="nerd-page-footer"><span>{note.body.trim() ? note.body.trim().split(/\s+/).length : 0} words · Markdown</span><div className="flex items-center gap-2"><button type="button" className={ghost} onClick={() => exportMarkdown(note)}>Export .md</button><HoldToConfirm key={note.id} duration={900} onConfirm={() => { const next = notes.filter(n => n.id !== note.id); update(next); setSelected(next[0]?.id || ""); }}>Delete note</HoldToConfirm></div></footer>
        <div className="nerd-backlinks"><span className="nerd-hint">LINKED FROM</span>{backlinks.length ? backlinks.map(n => <button className={ghost} key={n.id} onClick={() => { setSelected(n.id); setView("preview"); }}>{n.title || "Untitled note"}</button>) : <p>No backlinks yet. Use [[{note.title || "note title"}]] in another note.</p>}</div>
      </> : <div className="nerd-empty"><h2>A fresh page awaits.</h2><p>Give your next idea a place to live.</p><button className={primary} disabled={!ready} onClick={() => create()}>Create a note</button></div>}
    </div>
  </section>;
}
