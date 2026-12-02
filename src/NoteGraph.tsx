import { useMemo, useState } from "react";
import { outgoingNoteTitles } from "./noteLinks";

export type GraphNote = { id: string; title: string; body: string };

export type GraphNode = {
  key: string;
  id: string | null; // null for uncreated [[target]]
  title: string;
  x: number;
  y: number;
  degree: number;
  missing: boolean;
};

export type GraphEdge = {
  from: string;
  to: string;
};

export function buildNoteGraph(notes: GraphNote[], width = 760, height = 460): {
  nodes: GraphNode[];
  edges: GraphEdge[];
} {
  const byTitle = new Map<string, GraphNote>();
  for (const n of notes) {
    const t = n.title.trim().toLowerCase();
    if (t && !byTitle.has(t)) byTitle.set(t, n);
  }

  const nodeMap = new Map<string, Omit<GraphNode, "x" | "y" | "degree">>();
  for (const n of notes) {
    nodeMap.set(`note:${n.id}`, {
      key: `note:${n.id}`,
      id: n.id,
      title: n.title.trim() || "Untitled note",
      missing: false,
    });
  }

  const edgeSet = new Set<string>();
  const edges: GraphEdge[] = [];

  for (const n of notes) {
    const fromKey = `note:${n.id}`;
    for (const targetTitle of outgoingNoteTitles(n)) {
      const target = byTitle.get(targetTitle);
      const toKey = target ? `note:${target.id}` : `missing:${targetTitle}`;
      if (toKey === fromKey) continue;
      if (!target && !nodeMap.has(toKey)) {
        nodeMap.set(toKey, {
          key: toKey,
          id: null,
          title: targetTitle,
          missing: true,
        });
      }
      const pair = `${fromKey}->${toKey}`;
      if (!edgeSet.has(pair)) {
        edgeSet.add(pair);
        edges.push({ from: fromKey, to: toKey });
      }
    }
  }

  const rawNodes = [...nodeMap.values()];
  const count = rawNodes.length;
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.34;

  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  // Deterministic initial circle placement (stable across renders).
  const nodes: GraphNode[] = rawNodes.map((n, i) => {
    const angle = count === 1 ? 0 : (i / count) * Math.PI * 2 - Math.PI / 2;
    return {
      ...n,
      x: count === 1 ? cx : cx + Math.cos(angle) * radius,
      y: count === 1 ? cy : cy + Math.sin(angle) * radius,
      degree: degree.get(n.key) ?? 0,
    };
  });

  // Gentle deterministic force relaxation so connected clusters pull closer without overlapping.
  if (nodes.length > 1) {
    const idx = new Map(nodes.map((n, i) => [n.key, i]));
    for (let iter = 0; iter < 40; iter++) {
      const dx = new Array<number>(nodes.length).fill(0);
      const dy = new Array<number>(nodes.length).fill(0);
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const vx = nodes[j].x - nodes[i].x;
          const vy = nodes[j].y - nodes[i].y;
          const dist = Math.hypot(vx, vy) || 1;
          const repulse = 3200 / (dist * dist);
          const rx = (vx / dist) * repulse;
          const ry = (vy / dist) * repulse;
          dx[i] -= rx;
          dy[i] -= ry;
          dx[j] += rx;
          dy[j] += ry;
        }
      }
      for (const e of edges) {
        const a = idx.get(e.from);
        const b = idx.get(e.to);
        if (a === undefined || b === undefined) continue;
        const vx = nodes[b].x - nodes[a].x;
        const vy = nodes[b].y - nodes[a].y;
        const dist = Math.hypot(vx, vy) || 1;
        const attract = (dist - 120) * 0.04;
        const ax = (vx / dist) * attract;
        const ay = (vy / dist) * attract;
        dx[a] += ax;
        dy[a] += ay;
        dx[b] -= ax;
        dy[b] -= ay;
      }
      for (let i = 0; i < nodes.length; i++) {
        dx[i] += (cx - nodes[i].x) * 0.02;
        dy[i] += (cy - nodes[i].y) * 0.02;
        nodes[i].x = Math.max(70, Math.min(width - 70, nodes[i].x + dx[i]));
        nodes[i].y = Math.max(48, Math.min(height - 48, nodes[i].y + dy[i]));
      }
    }
  }

  return { nodes, edges };
}

