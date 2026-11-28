import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { errorMessage, studyApi, subscribeStudyChanges } from "./api";
import { recall, remember } from "../ui";
import type { Interaction, SessionSummary, StudyBlock, StudySession } from "./types";

type Draft = Interaction & { sessionId: string; error?: string };
// Keep failed drafts and write ordering across workspace changes/remounts.
const drafts = new Map<string, Draft>();
const deleting = new Set<string>();
let writes: Promise<unknown> = Promise.resolve();
let interactionCommits = 0;
let draftVersion = 0;
const draftListeners = new Set<() => void>();
const notifyDrafts = () => { draftVersion++; for (const listener of draftListeners) listener(); };
const subscribeDrafts = (listener: () => void) => { draftListeners.add(listener); return () => { draftListeners.delete(listener); }; };
const keyFor = (sid: string, rid: string, bid: string) => JSON.stringify([sid, rid, bid]);
// Last loaded copy of each session: switching back shows it at once while the fresh load runs.
const seen = new Map<string, Awaited<ReturnType<typeof studyApi.workspace>>>();
const sameDefinition = (a: StudyBlock, b: StudyBlock) => JSON.stringify(a) === JSON.stringify(b);

function mergeSessionDrafts(sid: string, base: Awaited<ReturnType<typeof studyApi.workspace>>) {
  const merged = [...base.interactions];
  let changed = false;
  for (const [key, draft] of drafts) {
    if (draft.sessionId !== sid) continue;
    const block = base.session.responses.find(r => r.id === draft.responseId)?.blocks.find(b => b.id === draft.blockId);
    if (!block || !sameDefinition(block, draft.definition)) { drafts.delete(key); changed = true; continue; }
    const index = merged.findIndex(i => i.responseId === draft.responseId && i.blockId === draft.blockId);
    if (index < 0) merged.push(draft); else merged[index] = draft;
  }
  if (changed) notifyDrafts();
  return merged;
}

