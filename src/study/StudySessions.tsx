import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { StudySession } from "./types";
import { ContextMenu } from "../components/interior/context-menu";
import { Modal } from "../components/interior/modal";
import { field, ghost, primary, recall, remember } from "../ui";
import { ConnectionPanel } from "./ConnectionPanel";
import { errorMessage, studyApi } from "./api";
import { StudyBlockView } from "./StudyBlock";
import { useStudySessions } from "./useStudySessions";

// Plain-text copy of a session: markdown as-is, other blocks flattened to readable Markdown.
export function sessionMarkdown(session: StudySession): string {
  const nl = "\n", letter = (i: number) => String.fromCharCode(65 + i);
  const parts = [`# ${session.title}`];
  for (const r of session.responses) {
    parts.push(`## ${r.title}`);
    if (r.prompt) parts.push("> " + r.prompt.split(nl).join(nl + "> "));
    for (const b of r.blocks) {
      if (b.type === "markdown") parts.push(b.body);
      else if (b.type === "diagram") parts.push(["```mermaid", b.source, "```"].join(nl));
      else if (b.type === "quiz") parts.push([`**Q:** ${b.question}`, "", ...b.choices.map((c, i) => `${letter(i)}. ${c}`), "", `**Answer:** ${letter(b.answer)}. ${b.explanation}`].join(nl));
      else if (b.type === "reveal") parts.push(`**${b.label}**${nl}${nl}${b.body}`);
      else if (b.type === "slider") parts.push([`**${b.label}** (${b.minLabel ?? b.min} – ${b.maxLabel ?? b.max})`, ...(b.description ? ["", b.description] : [])].join(nl));
      else if (b.type === "html") parts.push(`*[Interactive: ${b.title}]*`);
    }
  }
  return parts.join(nl + nl) + nl;
}

const SidebarIcon = () => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="2" /><path d="M5.5 2v12M11 6 9 8l2 2" /></svg>;

