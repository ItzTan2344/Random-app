import { lazy, Suspense, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import {
  CommandPalette,
  type CommandItem,
} from "./components/interior/command-palette";
import { Icon } from "./components/Icon";

// Separate chunks keep the study SDK out of the other workspaces.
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
  const [section, setSection] = useState<Section>("tasks");
  const [palette, setPalette] = useState(false);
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
            <span>Find a workspace</span>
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
          <div className="sidebar-note">
            <Icon name="leaf" size={26} />
            <p>
              A place to put things
              <br />
              <strong>and a little room to think.</strong>
            </p>
            <span>One thing at a time.</span>
          </div>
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
              <View />
            </Suspense>
          </main>
        </div>
        <CommandPalette
          className="command-surface"
          open={palette}
          items={COMMANDS}
          autoFocus
          placeholder="Where would you like to go?"
          onSelect={(item) => {
            setSection(item.id as Section);
            setPalette(false);
          }}
          onDismiss={() => setPalette(false)}
        />
      </div>
    </MotionConfig>
  );
}