export function NoteGraph({
  notes,
  selectedId,
  onSelectNote,
  onCreateNote,
}: {
  notes: GraphNote[];
  selectedId: string;
  onSelectNote: (id: string) => void;
  onCreateNote: (title: string) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const { nodes, edges } = useMemo(() => buildNoteGraph(notes), [notes]);
  const byKey = useMemo(() => new Map(nodes.map((n) => [n.key, n])), [nodes]);

  const connectedToHovered = useMemo(() => {
    if (!hovered) return null;
    const set = new Set<string>([hovered]);
    for (const e of edges) {
      if (e.from === hovered) set.add(e.to);
      if (e.to === hovered) set.add(e.from);
    }
    return set;
  }, [edges, hovered]);

  const missingCount = nodes.filter((n) => n.missing).length;

  if (notes.length === 0) {
    return (
      <div className="nerd-empty">
        <h2>No notes to map yet.</h2>
        <p>Create a couple of notes and link them with [[note title]] to see your knowledge graph.</p>
      </div>
    );
  }

  return (
    <div className="nerd-graph-wrap">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 text-xs text-stone-500">
        <span>
          {notes.length} {notes.length === 1 ? "note" : "notes"} · {edges.length}{" "}
          {edges.length === 1 ? "link" : "links"}
          {missingCount > 0 ? ` · ${missingCount} uncreated` : ""}
        </span>
        <span>Click any note to open it, or a dashed node to create it.</span>
      </div>
      <svg
        viewBox="0 0 760 460"
        className="nerd-graph-svg"
        role="img"
        aria-label="Note knowledge graph"
      >
        {edges.map((e) => {
          const a = byKey.get(e.from);
          const b = byKey.get(e.to);
          if (!a || !b) return null;
          const active = hovered ? e.from === hovered || e.to === hovered : true;
          return (
            <line
              key={`${e.from}->${e.to}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="currentColor"
              strokeOpacity={active ? 0.35 : 0.08}
              strokeWidth={active && hovered ? 2 : 1.25}
              strokeDasharray={b.missing ? "4 4" : undefined}
            />
          );
        })}
        {nodes.map((node) => {
          const isSelected = node.id !== null && node.id === selectedId;
          const isDimmed = connectedToHovered !== null && !connectedToHovered.has(node.key);
          const r = Math.min(18, 8 + node.degree * 2);
          const label = node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title;
          return (
            <g
              key={node.key}
              transform={`translate(${node.x}, ${node.y})`}
              role="button"
              tabIndex={0}
              aria-label={node.missing ? `Create linked note ${node.title}` : `Open note ${node.title}`}
              className="cursor-pointer outline-none"
              style={{ opacity: isDimmed ? 0.25 : 1, transition: "opacity 150ms" }}
              onMouseEnter={() => setHovered(node.key)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => {
                if (node.id) onSelectNote(node.id);
                else onCreateNote(node.title);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (node.id) onSelectNote(node.id);
                  else onCreateNote(node.title);
                }
              }}
            >
              <circle
                r={r}
                fill={node.missing ? "var(--surface)" : isSelected ? "var(--accent)" : "var(--accent-soft)"}
                stroke="var(--accent)"
                strokeWidth={isSelected ? 2.5 : 1.5}
                strokeDasharray={node.missing ? "3 3" : undefined}
              />
              <text
                y={r + 15}
                textAnchor="middle"
                fill="currentColor"
                fontSize="11"
                fontWeight={isSelected ? 600 : 400}
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
