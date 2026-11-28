import { useEffect, useState } from "react";
import { readWorkspacePreferences } from "./workspacePreferences";
import { ghost } from "./ui";

// ponytail: fixed 25/5 minutes; make them settings if they ever need to change.
const MINUTES = { focus: 25, break: 5 };
type Mode = keyof typeof MINUTES;

function chime() {
  try {
    const audio = new AudioContext();
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      void audio.close().catch(() => {});
    };
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 660;
    volume.gain.setValueAtTime(0.15, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1.2);
    tone.connect(volume).connect(audio.destination);
    void audio.resume().catch(() => {});
    tone.start();
    tone.stop(audio.currentTime + 1.2);
    tone.onended = close;
    window.setTimeout(close, 2000);
  } catch {
    // No audio device: the label change is the signal.
  }
}

// Lives in the sidebar so it keeps running while you move between workspaces.
export function FocusTimer() {
  const [mode, setMode] = useState<Mode>("focus");
  const [leftMs, setLeftMs] = useState(MINUTES.focus * 60_000);
  const [end, setEnd] = useState<number | null>(null); // timestamp while running

  useEffect(() => {
    if (end === null) return;
    // Counting from the end time stays accurate when the window is throttled.
    const tick = () => {
      const rem = Math.max(0, end - Date.now());
      setLeftMs(rem);
      if (rem > 0) return;
      window.clearInterval(timer);
      const next: Mode = mode === "focus" ? "break" : "focus";
      if (readWorkspacePreferences().timerSound) chime();
      setEnd(null);
      setMode(next);
      setLeftMs(MINUTES[next] * 60_000);
    };
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [end, mode]);

  const left = Math.ceil(leftMs / 1000);
  const clock = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const fresh = end === null && leftMs === MINUTES[mode] * 60_000;
  return (
    <div className="sidebar-note">
      <span>{mode === "focus" ? "FOCUS TIMER" : "TAKE A BREAK"}</span>
      <time role="timer" aria-label={`${mode} time left`}>
        {clock}
      </time>
      <div>
        <button
          className={ghost}
          onClick={() => {
            if (end === null) {
              setEnd(Date.now() + leftMs);
            } else {
              const remaining = end - Date.now();
              if (remaining <= 0) return;
              setLeftMs(remaining);
              setEnd(null);
            }
          }}
        >
          {end !== null ? "Pause" : fresh ? "Start" : "Resume"}
        </button>
        {!fresh && (
          <button
            className={ghost}
            onClick={() => {
              setEnd(null);
              setLeftMs(MINUTES[mode] * 60_000);
            }}
          >
            Reset
          </button>
        )}
        {end === null && (
          <button
            className={ghost}
            onClick={() => {
              const next: Mode = mode === "focus" ? "break" : "focus";
              setMode(next);
              setLeftMs(MINUTES[next] * 60_000);
            }}
          >
            {mode === "focus" ? "Break" : "Focus"}
          </button>
        )}
      </div>
    </div>
  );
}
