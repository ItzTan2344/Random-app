import { useCallback, useEffect, useRef, useState } from "react";
import { CopyButton } from "../components/interior/copy-button";
import { ghost, primary } from "../ui";
import { errorMessage, studyApi } from "./api";
import type { ConnectionStatus } from "./types";

export function ConnectionPanel() {
  const [status, setStatus] = useState<ConnectionStatus>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestSeq = useRef(0);
  const mounted = useRef(true);
  const refresh = useCallback((silent = false) => {
    const seq = ++requestSeq.current;
    if (!silent) setError("");
    studyApi.connection().then(next => {
      if (mounted.current && seq === requestSeq.current) setStatus(next);
    }).catch(e => {
      if (!silent && mounted.current && seq === requestSeq.current) setError(errorMessage(e));
    });
  }, []);
  useEffect(() => {
    mounted.current = true;
    refresh(false);
    return () => { mounted.current = false; };
  }, [refresh]);
  // Agents ping every ~10s; poll so the count tracks connects/disconnects.
  useEffect(() => {
    if (!status?.enabled) return;
    const t = setInterval(() => refresh(true), 5000);
    return () => clearInterval(t);
  }, [status?.enabled, refresh]);
  async function toggle() {
    const seq = ++requestSeq.current;
    setBusy(true); setError("");
    try {
      const next = await studyApi.setConnection(!status?.enabled);
      if (mounted.current && seq === requestSeq.current) setStatus(next);
    } catch (e) {
      if (mounted.current && seq === requestSeq.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const config = status ? JSON.stringify({ mcpServers: { "prototype-study": { command: "node", args: [status.adapterPath, "--connection", status.discoveryPath] } } }, null, 2) : "";
  return <details className="study-connection"><summary><span className={`study-dot ${status?.enabled ? "is-connected" : ""}`} />Agent connection <span>{status?.enabled ? `${status.agents ?? 0} agent${status.agents === 1 ? "" : "s"} connected` : "Off"}</span></summary><div>
    <p>Keep chatting with your agent in T3 Code. Connect this workspace through MCP to receive study materials here.</p>
    <button className={status?.enabled ? ghost : primary} disabled={busy || !status} onClick={() => void toggle()}>{busy ? "Updating…" : status?.enabled ? "Disconnect agents" : "Enable agent connection"}</button>
    {status && <><p>Add this server to the MCP configuration used by your agent provider. Node.js must be installed. The connection stays off after an app restart until you enable it.</p><div className="study-config-heading"><span>MCP configuration</span><CopyButton value={config} label="Copy config" /></div><pre>{config}</pre><small>Your app stays in control of saved content. Agents can access Nerd room sessions and read notebook notes while connected.</small></>}
    {error && <p role="alert">{error} <button className={ghost} onClick={() => refresh(false)}>Retry</button></p>}
  </div></details>;
}
