import { useEffect, useState } from "react";
import { ghost } from "./ui";

// ponytail: fixed 25/5 minutes; make them settings if they ever need to change.
const MINUTES = { focus: 25, break: 5 };
type Mode = keyof typeof MINUTES;

function chime() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 660;
    volume.gain.setValueAtTime(0.15, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1.2);
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 1.2);
    tone.onended = () => audio.close();
  } catch {
    // No audio device: the label change is the signal.
  }
}

// Lives in the sidebar so it keeps running while you move between workspaces.
export function FocusTimer() {
  const [mode, setMode] = useState<Mode>("focus");
  const [left, setLeft] = useState(MINUTES.focus * 60); // seconds
  const [end, setEnd] = useState<number | null>(null); // timestamp while running

  useEffect(() => {
    if (end === null) return;
    // Counting from the end time stays accurate when the window is throttled.
    const tick = () => {
      const seconds = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds > 0) return;
      const next: Mode = mode === "focus" ? "break" : "focus";
      chime();
      setEnd(null);
      setMode(next);
      setLeft(MINUTES[next] * 60);
    };
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [end, mode]);

  const clock = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const fresh = end === null && left === MINUTES[mode] * 60;
  return (
    <div className="sidebar-note">
      <span>{mode === "focus" ? "FOCUS TIMER" : "TAKE A BREAK"}</span>
      <time role="timer" aria-label={`${mode} time left`}>
        {clock}
      </time>
      <div>
        <button
          className={ghost}
          onClick={() => setEnd(end === null ? Date.now() + left * 1000 : null)}
        >
          {end !== null ? "Pause" : fresh ? "Start" : "Resume"}
        </button>
        {!fresh && (
          <button
            className={ghost}
            onClick={() => {
              setEnd(null);
              setLeft(MINUTES[mode] * 60);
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
              setLeft(MINUTES[next] * 60);
            }}
          >
            {mode === "focus" ? "Break" : "Focus"}
          </button>
        )}
      </div>
    </div>
  );
}
