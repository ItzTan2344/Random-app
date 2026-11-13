import { useState } from "react";
import { backupDatabase } from "./db";
import { SegmentedControl } from "./components/interior/segmented-control";
import { LoadingButton } from "./components/interior/loading-button";
import { Icon } from "./components/Icon";
import {
  DEFAULT_APPEARANCE,
  setAppearance,
  useAppearance,
  type Appearance,
} from "./appearance";
import { card, ghost, primary } from "./ui";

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
    color: "#00D492",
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
      <div
        role="tablist"
        aria-label="Settings categories"
        className="settings-tabs"
      >
        <button
          id="customization-tab"
          role="tab"
          aria-selected="true"
          aria-controls="customization-panel"
          className="settings-tab"
        >
          <Icon name="settings" size={17} />
          Customization
        </button>
      </div>
      <div
        id="customization-panel"
        role="tabpanel"
        aria-labelledby="customization-tab"
        className="settings-content"
      >
        <div className="panel-heading">
          <div>
            <h2 className="section-title">Make yourself at home.</h2>
            <p className="section-subtitle">
              A few small touches to make this space yours.
            </p>
          </div>
        </div>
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
              Colors for your workspace. Charcoal uses the supplied dark-mode palette.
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
        <div
          className={`${card} settings-preview`}
          aria-label="Appearance preview"
        >
          <p className="eyebrow">A LITTLE PREVIEW</p>
          <h3>Your space. Your pace.</h3>
          <p className="page-description">
            A familiar workspace, with a touch of you.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span className={`${primary} preview-button`}>
              <Icon name="plus" size={15} />
              New task
            </span>
            <span className="ui-chip">Study</span>
            <span className="preview-check" aria-hidden="true">
              ✓
            </span>
            <span className="muted text-xs">Ready when you are.</span>
          </div>
        </div>
        <div className={`${card} settings-card p-5`}>
          <h3 className="section-title">Local data backup</h3>
          <p className="section-subtitle">Create a separate copy of your tasks, transactions, notes, and board. Backups contain personal data; keep them private.</p>
          <LoadingButton
            className="h-8! text-[12px]!"
            pendingLabel="Creating backup…"
            successLabel="Backup saved"
            errorLabel="Backup failed"
            onAction={async () => setBackupStatus(`Backup saved: ${await backupDatabase()}`)}
            onError={(error) => setBackupStatus(`Backup failed: ${error}`)}
          >
            Create backup
          </LoadingButton>
          <p role="status" className="section-subtitle break-all">{backupStatus}</p>
        </div>
        <div className="settings-footer">
          <p role={saveError ? "alert" : "status"} className="section-subtitle">
            {status || "Changes apply instantly and save on this device."}
          </p>
          <button
            className={ghost}
            onClick={() => update({ ...DEFAULT_APPEARANCE })}
          >
            Reset to defaults
          </button>
        </div>
      </div>
    </section>
  );
}
