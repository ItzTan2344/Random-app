import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { errorMessage, studyApi, subscribeStudyChanges } from "./api";
import { recall, remember } from "../ui";
import type { Interaction, SessionSummary, StudyBlock, StudySession } from "./types";

type Draft = Interaction & { sessionId: string; error?: string };
// Keep failed drafts and write ordering across workspace changes/remounts.
const drafts = new Map<string, Draft>();
let writes: Promise<unknown> = Promise.resolve();
let interactionCommits = 0;
const draftListeners = new Set<() => void>();
const notifyDrafts = () => { for (const listener of draftListeners) listener(); };
const subscribeDrafts = (listener: () => void) => { draftListeners.add(listener); return () => { draftListeners.delete(listener); }; };
const draftError = () => [...drafts.values()].find(d => d.error)?.error || "";
const keyFor = (sid: string, rid: string, bid: string) => JSON.stringify([sid, rid, bid]);
// Last loaded copy of each session: switching back shows it at once while the fresh load runs.
const seen = new Map<string, Awaited<ReturnType<typeof studyApi.workspace>>>();
const sameDefinition = (a: StudyBlock, b: StudyBlock) => JSON.stringify(a) === JSON.stringify(b);

export function useStudySessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [session, setSession] = useState<StudySession>();
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [selected, setSelected] = useState(() => recall("study-selected-session"));
  const [loading, setLoading] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [subscriptionAttempt, setSubscriptionAttempt] = useState(0);
  const [error, setError] = useState("");
  const interactionError = useSyncExternalStore(subscribeDrafts, draftError, () => "");
  const selectedRef = useRef(selected);
  const generation = useRef(0);
  const listGeneration = useRef(0);
  const active = useRef(false);

  const select = useCallback((sid: string) => {
    if (selectedRef.current === sid) return;
    selectedRef.current = sid;
    generation.current++;
    const cached = seen.get(sid);
    setSelected(sid); setSession(cached?.session); setInteractions(cached?.interactions ?? []);
    setCanUndo(cached?.canUndo ?? false);
    remember("study-selected-session", sid);
  }, []);
  const load = useCallback(async (sid: string) => {
    const version = ++generation.current;
    setLoading(true);
    try {
      let next;
      let commits;
      do {
        commits = interactionCommits;
        next = await studyApi.workspace(sid);
        if (!active.current || version !== generation.current || selectedRef.current !== sid) return;
      } while (commits !== interactionCommits);
      const merged = [...next.interactions];
      for (const [key, draft] of drafts) {
        if (draft.sessionId !== sid) continue;
        const block = next.session.responses.find(r => r.id === draft.responseId)?.blocks.find(b => b.id === draft.blockId);
        if (!block || !sameDefinition(block, draft.definition)) { drafts.delete(key); notifyDrafts(); continue; }
        const index = merged.findIndex(i => i.responseId === draft.responseId && i.blockId === draft.blockId);
        if (index < 0) merged.push(draft); else merged[index] = draft;
      }
      seen.set(sid, { ...next, interactions: merged });
      setSession(next.session); setInteractions(merged);
      setCanUndo(next.canUndo);
    } catch (e) { if (active.current && version === generation.current) setError(errorMessage(e)); }
    finally { if (active.current && version === generation.current) setLoading(false); }
  }, []);
  const refreshList = useCallback(async () => {
    const version = ++listGeneration.current;
    try {
      const next = await studyApi.list();
      if (!active.current || version !== listGeneration.current) return;
      setSessions(next);
      if (!next.some(s => s.id === selectedRef.current)) {
        select(next[0]?.id || "");
        if (!next.length) setLoading(false);
      }
    } catch (e) { if (active.current && version === listGeneration.current) { setError(errorMessage(e)); setLoading(false); } }
  }, [select]);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    subscribeStudyChanges(event => {
      if (cancelled) return;
      void refreshList();
      if (event.sessionId === selectedRef.current) void load(event.sessionId);
    }).then(stop => {
      if (cancelled) { stop(); return; }
      unlisten = stop;
      setSubscribed(true);
      void refreshList();
    }).catch(e => { if (!cancelled) { setError(errorMessage(e)); setLoading(false); } });
    return () => { cancelled = true; active.current = false; generation.current++; listGeneration.current++; unlisten?.(); };
  }, [load, refreshList, subscriptionAttempt]);
  useEffect(() => { if (subscribed && selected) void load(selected); }, [subscribed, selected, load]);

  const saveDraft = useCallback((draft: Draft) => {
    const key = keyFor(draft.sessionId, draft.responseId, draft.blockId);
    writes = writes.catch(() => {}).then(() => studyApi.setInteraction(draft.sessionId, draft.responseId, draft.definition, draft.value)).then(() => {
      interactionCommits++;
      if (drafts.get(key) === draft) { drafts.delete(key); notifyDrafts(); }
    }).catch(e => {
      if (drafts.get(key) === draft) { draft.error = `Interaction not saved: ${errorMessage(e)}`; notifyDrafts(); }
    });
  }, []);
  const setInteraction = useCallback((responseId: string, block: StudyBlock, value: number | boolean) => {
    const sid = selectedRef.current;
    const draft: Draft = { sessionId: sid, responseId, blockId: block.id, definition: block, value };
    drafts.set(keyFor(sid, responseId, block.id), draft);
    notifyDrafts();
    setInteractions(previous => [...previous.filter(i => i.responseId !== responseId || i.blockId !== block.id), draft]);
    saveDraft(draft);
  }, [saveDraft]);
  const retry = useCallback(async () => {
    setError("");
    for (const draft of drafts.values()) if (draft.error) { draft.error = undefined; saveDraft(draft); }
    notifyDrafts();
    if (!subscribed) { setSubscriptionAttempt(attempt => attempt + 1); return; }
    const sid = selectedRef.current;
    await Promise.all([refreshList(), sid ? load(sid) : undefined]);
  }, [load, refreshList, saveDraft, subscribed]);
  const remove = useCallback(async (sid: string) => {
    await studyApi.remove(sid);
    seen.delete(sid);
    for (const [key, draft] of drafts) if (draft.sessionId === sid) drafts.delete(key);
    notifyDrafts();
    await refreshList();
  }, [refreshList]);
  const rename = useCallback(async (sid: string, title: string) => {
    const next = await studyApi.rename(sid, title);
    if (selectedRef.current === sid) setSession(s => s && { ...s, title: next.title });
    await refreshList();
  }, [refreshList]);
  return { sessions, session, interactions, canUndo, selected, select, loading, error: error || interactionError, setError, setInteraction, retry, refreshList, remove, rename };
}
