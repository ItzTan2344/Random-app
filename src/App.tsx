import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import {
  CommandPalette,
  type CommandItem,
} from "./components/interior/command-palette";
import { Icon } from "./components/Icon";
import { ghost, recall, remember } from "./ui";
import { getKv, readWorkspaceData, type Task } from "./db";
import { FocusTimer } from "./FocusTimer";
import { setAppearance, useAppearance } from "./appearance";

// Separate chunks keep the study SDK out of the other workspaces.
// Warm them (and Mermaid) once the app is idle, so first visits don't wait on a chunk load.
const warm = () => { for (const load of [() => import("./Today"), () => import("./Settings"), () => import("./Tasks"), () => import("./Calendar"), () => import("./Money"), () => import("./NerdRoom"), () => import("mermaid")]) void load().catch(() => {}); };
if (typeof window !== "undefined") ("requestIdleCallback" in window ? requestIdleCallback(warm, { timeout: 3000 }) : setTimeout(warm, 1500));
const VIEWS = {
  today: lazy(() => import("./Today").then((m) => ({ default: m.Today }))),
  settings: lazy(() =>
    import("./Settings").then((m) => ({ default: m.Settings })),
  ),
  tasks: lazy(() => import("./Tasks").then((m) => ({ default: m.Tasks }))),
  calendar: lazy(() =>
    import("./Calendar").then((m) => ({ default: m.Calendar })),
  ),
  money: lazy(() => import("./Money").then((m) => ({ default: m.Money }))),
  whiteboard: lazy(() =>
    import("./NerdRoom").then((m) => ({ default: m.NerdRoom })),
  ),
};
type Section = keyof typeof VIEWS;
// Today came later, so it takes Alt 0 and the older shortcuts keep their numbers.
const SECTIONS: { value: Section; label: string; key: string }[] = [
  { value: "today", label: "Today", key: "0" },
  { value: "tasks", label: "Tasks", key: "1" },
  { value: "calendar", label: "Calendar", key: "2" },
  { value: "money", label: "Money", key: "3" },
  { value: "whiteboard", label: "Nerd room", key: "4" },
  { value: "settings", label: "Settings", key: "5" },
];
const COMMANDS: CommandItem[] = SECTIONS.map((s) => ({
  id: s.value,
  label: `Go to ${s.label}`,
  keywords:
    s.value === "whiteboard"
      ? "nerd room study draw notes markdown notebook"
      : s.value === "money"
        ? "spending budget expense"
        : s.value === "settings"
          ? "customization appearance theme accent color"
          : s.value === "today"
            ? "home dashboard due agenda"
            : undefined,
  shortcut: ["Alt", s.key],
}));
const ACTIONS: CommandItem[] = [
  { id: "action:new-task", label: "New task", keywords: "add todo capture" },
  { id: "action:new-note", label: "New note", keywords: "write notebook nerd room" },
  { id: "action:theme", label: "Toggle light / dark mode", keywords: "theme appearance dark light" },
];

type NoteIntent = { kind: "new" | "open"; id?: string; seq: number };
type TaskIntent = { id: number; seq: number };

