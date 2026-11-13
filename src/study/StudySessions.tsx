import { useState } from "react";
import { ContextMenu } from "../components/interior/context-menu";
import { Modal } from "../components/interior/modal";
import { field, ghost, primary } from "../ui";
import { ConnectionPanel } from "./ConnectionPanel";
import { errorMessage, studyApi } from "./api";
import { StudyBlockView } from "./StudyBlock";
import { useStudySessions } from "./useStudySessions";

export function StudySessions() {
  const workspace = useStudySessions();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!title.trim()) return;
    setBusy(true);
    try { const session = await studyApi.create(title.trim()); workspace.select(session.id); setTitle(""); void workspace.refreshList(); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  const [doomed, setDoomed] = useState<{ id: string; title: string } | null>(null); // session awaiting delete confirmation
  const [asking, setAsking] = useState(false); // separate flag so the title survives the close animation
  async function remove() {
    if (!doomed) return;
    setAsking(false);
    setBusy(true);
    try { await workspace.remove(doomed.id); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function undo() {
    if (!workspace.session) return;
    setBusy(true);
    try { await studyApi.undo(workspace.session); workspace.retry(); }
    catch (e) { workspace.setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  return <div className="study-workspace">
    <ConnectionPanel />
    <div className="study-session-layout"><aside className="study-session-shelf">
      <span className="nerd-shelf-heading">STUDY SESSIONS</span>
      <form onSubmit={e => { e.preventDefault(); void create(); }}><input className={field} aria-label="New session title" value={title} onChange={e => setTitle(e.target.value)} placeholder="A topic to explore" maxLength={120} /><button className={ghost} disabled={busy || !title.trim()}>+ New session</button></form>
      <nav aria-label="Study sessions">{workspace.sessions.map(s => <ContextMenu key={s.id} className="grid rounded-[9px]" label={`${s.title} options`} items={[{ id: "delete", label: "Delete session", onSelect: () => { setDoomed(s); setAsking(true); } }]}><button aria-current={workspace.selected === s.id ? "page" : undefined} className={`nerd-note-item ${workspace.selected === s.id ? "is-selected" : ""}`} onClick={() => workspace.select(s.id)}><span>{s.title}</span><small>{s.responseCount} {s.responseCount === 1 ? "response" : "responses"}</small></button></ContextMenu>)}</nav>
    </aside><main className="study-session-page">
      {workspace.error && <div className="study-error" role="alert">{workspace.error} <button className={ghost} onClick={workspace.retry}>Retry</button></div>}
      {workspace.session ? <><header className="study-session-heading"><div><span className="nerd-hint">A PLACE TO UNDERSTAND</span><h2>{workspace.session.title}</h2></div><button className={ghost} disabled={busy || workspace.session.revision === 0} onClick={() => void undo()}>Undo agent edit</button></header>
        {!workspace.session.responses.length && <div className="study-session-empty"><h3>The room is ready.</h3><p>Ask your connected agent to create a lesson in “{workspace.session.title}”. Explanations, diagrams, and interactive visuals will appear together here.</p></div>}
        {workspace.session.responses.map(response => <article className="study-response" key={response.id}>{response.prompt && <blockquote className="study-prompt">{response.prompt}</blockquote>}<h3>{response.title}</h3><div className="study-blocks">{response.blocks.map(block => {
          const interaction = workspace.interactions.find(i => i.responseId === response.id && i.blockId === block.id && JSON.stringify(i.definition) === JSON.stringify(block));
          return <StudyBlockView key={block.id} block={block} state={interaction?.value} onStateChange={value => workspace.setInteraction(response.id, block, value)} />;
        })}</div></article>)}
      </> : workspace.loading ? <p className="study-session-empty" role="status">Opening study sessions…</p> : <div className="study-session-empty"><h2>Make an idea tangible.</h2><p>Create a session or connect an agent. Each response can bring together a short explanation, a diagram, a question, and something to try.</p><p className="nerd-hint">Use the desktop app for local storage and agent connections.</p></div>}
    </main></div>
    <Modal open={asking} onClose={() => setAsking(false)} title={`Delete “${doomed?.title}”?`} description="This can't be undone." showClose={false} maxWidth={360}
      footer={<><button className={ghost} onClick={() => setAsking(false)}>Cancel</button><button className={primary} onClick={() => void remove()}>Delete session</button></>} />
  </div>;
}
