import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ghost } from "../ui";
import { errorMessage } from "./api";
import { artifactDocument } from "./artifact";

export function HtmlArtifact({ html, title }: { html: string; title: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [generation, setGeneration] = useState(0);
  const activeUrl = useRef("");
  useEffect(() => {
    let cancelled = false;
    const previousUrl = activeUrl.current || undefined;
    activeUrl.current = "";
    setUrl(""); setError("");
    invoke<string>("study_artifact_create", { html: artifactDocument(html), previousUrl }).then(next => {
      if (cancelled) void invoke("study_artifact_remove", { url: next }).catch(() => {});
      else {
        activeUrl.current = next;
        setUrl(next);
      }
    }).catch(e => { if (!cancelled) setError(errorMessage(e)); });
    return () => { cancelled = true; };
  }, [html, generation]);
  useEffect(() => () => {
    if (activeUrl.current) {
      void invoke("study_artifact_remove", { url: activeUrl.current }).catch(() => {});
      activeUrl.current = "";
    }
  }, []);
  return <section className="study-artifact">
    <header><span>{title}</span><button className={ghost} onClick={() => setGeneration(n => n + 1)}>Reset</button></header>
    {error ? <p role="alert">Could not open this visual: {error}</p> : url ? <iframe src={url} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" /> : <p role="status">Preparing visual…</p>}
  </section>;
}