export function useStudySessions() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [session, setSession] = useState<StudySession>();
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [selected, setSelected] = useState(() => recall("study-selected-session"));
  const [loading, setLoading] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [listReady, setListReady] = useState(false);
  const [subscriptionAttempt, setSubscriptionAttempt] = useState(0);
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [loadError, setLoadError] = useState("");
  const draftSnap = useSyncExternalStore(subscribeDrafts, () => draftVersion, () => 0);
  const interactionError = useMemo(
    () => [...drafts.values()].find(d => d.sessionId === selected && d.error)?.error || "",
    [draftSnap, selected],
  );
  const selectedRef = useRef(selected);
  const generation = useRef(0);
  const listGeneration = useRef(0);
  const active = useRef(false);

  const select = useCallback((sid: string) => {
    if (selectedRef.current === sid) return;
    selectedRef.current = sid;
    generation.current++;
    const cached = seen.get(sid);
    const merged = cached ? mergeSessionDrafts(sid, cached) : [];
    setError("");
    setLoadError("");
    setSelected(sid); setSession(cached?.session); setInteractions(merged);
    setCanUndo(cached?.canUndo ?? false);
    remember("study-selected-session", sid);
  }, []);
  const hydrate = useCallback((created: StudySession) => {
    const entry = { session: created, interactions: [], canUndo: false };
    seen.set(created.id, entry);
    selectedRef.current = created.id;
    generation.current++;
    setError("");
    setLoadError("");
    setSelected(created.id);
    setSession(created);
    setInteractions([]);
    setCanUndo(false);
    setLoading(false);
    remember("study-selected-session", created.id);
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
      const merged = mergeSessionDrafts(sid, next);
      seen.set(sid, { ...next, interactions: merged });
      setLoadError("");
      setSession(next.session); setInteractions(merged);
      setCanUndo(next.canUndo);
    } catch (e) { if (active.current && version === generation.current) setLoadError(errorMessage(e)); }
    finally { if (active.current && version === generation.current) setLoading(false); }
  }, []);
  const refreshList = useCallback(async () => {
    const version = ++listGeneration.current;
    try {
      const next = await studyApi.list();
      if (!active.current || version !== listGeneration.current) return;
      const validIds = new Set(next.map(s => s.id));
      for (const id of seen.keys()) if (!validIds.has(id)) seen.delete(id);
      let pruned = false;
      for (const [key, draft] of drafts) {
        if (!validIds.has(draft.sessionId)) { drafts.delete(key); pruned = true; }
      }
      if (pruned) notifyDrafts();
      setListError("");
      setSessions(next);
      if (!next.some(s => s.id === selectedRef.current)) {
        select(next[0]?.id || "");
        if (!next.length) setLoading(false);
      }
      setListReady(true);
    } catch (e) { if (active.current && version === listGeneration.current) { setListError(errorMessage(e)); setLoading(false); } }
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
  useEffect(() => { if (subscribed && listReady && selected) void load(selected); }, [subscribed, listReady, selected, load]);

  const saveDraft = useCallback((draft: Draft) => {
    const key = keyFor(draft.sessionId, draft.responseId, draft.blockId);
    writes = writes.catch(() => {}).then(async () => {
      if (drafts.get(key) !== draft) return;
      try {
        await studyApi.setInteraction(draft.sessionId, draft.responseId, draft.definition, draft.value);
        interactionCommits++;
        if (drafts.get(key) === draft) {
          drafts.delete(key);
          const cached = seen.get(draft.sessionId);
          if (cached) {
            const nextInteractions = [...cached.interactions.filter(i => i.responseId !== draft.responseId || i.blockId !== draft.blockId), { responseId: draft.responseId, blockId: draft.blockId, definition: draft.definition, value: draft.value }];
            seen.set(draft.sessionId, { ...cached, interactions: nextInteractions });
          }
          notifyDrafts();
        }
      } catch (e) {
        if (drafts.get(key) === draft) {
          const code = e && typeof e === "object" && "code" in e ? (e as { code?: unknown }).code : undefined;
          if (code === "conflict" || code === "not_found") {
            drafts.delete(key);
            notifyDrafts();
            if (selectedRef.current === draft.sessionId) void load(draft.sessionId);
          } else {
            draft.error = `Interaction not saved: ${errorMessage(e)}`;
            notifyDrafts();
          }
        }
      }
    });
  }, [load]);
  const setInteraction = useCallback((responseId: string, block: StudyBlock, value: number | boolean, sessionId = selectedRef.current) => {
    if (!sessionId || deleting.has(sessionId)) return;
    const draft: Draft = { sessionId, responseId, blockId: block.id, definition: block, value };
    drafts.set(keyFor(sessionId, responseId, block.id), draft);
    notifyDrafts();
    const cached = seen.get(sessionId);
    if (cached) {
      seen.set(sessionId, { ...cached, interactions: [...cached.interactions.filter(i => i.responseId !== responseId || i.blockId !== block.id), draft] });
    }
    if (selectedRef.current === sessionId) {
      setInteractions(previous => [...previous.filter(i => i.responseId !== responseId || i.blockId !== block.id), draft]);
    }
    saveDraft(draft);
  }, [saveDraft]);
  const refresh = useCallback(async () => {
    setError("");
    if (!subscribed) { setSubscriptionAttempt(attempt => attempt + 1); return; }
    const sid = selectedRef.current;
    await Promise.all([refreshList(), sid ? load(sid) : undefined]);
  }, [load, refreshList, subscribed]);
  const retry = useCallback(async () => {
    const sid = selectedRef.current;
    for (const draft of drafts.values()) {
      if (draft.sessionId === sid && draft.error) { draft.error = undefined; saveDraft(draft); }
    }
    notifyDrafts();
    await refresh();
  }, [refresh, saveDraft]);
  const remove = useCallback(async (sid: string) => {
    if (deleting.has(sid)) return;
    deleting.add(sid);
    const removeSession = writes.catch(() => {}).then(() => studyApi.remove(sid));
    writes = removeSession;
    try {
      await removeSession;
      seen.delete(sid);
      let changed = false;
      for (const [key, draft] of drafts) if (draft.sessionId === sid) { drafts.delete(key); changed = true; }
      if (changed) notifyDrafts();
      if (selectedRef.current === sid) {
        selectedRef.current = "";
        generation.current++;
        setSelected(""); setSession(undefined); setInteractions([]); setCanUndo(false);
        remember("study-selected-session", "");
      }
      await refreshList();
    } finally {
      deleting.delete(sid);
    }
  }, [refreshList]);
  const rename = useCallback(async (sid: string, title: string) => {
    const next = await studyApi.rename(sid, title);
    const cached = seen.get(sid);
    if (cached) seen.set(sid, { ...cached, session: { ...cached.session, title: next.title } });
    if (selectedRef.current === sid) setSession(s => s && { ...s, title: next.title });
    await Promise.all([refreshList(), selectedRef.current === sid ? load(sid) : undefined]);
  }, [load, refreshList]);
  return { sessions, session, interactions, canUndo, selected, select, hydrate, loading, error: error || loadError || listError || interactionError, setError, setInteraction, refresh, retry, refreshList, remove, rename };
}
