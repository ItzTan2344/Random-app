import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { backupDatabase } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { LoadingButton } from "./components/interior/loading-button";
import {
  DEFAULT_APPEARANCE,
  setAppearance,
  useAppearance,
  type Appearance,
} from "./appearance";
import { readWorkspacePreferences, saveWorkspacePreferences, workspaceDefaults, type WorkspacePreferences } from "./workspacePreferences";
import { card, field, ghost } from "./ui";

const THEMES = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const ACCENTS = [
  {
    value: "forest",
    label: "Forest",
    color: "#355D49",
    description: "Grounded and calm",
  },
  {
    value: "teal",
    label: "Mint teal",
    color: "#007C57",
    description: "A fresh pop of color",
  },
  {
    value: "charcoal",
    label: "Charcoal",
    color: "#121212",
    description: "Neutral grays, soft contrast",
  },
] as const;
export function Settings() {
  const [backupStatus, setBackupStatus] = useState("");
  const [backupPath, setBackupPath] = useState("");
  const [preferences, setPreferences] = useState(readWorkspacePreferences);
  const [focusDraft, setFocusDraft] = useState(() => String(preferences.focusMinutes));
  const [breakDraft, setBreakDraft] = useState(() => String(preferences.breakMinutes));
  function savePreferences(next: WorkspacePreferences) {
    const saved = saveWorkspacePreferences(next);
    if (saved) {
      setPreferences(next);
      setFocusDraft(String(next.focusMinutes));
      setBreakDraft(String(next.breakMinutes));
    }
    setSaveError(!saved);
    setStatus(saved ? "Preferences saved on this device." : "Could not save workspace preferences.");
    return saved;
  }
  const appearance = useAppearance();
  const [status, setStatus] = useState("");
  const [saveError, setSaveError] = useState(false);
  function update(next: Appearance) {
    const saved = setAppearance(next);
    setSaveError(!saved);
    setStatus(
      saved
        ? "Appearance saved on this device."
        : "Applied for now. Your device could not save this preference.",
    );
  }
  return (
    <section className="settings-layout">
      <div className="settings-content">
        <div className={`${card} settings-card`}>
          <div className="setting-row">
            <div>
              <h3 className="section-title">Appearance</h3>
              <p className="section-subtitle">
                Follow your device, or choose your own.
              </p>
            </div>
            <SegmentedControl
              label="Appearance"
              options={THEMES}
              value={appearance.theme}
              onValueChange={(theme) =>
                update({ ...appearance, theme: theme as Appearance["theme"] })
              }
              className="interior-tabs w-full max-w-64"
            />
          </div>
          <fieldset className="accent-options">
            <legend className="section-title">Color palette</legend>
            <p className="section-subtitle">
              Colors for your workspace.
            </p>
            <div className="accent-grid">
              {ACCENTS.map((accent) => (
                <label
                  key={accent.value}
                  className={`accent-option ${appearance.accent === accent.value ? "is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="accent"
                    value={accent.value}
                    aria-label={accent.label}
                    checked={appearance.accent === accent.value}
                    onChange={() =>
                      update({ ...appearance, accent: accent.value })
                    }
                  />
                  <span
                    className="accent-swatch"
                    style={{ background: accent.color }}
                  />
                  <span>
                    <strong>{accent.label}</strong>
                    <span className="accent-description">
                      {accent.description}
                    </span>
                    <code>{accent.color}</code>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className={`${card} settings-card mt-4`}>
          <div className="setting-row">
            <h3 className="section-title">Calendar week starts on</h3>
            <SegmentedControl
              label="Calendar week starts on"
              className="interior-tabs w-full max-w-64"
              options={[{ value: "monday", label: "Monday" }, { value: "sunday", label: "Sunday" }]}
              value={preferences.sundayFirst ? "sunday" : "monday"}
              onValueChange={(day) => savePreferences({ ...preferences, sundayFirst: day === "sunday" })}
            />
          </div>
          <label className="setting-row">
            <span>
              <strong className="section-title">Timer sound</strong>
              <span className="section-subtitle block">Chime when a focus session or break ends.</span>
            </span>
            <input type="checkbox" className="ui-check" checked={preferences.timerSound}
              onChange={(e) => savePreferences({ ...preferences, timerSound: e.target.checked })} />
          </label>
          <div className="setting-row">
            <div>
              <h3 className="section-title">Focus timer durations</h3>
              <p className="section-subtitle">Minutes for each focus block and break.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-stone-500">
                Focus
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={1}
                  aria-label="Focus minutes"
                  value={focusDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setFocusDraft(raw);
                    const n = Number(raw);
                    if (raw.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 120) {
                      savePreferences({ ...preferences, focusMinutes: n });
                    }
                  }}
                  onBlur={() => setFocusDraft(String(preferences.focusMinutes))}
                  className={`${field} w-16`}
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-stone-500">
                Break
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  aria-label="Break minutes"
                  value={breakDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setBreakDraft(raw);
                    const n = Number(raw);
                    if (raw.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= 60) {
                      savePreferences({ ...preferences, breakMinutes: n });
                    }
                  }}
                  onBlur={() => setBreakDraft(String(preferences.breakMinutes))}
                  className={`${field} w-16`}
                />
              </label>
              {([
                [25, 5],
                [50, 10],
                [15, 3],
              ] as const).map(([f, b]) => (
                <button
                  key={`${f}/${b}`}
                  type="button"
                  className={ghost}
                  aria-pressed={preferences.focusMinutes === f && preferences.breakMinutes === b}
                  onClick={() => savePreferences({ ...preferences, focusMinutes: f, breakMinutes: b })}
                >
                  {f}/{b}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className={`${card} settings-card mt-4 p-5`}>
          <h3 className="section-title">Local data backup</h3>
          <p className="section-subtitle">Create a separate copy of your tasks, transactions, notes, board, and study sessions. Backups contain personal data; keep them private.</p>
          <LoadingButton
            className="h-8! text-[12px]!"
            pendingLabel="Creating backup…"
            successLabel="Backup saved"
            errorLabel="Backup failed"
            onAction={async () => { const path = await backupDatabase(); setBackupPath(path); setBackupStatus(`Backup saved: ${path}`); }}
            onError={(error) => { setBackupPath(""); setBackupStatus(`Backup failed: ${error}`); }}
          >
            Create backup
          </LoadingButton>
          <p role="status" className="section-subtitle break-all">{backupStatus}</p>
          {backupPath && (
            <button className={ghost} onClick={() => invoke("reveal_backup", { path: backupPath }).catch((e) => setBackupStatus(`Could not open folder: ${e}`))}>
              Show in folder
            </button>
          )}
        </div>
        <div className="settings-footer">
          <p role={saveError ? "alert" : "status"} className="section-subtitle">
            {status || "Changes apply instantly and save on this device."}
          </p>
          <button
            className={ghost}
            onClick={() => {
              const appearanceSaved = setAppearance({ ...DEFAULT_APPEARANCE });
              const preferencesSaved = savePreferences(workspaceDefaults);
              setSaveError(!appearanceSaved || !preferencesSaved);
              setStatus(appearanceSaved && preferencesSaved ? "Defaults restored." : "Could not save all defaults.");
            }}
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </section>
  );
}
