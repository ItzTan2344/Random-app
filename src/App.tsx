import { lazy, Suspense, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import {
  CommandPalette,
  type CommandItem,
} from "./components/interior/command-palette";
import { Icon } from "./components/Icon";
import { recall, remember } from "./ui";
import { db, getKv, type Task } from "./db";
import { FocusTimer } from "./FocusTimer";

// Separate chunks keep the study SDK out of the other workspaces.
// Warm them (and Mermaid) once the app is idle, so first visits don't wait on a chunk load.
const warm = () => { for (const load of [() => import("./Settings"), () => import("./Tasks"), () => import("./Calendar"), () => import("./Money"), () => import("./NerdRoom"), () => import("mermaid")]) void load().catch(() => {}); };
if (typeof window !== "undefined") ("requestIdleCallback" in window ? requestIdleCallback(warm, { timeout: 3000 }) : setTimeout(warm, 1500));
const VIEWS = {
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
const SECTIONS: {
  value: Section;
  label: string;
  description: string;
  eyebrow: string;
}[] = [
  {
    value: "tasks",
    label: "Tasks",
    description: "A little structure. A little more headspace.",
    eyebrow: "MAKE ROOM FOR WHAT MATTERS",
  },
  {
    value: "calendar",
    label: "Calendar",
    description: "See what’s ahead. Make space for your day.",
    eyebrow: "YOUR TIME, THOUGHTFULLY PLANNED",
  },
  {
    value: "money",
    label: "Money",
    description: "A clearer picture of what comes in and goes out.",
    eyebrow: "THE EVERYDAY NUMBERS",
  },
  {
    value: "whiteboard",
    label: "Nerd room",
    description: "Write, connect, and make room to understand.",
    eyebrow: "THINK FREELY",
  },
  {
    value: "settings",
    label: "Settings",
    description: "A space that feels like you.",
    eyebrow: "THE FINISHING TOUCHES",
  },
];
const COMMANDS: CommandItem[] = SECTIONS.map((s, i) => ({
  id: s.value,
  label: `Go to ${s.label}`,
  keywords:
    s.value === "whiteboard"
      ? "nerd room study draw notes markdown notebook"
      : s.value === "money"
        ? "spending budget expense"
        : s.value === "settings"
          ? "customization appearance theme accent color"
          : undefined,
  shortcut: ["Alt", String(i + 1)],
}));

export default function App() {
  const [section, setSection] = useState<Section>(() => {
    const saved = recall("section");
    return saved in VIEWS ? (saved as Section) : "tasks";
  });
  useEffect(() => remember("section", section), [section]);
  const [palette, setPalette] = useState(false);
  const [found, setFound] = useState<CommandItem[]>([]); // open tasks and notes, searchable from the palette
  const [visit, setVisit] = useState(0); // bumped to reopen a workspace on a picked note
  useEffect(() => {
    if (!palette) return;
    // The palette's own autoFocus only fires when it mounts (closed), so focus the box on open.
    document.querySelector<HTMLInputElement>(".command-surface input")?.focus({ preventScroll: true });
    let active = true;
    (async () => {
      const tasks = await (await db()).select<Task[]>(
        "SELECT * FROM tasks WHERE done = 0 ORDER BY due IS NULL, due, id",
      );
      const raw = await getKv("nerd_room_notes_v1");
      const notes: { id: string; title: string }[] = raw ? JSON.parse(raw) : [];
      if (active)
        setFound([
          ...tasks.map((t) => ({ id: `task:${t.id}`, label: t.title, hint: "Task" })),
          ...notes.map((n) => ({ id: `note:${n.id}`, label: n.title || "Untitled note", hint: "Note" })),
        ]);
    })().catch(() => {}); // outside the desktop app the palette still navigates
    return () => {
      active = false;
    };
  }, [palette]);
  const [date, setDate] = useState(() => new Date());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      } else if (e.altKey && e.key >= "1" && e.key <= "5") {
        e.preventDefault();
        setSection(SECTIONS[+e.key - 1].value);
      }
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setInterval(() => setDate(new Date()), 60_000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearInterval(timer);
    };
  }, []);
  const View = VIEWS[section];
  const current = SECTIONS.find((s) => s.value === section)!;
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
            <div>
              Prototype<span>Your personal space</span>
            </div>
          </div>
          <button onClick={() => setPalette(true)} className="workspace-search">
            <Icon name="search" size={17} />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="nav-caption">WORKSPACE</div>
          <nav aria-label="Workspaces" className="workspace-nav">
            {SECTIONS.map((s, i) => (
              <button
                key={s.value}
                onClick={() => setSection(s.value)}
                aria-current={section === s.value ? "page" : undefined}
                className={`nav-item ${section === s.value ? "is-active" : ""}`}
              >
                <Icon name={s.value} />
                <span>{s.label}</span>
                <kbd aria-hidden="true">{i + 1}</kbd>
              </button>
            ))}
          </nav>
          <FocusTimer />
          <div className="sidebar-footer">
            <span className="profile-mark">P</span>
            <div>
              Personal workspace<span>Make it your own.</span>
            </div>
          </div>
        </aside>
        <div className="workspace-shell">
          <header className="topbar">
            <div className="breadcrumb">
              Workspace <span>/</span> <strong>{current.label}</strong>
            </div>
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
            <div className="page-heading">
              <div>
                <p className="eyebrow">{current.eyebrow}</p>
                <h1>
                  {section === "tasks"
                    ? "A little progress, every day."
                    : current.label}
                </h1>
                <p className="page-description">{current.description}</p>
              </div>
              <span className="page-symbol">
                <Icon name={section} size={30} />
              </span>
            </div>
            <Suspense
              fallback={
                <div role="status" className="loading-state">
                  Opening your workspace…
                </div>
              }
            >
              <View key={visit} />
            </Suspense>
          </main>
        </div>
        <CommandPalette
          className="command-surface"
          open={palette}
          items={[...COMMANDS, ...found]}
          autoFocus
          placeholder="Go to a workspace, task, or note…"
          onSelect={(item) => {
            if (item.id.startsWith("note:")) {
              remember("nerd_note", item.id.slice(5));
              remember("nerd_view", "write");
              setSection("whiteboard");
              setVisit((v) => v + 1);
            } else setSection(item.id.startsWith("task:") ? "tasks" : (item.id as Section));
            setPalette(false);
          }}
          onDismiss={() => setPalette(false)}
        />
      </div>
    </MotionConfig>
  );
}

