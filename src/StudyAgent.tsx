import { useEffect, useRef, useState, type FormEvent } from "react";
import Anthropic from "@anthropic-ai/sdk";
import { db } from "./db";

// Credentials intentionally live only in memory.
let sessionKey = "";
import { TypingIndicator } from "./components/interior/typing-indicator";
import { CopyButton } from "./components/interior/copy-button";
import { card, check, field, ghost, primary } from "./ui";
import { Icon } from "./components/Icon";

const SYSTEM = `You are a patient study tutor inside the user's personal study app.
The user may attach a snapshot of their whiteboard (handwritten notes, diagrams, math).
Explain step by step, check their reasoning on the board, point out mistakes kindly,
and prefer guiding questions over handing out full answers when they are practising.
Keep replies concise; use Markdown-free plain text with short lists when useful.`;

type Shown = { role: "user" | "assistant"; text: string };

export function StudyAgent({ snapshot }: { snapshot: () => string }) {
  const [apiKey, setApiKey] = useState(sessionKey);
  const [keyDraft, setKeyDraft] = useState("");
  const [shown, setShown] = useState<Shown[]>([]);
  const [input, setInput] = useState("");
  const [attach, setAttach] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const history = useRef<Anthropic.Beta.BetaMessageParam[]>([]);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    db().then(d => d.execute("DELETE FROM kv WHERE key = $1", ["anthropic_api_key"]))
      .catch(() => setError("Could not remove a previously stored key. Open the desktop app and try again."));
  }, []);
  // Braces matter: newer WebView2/Chromium returns a Promise from scrollIntoView, which React would treat as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [shown]);

  async function saveKey(e: FormEvent) {
    e.preventDefault();
    const k = keyDraft.trim();
    if (!k) return;
    try {
      await (await db()).execute("DELETE FROM kv WHERE key = $1", ["anthropic_api_key"]);
      sessionKey = k;
      setApiKey(k);
      setKeyDraft("");
      setError("");
    } catch (err) {
      setError(`Could not save key: ${err}`);
    }
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy) return;

    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (attach)
      content.push({
        type: "image",
        source: { type: "base64", media_type: "image/png", data: snapshot() },
      });
    content.push({ type: "text", text });
    history.current.push({ role: "user", content });
    setShown((s) => [
      ...s,
      { role: "user", text: attach ? `${text}  [board attached]` : text },
      { role: "assistant", text: "" },
    ]);
    setInput("");
    setBusy(true);
    setError("");

    // Send only chat history and explicitly attached images to Anthropic.
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    try {
      const stream = client.beta.messages.stream({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        system: SYSTEM,
        messages: history.current,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      stream.on("text", (delta) =>
        setShown((s) => [
          ...s.slice(0, -1),
          { role: "assistant", text: s[s.length - 1].text + delta },
        ]),
      );
      const msg = await stream.finalMessage();
      history.current.push({ role: "assistant", content: msg.content });
      if (msg.stop_reason === "refusal")
        setError("The model declined to answer that.");
      if (msg.stop_reason === "max_tokens")
        setError("Reply was cut off (length limit).");
    } catch (err) {
      history.current.pop(); // drop the unanswered user turn so the next send stays valid
      setShown((s) => s.slice(0, -1));
      if (err instanceof Anthropic.AuthenticationError)
        setError("Invalid API key — replace it below.");
      else if (err instanceof Anthropic.RateLimitError)
        setError("Rate limited — try again in a moment.");
      else if (err instanceof Anthropic.APIError)
        setError(`API error ${err.status ?? ""}: ${err.message}`);
      else setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className={`${card} flex h-[570px] min-h-96 flex-col`}>
      <header className="study-header flex items-center justify-between border-b border-stone-200 dark:border-white/10">
        <div className="flex items-center gap-2">
          <Icon name="leaf" size={17} />
          <h2 className="section-title">Study companion</h2>
        </div>
        {shown.length > 0 && (
          <button
            disabled={busy}
            onClick={() => {
              history.current = [];
              setShown([]);
            }}
            className={ghost}
          >
            New chat
          </button>
        )}
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {shown.length === 0 && (
          <div className="study-empty">
            <div className="empty-icon">
              <Icon name="whiteboard" size={24} />
            </div>
            <h3>Let’s work it out.</h3>
            <p>
              Sketch an idea, work through a problem, or make a few notes. Then
              ask a question here.
            </p>
            <p className="mt-3">
              Turn on “Attach board” to share your drawing with your tutor.
            </p>
          </div>
        )}
        {shown.map((m, i) =>
          m.role === "assistant" && !m.text ? (
            busy && (
              <TypingIndicator
                key={i}
                typists={["Tutor"]}
                size={26}
                showLabel={false}
              />
            )
          ) : (
            <div
              key={i}
              className={`group ${m.role === "user" ? "ml-8" : "mr-8"}`}
            >
              <div
                className={`whitespace-pre-wrap rounded-[12px] px-3 py-2 leading-relaxed ${m.role === "user" ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "bg-stone-100 dark:bg-white/[0.07]"}`}
              >
                {m.text}
              </div>
              {m.role === "assistant" && !(busy && i === shown.length - 1) && (
                <CopyButton
                  value={m.text}
                  className="mt-1 h-7! opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                />
              )}
            </div>
          ),
        )}
        <div ref={end} />
      </div>

      {error && (
        <p role="alert" className="px-3 pb-2 text-sm text-red-600">
          {error}
        </p>
      )}

      {apiKey ? (
        <form
          onSubmit={send}
          className="space-y-2 border-t border-stone-200 p-3 dark:border-white/10"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            placeholder="Ask about your notes… (Enter to send)"
            aria-label="Message"
            className={`${field} h-auto! w-full resize-none py-2`}
          />
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
              <input
                type="checkbox"
                checked={attach}
                onChange={(e) => setAttach(e.target.checked)}
                className={check}
              />
              Send board to Anthropic
            </label>
            <button
              onClick={(e) => {
                e.preventDefault();
                sessionKey = "";
                setApiKey("");
              }}
              className="text-xs text-stone-500 hover:underline"
            >
              Change key
            </button>
            <button disabled={busy} className={`${primary} ml-auto`}>
              Send
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={saveKey}
          className="space-y-2 border-t border-stone-200 p-3 dark:border-white/10"
        >
          <p className="text-xs text-stone-500">
            Paste an Anthropic API key (console.anthropic.com). It stays in memory for this app session and is not saved to disk.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="sk-ant-…"
              aria-label="API key"
              className={`${field} min-w-0 flex-1`}
            />
            <button className={primary}>Save</button>
          </div>
        </form>
      )}
    </aside>
  );
}
