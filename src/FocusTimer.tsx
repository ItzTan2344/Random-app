import { useEffect, useState } from "react";
import { today } from "./db";
import { readWorkspacePreferences, subscribeWorkspacePreferences } from "./workspacePreferences";
import { ghost, useToday } from "./ui";

type Mode = "focus" | "break";
type DailyLog = { date: string; count: number; minutes: number };

const LOG_KEY = "prototype.focusSessions.v1";

function readDailyLog(now = today()): DailyLog {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOG_KEY) ?? "null");
    if (
      parsed &&
      parsed.date === now &&
      Number.isInteger(parsed.count) &&
      parsed.count >= 0 &&
      Number.isInteger(parsed.minutes) &&
      parsed.minutes >= 0
    ) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { date: now, count: 0, minutes: 0 };
}

function recordFocusSession(minutes: number, now = today()): DailyLog {
  const prev = readDailyLog(now);
  const next: DailyLog = {
    date: now,
    count: prev.count + 1,
    minutes: prev.minutes + minutes,
  };
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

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
  const [durations, setDurations] = useState(() => {
    const p = readWorkspacePreferences();
    return { focus: p.focusMinutes, break: p.breakMinutes };
  });
  const [mode, setMode] = useState<Mode>("focus");
  const [leftMs, setLeftMs] = useState(() => readWorkspacePreferences().focusMinutes * 60_000);
  const [end, setEnd] = useState<number | null>(null); // timestamp while running
  const [sessionTotalMs, setSessionTotalMs] = useState(() => readWorkspacePreferences().focusMinutes * 60_000);
  const now = useToday();
  const [daily, setDaily] = useState<DailyLog>(() => readDailyLog(now));

  useEffect(() => {
    setDaily(readDailyLog(now));
  }, [now]);

  useEffect(() => {
    return subscribeWorkspacePreferences(() => {
      const p = readWorkspacePreferences();
      setDurations((prev) => {
        if (prev.focus === p.focusMinutes && prev.break === p.breakMinutes) return prev;
        return { focus: p.focusMinutes, break: p.breakMinutes };
      });
    });
  }, []);

  // If the timer is idle at the start of a mode, reflect updated duration settings immediately.
  useEffect(() => {
    if (end === null && leftMs === sessionTotalMs) {
      const nextMs = durations[mode] * 60_000;
      setLeftMs(nextMs);
      setSessionTotalMs(nextMs);
    }
  }, [durations, mode, end, leftMs, sessionTotalMs]);

  useEffect(() => {
    if (end === null) return;
    // Counting from the end time stays accurate when the window is throttled.
    const tick = () => {
      const rem = Math.max(0, end - Date.now());
      setLeftMs(rem);
      if (rem > 0) return;
      window.clearInterval(timer);
      const next: Mode = mode === "focus" ? "break" : "focus";
      if (mode === "focus") {
        setDaily(recordFocusSession(Math.max(1, Math.round(sessionTotalMs / 60_000))));
      }
      if (readWorkspacePreferences().timerSound) chime();
      const nextMs = durations[next] * 60_000;
      setEnd(null);
      setMode(next);
      setLeftMs(nextMs);
      setSessionTotalMs(nextMs);
    };
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [end, mode, durations, sessionTotalMs]);

  const left = Math.ceil(leftMs / 1000);
  const clock = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const fresh = end === null && leftMs === sessionTotalMs;
  const progress = sessionTotalMs > 0 ? Math.min(100, Math.max(0, ((sessionTotalMs - leftMs) / sessionTotalMs) * 100)) : 0;

  return (
    <div className="sidebar-note">
      <span>{mode === "focus" ? "FOCUS TIMER" : "TAKE A BREAK"}</span>
      <time role="timer" aria-label={`${mode} time left`}>
        {clock}
      </time>
      {!fresh && (
        <div
          className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-white/10"
          role="progressbar"
          aria-label="Focus session progress"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
      {daily.count > 0 && (
        <p className="mt-1 text-[11px] text-stone-500 tabular-nums">
          {daily.count} {daily.count === 1 ? "session" : "sessions"} · {daily.minutes}m today
        </p>
      )}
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
              const ms = durations[mode] * 60_000;
              setEnd(null);
              setLeftMs(ms);
              setSessionTotalMs(ms);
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
              const ms = durations[next] * 60_000;
              setMode(next);
              setLeftMs(ms);
              setSessionTotalMs(ms);
            }}
          >
            {mode === "focus" ? "Break" : "Focus"}
          </button>
        )}
      </div>
    </div>
  );
}