class WorkspaceErrorBoundary extends Component<
  { resetKey: string; onRetry: () => void; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }
  render() {
    if (this.state.error) {
      return (
        <div role="alert" className="loading-state space-y-3">
          <p>This workspace could not be displayed: {this.state.error.message}</p>
          <button
            className={ghost}
            onClick={() => {
              this.setState({ error: null });
              this.props.onRetry();
            }}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [section, setSection] = useState<Section>(() => {
    const saved = recall("section");
    return Object.prototype.hasOwnProperty.call(VIEWS, saved) ? (saved as Section) : "today";
  });
  useEffect(() => remember("section", section), [section]);
  const [palette, setPalette] = useState(false);
  const [paletteSession, setPaletteSession] = useState(0);
  const [found, setFound] = useState<CommandItem[]>([]); // open tasks and notes, searchable from the palette
  const [visit, setVisit] = useState(0); // bumped to reopen a workspace on a picked note
  const [noteIntent, setNoteIntent] = useState<NoteIntent | null>(null);
  const [taskIntent, setTaskIntent] = useState<TaskIntent | null>(null);
  const intentSequence = useRef(0);
  const lastFocused = useRef<HTMLElement | null>(null);
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const appearance = useAppearance();
  useEffect(() => {
    if (section !== "whiteboard") setNoteIntent(null);
    if (section !== "tasks") setTaskIntent(null);
  }, [section]);
  const openPalette = useCallback(() => {
    lastFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFound([]);
    setPalette(true);
  }, []);
  const dismissPalette = useCallback(() => {
    setPalette(false);
    // Remove exiting commands from keyboard and assistive technology immediately.
    setPaletteSession((s) => s + 1);
    const prev = lastFocused.current;
    lastFocused.current = null;
    requestAnimationFrame(() => {
      if (prev?.isConnected) prev.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    if (!palette) return;
    // The palette's own autoFocus only fires when it mounts (closed), so focus the box on open.
    document.querySelector<HTMLInputElement>(".command-surface input")?.focus({ preventScroll: true });
    let active = true;
    (async () => {
      let taskItems: CommandItem[] = [];
      let noteItems: CommandItem[] = [];
      try {
        const tasks = await readWorkspaceData<Task[]>(
          "SELECT * FROM tasks WHERE done = 0 ORDER BY due IS NULL, due, id",
        );
        taskItems = tasks.map((t) => ({ id: `task:${t.id}`, label: t.title, hint: "Task" }));
      } catch {
        taskItems = [];
      }
      try {
        const raw = await getKv("nerd_room_notes_v1");
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          noteItems = parsed
            .filter(
              (n): n is { id: string; title: string } =>
                !!n && typeof n === "object" && typeof (n as { id?: unknown }).id === "string" && typeof (n as { title?: unknown }).title === "string",
            )
            .map((n) => ({ id: `note:${n.id}`, label: n.title || "Untitled note", hint: "Note" }));
        }
      } catch {
        noteItems = [];
      }
      if (active) setFound([...taskItems, ...noteItems]);
    })();
    return () => {
      active = false;
    };
  }, [palette]);
  const [date, setDate] = useState(() => new Date());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (paletteRef.current) dismissPalette();
        else openPalette();
      } else if (
        !paletteRef.current &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        e.key >= "0" &&
        e.key <= "5"
      ) {
        e.preventDefault();
        setSection(SECTIONS.find((s) => s.key === e.key)!.value);
      }
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setInterval(() => setDate(new Date()), 60_000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearInterval(timer);
    };
  }, [dismissPalette, openPalette]);
  const clearNoteIntent = useCallback((seq: number) => {
    setNoteIntent((cur) => (cur?.seq === seq ? null : cur));
  }, []);
  const clearTaskIntent = useCallback((seq: number) => {
    setTaskIntent((cur) => (cur?.seq === seq ? null : cur));
  }, []);
  const current = SECTIONS.find((s) => s.value === section)!;
  const renderWorkspace = () => {
    switch (section) {
      case "tasks": {
        const TasksView = VIEWS.tasks;
        return <TasksView key={visit} focusTask={taskIntent} onFocusHandled={clearTaskIntent} />;
      }
      case "today": {
        const TodayView = VIEWS.today;
        return <TodayView key={visit} onGo={setSection} />;
      }
      case "whiteboard": {
        const NerdView = VIEWS.whiteboard;
        return <NerdView key={visit} intent={noteIntent} onIntentHandled={clearNoteIntent} />;
      }
      default: {
        const View = VIEWS[section];
        return <View key={visit} />;
      }
    }
  };
  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <a href="#workspace" className="skip-link">
          Skip to workspace
        </a>
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">
              <Icon name="leaf" size={23} />
            </span>
            <div>Prototype</div>
          </div>
          <button aria-label="Search" title="Search (Ctrl K)" onClick={openPalette} className="workspace-search">
            <Icon name="search" size={17} />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <nav aria-label="Workspaces" className="workspace-nav">
            {SECTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => setSection(s.value)}
                title={`${s.label} (Alt ${s.key})`}
                aria-current={section === s.value ? "page" : undefined}
                className={`nav-item ${section === s.value ? "is-active" : ""}`}
              >
                <Icon name={s.value} />
                <span>{s.label}</span>
                <kbd aria-hidden="true">Alt {s.key}</kbd>
              </button>
            ))}
          </nav>
          <FocusTimer />
        </aside>
        <div className="workspace-shell">
          <header className="topbar">
            <h1>{current.label}</h1>
            <time dateTime={date.toLocaleDateString("en-CA")}>
              {date.toLocaleDateString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
            </time>
          </header>
          <main
            id="workspace"
            tabIndex={-1}
            className={`workspace workspace-${section}`}
          >
            <WorkspaceErrorBoundary
              resetKey={`${section}:${visit}`}
              onRetry={() => setVisit((v) => v + 1)}
            >
              <Suspense
                fallback={
                  <div role="status" className="loading-state">
                    Opening your workspace…
                  </div>
                }
              >
                {renderWorkspace()}
              </Suspense>
            </WorkspaceErrorBoundary>
          </main>
        </div>
        <CommandPalette
          key={paletteSession}
          className="command-surface"
          open={palette}
          items={[...ACTIONS, ...COMMANDS, ...found]}
          autoFocus
          placeholder="Go to a workspace, task, or note…"
          onSelect={(item) => {
            lastFocused.current = null;
            if (item.id === "action:theme") {
              setAppearance({ ...appearance, theme: document.documentElement.dataset.theme === "dark" ? "light" : "dark" });
            } else if (item.id === "action:new-task") {
              setSection("tasks");
              setVisit((v) => v + 1); // remount so the title box autofocuses
            } else if (item.id === "action:new-note") {
              setNoteIntent({ kind: "new", seq: ++intentSequence.current });
              setSection("whiteboard");
            } else if (item.id.startsWith("note:")) {
              setNoteIntent({ kind: "open", id: item.id.slice(5), seq: ++intentSequence.current });
              setSection("whiteboard");
            } else if (item.id.startsWith("task:")) {
              setTaskIntent({ id: Number(item.id.slice(5)), seq: ++intentSequence.current });
              setSection("tasks");
            } else setSection(item.id as Section);
            dismissPalette();
          }}
          onDismiss={dismissPalette}
        />
      </div>
    </MotionConfig>
  );
}