export function StudySessions() {
  const workspace = useStudySessions();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try { const session = await studyApi.create(title.trim()); workspace.hydrate(session); setTitle(""); void workspace.refreshList(); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  const [collapsed, setCollapsed] = useState(() => recall("study-shelf-collapsed") === "1");
  const page = useRef<HTMLElement>(null);
  const pageLeft = useRef<number | null>(null); // page position before a toggle, for the FLIP slide
  const toggleShelf = () => {
    pageLeft.current = page.current?.getBoundingClientRect().left ?? null;
    setCollapsed(c => { remember("study-shelf-collapsed", c ? "0" : "1"); return !c; });
  };
  // The page reflows to its new width once, then slides from where it was using only transform (no per-frame re-wrap).
  useLayoutEffect(() => {
    const el = page.current, before = pageLeft.current;
    pageLeft.current = null;
    if (!el || before === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dx = before - el.getBoundingClientRect().left;
    if (dx) el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.23, 1, .32, 1)" });
  }, [collapsed]);
  const shelfToggle = <button type="button" className="study-shelf-toggle" onClick={toggleShelf} aria-label={collapsed ? "Show sessions" : "Hide sessions"} aria-expanded={!collapsed} title={collapsed ? "Show sessions" : "Hide sessions"}><SidebarIcon /></button>;
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [newTitle, setNewTitle] = useState("");
  async function rename() {
    if (!renaming || !newTitle.trim()) return;
    const target = renaming;
    setRenaming(null);
    try { await workspace.rename(target.id, newTitle.trim()); }
    catch (e) { workspace.setError(errorMessage(e)); }
  }
  async function copy(text: string | Promise<string>) {
    try {
      const value = typeof text === "string" ? text : await text;
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("Clipboard access denied");
      }
    } catch (e) { workspace.setError(`Copy failed: ${errorMessage(e)}`); }
  }
  const menuFor = (s: { id: string; title: string }) => [
    { id: "rename", label: "Rename…", onSelect: () => { setNewTitle(s.title); setRenaming(s); } },
    { id: "markdown", label: "Copy as Markdown", onSelect: () => void copy(s.id === workspace.session?.id ? sessionMarkdown(workspace.session) : studyApi.get(s.id).then(sessionMarkdown)) },
    { id: "copy-id", label: "Copy ID for agent", onSelect: () => void copy(s.id) },
    { id: "sep", type: "separator" as const },
    { id: "delete", label: "Delete session", onSelect: () => { setDoomed(s); setAsking(true); } },
  ];
  const [doomed, setDoomed] = useState<{ id: string; title: string } | null>(null); // session awaiting delete confirmation
  const [asking, setAsking] = useState(false); // separate flag so the title survives the close animation
  async function remove() {
    if (!doomed || busy) return;
    setAsking(false);
    setBusy(true);
    try { await workspace.remove(doomed.id); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function undo() {
    if (!workspace.session || !workspace.canUndo) return;
    setBusy(true);
    try { await studyApi.undo(workspace.session); await workspace.refresh(); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  // Rendering blocks stringifies each one (keys, interaction matching); keep it off unrelated re-renders like typing or the shelf toggle.
  const { session, interactions, setInteraction } = workspace;
  const responses = useMemo(() => session?.responses.map(response => <article className="study-response" key={JSON.stringify([session.id, response.id])}>{response.prompt && <blockquote className="study-prompt">{response.prompt}</blockquote>}<h3>{response.title}</h3><div className="study-blocks">{response.blocks.map(block => {
    const interaction = interactions.find(i => i.responseId === response.id && i.blockId === block.id && JSON.stringify(i.definition) === JSON.stringify(block));
    return <StudyBlockView key={block.id} block={block} state={interaction?.value} onStateChange={value => setInteraction(response.id, block, value, session.id)} />;
  })}</div></article>), [session, interactions, setInteraction]);
  return <div className="study-workspace">
    <ConnectionPanel />
    <div className={`study-session-layout ${collapsed ? "is-collapsed" : ""}`}>{shelfToggle}<aside className="study-session-shelf" inert={collapsed}>
      <span className="nerd-shelf-heading">STUDY SESSIONS</span>
      <form onSubmit={e => { e.preventDefault(); void create(); }}><input className={field} aria-label="New session title" value={title} onChange={e => setTitle(e.target.value)} placeholder="A topic to explore" maxLength={120} /><button className={ghost} disabled={busy || !title.trim()}>+ New session</button></form>
      <nav aria-label="Study sessions">{workspace.sessions.map(s => <ContextMenu key={s.id} className="grid rounded-[9px]" label={`${s.title} options`} items={menuFor(s)}><button aria-current={workspace.selected === s.id ? "page" : undefined} className={`nerd-note-item ${workspace.selected === s.id ? "is-selected" : ""}`} onClick={() => workspace.select(s.id)}><span>{s.title}</span><small>{s.responseCount} {s.responseCount === 1 ? "response" : "responses"}</small></button></ContextMenu>)}</nav>
    </aside><main className="study-session-page" ref={page}>
      {workspace.error && <div className="study-error" role="alert">{workspace.error} <button className={ghost} onClick={workspace.retry}>Retry</button></div>}
      {workspace.session ? <><header className="study-session-heading"><div><span className="nerd-hint">A PLACE TO UNDERSTAND</span><h2>{workspace.session.title}</h2></div><button className={ghost} disabled={busy || !workspace.canUndo} onClick={() => void undo()}>Undo agent edit</button></header>
        {!workspace.session.responses.length && <div className="study-session-empty"><h3>The room is ready.</h3><p>Ask your connected agent to create a lesson in “{workspace.session.title}”. Explanations, diagrams, and interactive visuals will appear together here.</p></div>}
        {responses}
      </> : workspace.loading ? <p className="study-session-empty" role="status">Opening study sessions…</p> : <div className="study-session-empty"><h2>Make an idea tangible.</h2><p>Create a session or connect an agent. Each response can bring together a short explanation, a diagram, a question, and something to try.</p><p className="nerd-hint">Use the desktop app for local storage and agent connections.</p></div>}
    </main></div>
    <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename session" showClose={false} maxWidth={360}
      footer={<><button className={ghost} onClick={() => setRenaming(null)}>Cancel</button><button className={primary} disabled={!newTitle.trim()} onClick={() => void rename()}>Rename</button></>}>
      <form onSubmit={e => { e.preventDefault(); void rename(); }}><input className={`${field} w-full`} aria-label="Session title" value={newTitle} onChange={e => setNewTitle(e.target.value)} maxLength={120} autoFocus /></form>
    </Modal>
    <Modal open={asking} onClose={() => setAsking(false)} title={`Delete “${doomed?.title}”?`} description="This can't be undone." showClose={false} maxWidth={360}
      footer={<><button className={ghost} onClick={() => setAsking(false)}>Cancel</button><button className={primary} disabled={busy} onClick={() => void remove()}>Delete session</button></>} />
  </div>;
}
