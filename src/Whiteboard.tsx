import { useEffect, useRef, useState } from "react";
import { getKv, setKv } from "./db";
import { HoldToConfirm } from "./components/interior/hold-to-confirm";

import { Tooltip, TooltipGroup } from "./components/interior/tooltip-group";
import { card } from "./ui";

const W = 1600;
const H = 1000;
const UNDO_LIMIT = Math.floor((32 * 1024 * 1024) / (W * H * 4));
const COLORS = ["#1c1917", "#dc2626", "#2563eb", "#16a34a"];
const ERASER = "#ffffff";

export function Whiteboard() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const loaded = useRef(false);
  const [ready, setReady] = useState(false);
  const undo = useRef<ImageData[]>([]);
  const last = useRef<{ x: number; y: number } | null>(null);
  const activePointer = useRef<number | null>(null);
  const saveRevision = useRef(0);
  const mounted = useRef(true);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(4);
  const [error, setError] = useState("");

  const ctx = () => canvas.current!.getContext("2d")!;

  function rememberBoard() {
    if (undo.current.length >= UNDO_LIMIT) undo.current.shift();
    undo.current.push(ctx().getImageData(0, 0, W, H));
  }

  function fill() {
    ctx().fillStyle = "#fff";
    ctx().fillRect(0, 0, W, H);
  }

  async function save(board = canvas.current) {
    if (!loaded.current || !board) return;
    const rev = ++saveRevision.current;
    try {
      await setKv("whiteboard", board.toDataURL("image/png"));
      if (mounted.current && rev === saveRevision.current) setError("");
    } catch (e) {
      if (mounted.current && rev === saveRevision.current) setError(`Could not save board: ${e}`);
    }
  }

  useEffect(() => {
    const board = canvas.current;
    let active = true;
    mounted.current = true;
    loaded.current = false;
    fill();
    getKv("whiteboard")
      .then((src) => {
        if (!active) return;
        if (!src) { loaded.current = true; setReady(true); return; }
        const img = new Image();
        img.onload = () => {
          if (!active) return;
          ctx().drawImage(img, 0, 0);
          loaded.current = true; setReady(true);
        };
        img.onerror = () => { if (active) setError("Could not load saved board. Drawing is disabled to protect the original."); };
        img.src = src;
      })
      .catch((e) => {
        if (active) setError(`Database unavailable (run inside the desktop app): ${e}`);
      });

    const onKey = (e: KeyboardEvent) => {
      if (
        loaded.current &&
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z" &&
        last.current === null &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        const prev = undo.current.pop();
        if (prev) {
          e.preventDefault();
          ctx().putImageData(prev, 0, 0);
          void save();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      if (last.current !== null) {
        last.current = null;
        activePointer.current = null;
        void save(board);
      }
      active = false;
      mounted.current = false;
      loaded.current = false;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
    };
  };

  function down(e: React.PointerEvent) {
    if (!loaded.current || activePointer.current !== null || e.button > 0) return;
    const pid = typeof e.pointerId === "number" ? e.pointerId : 0;
    activePointer.current = pid;
    canvas.current!.setPointerCapture(pid);
    rememberBoard();
    const p = point(e);
    last.current = p ?? { x: 0, y: 0 };
    if (!p) return;
    const c = ctx();
    c.fillStyle = color;
    c.beginPath();
    c.arc(p.x, p.y, strokeWidth(e) / 2, 0, 2 * Math.PI);
    c.fill();
  }

  function strokeWidth(e: React.PointerEvent) {
    if (color === ERASER) return size * 6;
    return size * (e.pressure > 0 && e.pointerType === "pen" ? e.pressure * 2 : 1);
  }

  function move(e: React.PointerEvent) {
    const pid = typeof e.pointerId === "number" ? e.pointerId : 0;
    if (!last.current || activePointer.current !== pid) return;
    const p = point(e);
    if (!p) return;
    const c = ctx();
    c.strokeStyle = color;
    c.lineWidth = strokeWidth(e);
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    c.moveTo(last.current.x, last.current.y);
    c.lineTo(p.x, p.y);
    c.stroke();
    last.current = p;
  }

  function up(e: React.PointerEvent) {
    const pid = typeof e.pointerId === "number" ? e.pointerId : 0;
    if (!last.current || activePointer.current !== pid) return;
    last.current = null;
    activePointer.current = null;
    void save();
  }

  const swatch = (c: string, label: string) => (
    <Tooltip key={c} label={label} side="bottom">
      <button
        onClick={() => setColor(c)}
        aria-label={label}
        aria-pressed={color === c}
        className={`size-7 rounded-full shadow-[inset_0_0_0_1px_rgba(28,25,23,0.15)] ring-offset-2 ring-offset-white transition-[box-shadow] dark:ring-offset-[#1D1D1A] ${color === c ? "ring-2 ring-[var(--accent)]" : ""}`}
        style={{
          background:
            c === ERASER
              ? "repeating-conic-gradient(#d6d3d1 0 25%, #fff 0 50%) 0 0 / 10px 10px"
              : c,
        }}
      />
    </Tooltip>
  );

  return (
    <section className="grid items-start gap-5">
      <div className="board-surface min-w-0">
        <div
          className={`${card} board-toolbar flex flex-wrap items-center gap-2.5 px-4 py-3`}
        >
          <TooltipGroup className="flex items-center gap-2.5">
            {COLORS.map((c, i) =>
              swatch(c, ["Black", "Red", "Blue", "Green"][i]),
            )}
            {swatch(ERASER, "Eraser")}
          </TooltipGroup>
          <input
            type="range"
            min="1"
            max="20"
            value={size}
            onChange={(e) => setSize(+e.target.value)}
            aria-label="Brush size"
            className="w-28 accent-[var(--accent)]"
          />
          <span className="text-xs text-stone-500">Ctrl+Z to undo</span>
          <span className="ml-auto">
            <HoldToConfirm
              disabled={!ready}
              duration={700}
              confirmLabel="Cleared"
              onConfirm={() => {
                if (!loaded.current) return;
                rememberBoard();
                fill();
                save();
              }}
            >
              Clear
            </HoldToConfirm>
          </span>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <canvas
          ref={canvas}
          width={W}
          height={H}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Drawing canvas. Draw with a mouse, touch, or pen."
          className="w-full touch-none rounded-b-[12px] border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.05)] dark:border-white/[0.1]"
          style={{ cursor: "crosshair" }}
        />
      </div>

    </section>
  );
}

