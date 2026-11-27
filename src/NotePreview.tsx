import { memo, useEffect, useId, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

let mermaidReady: Promise<typeof import("mermaid").default> | undefined;
const loadMermaid = () => mermaidReady ??= import("mermaid").then(({ default: mermaid }) => {
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "dark", suppressErrorRendering: true });
  return mermaid;
}).catch((err) => { mermaidReady = undefined; throw err; });
let renderSeq = 0;
// ponytail: unbounded, fine for a personal notebook; cap it if sources ever number in the thousands.
const svgCache = new Map<string, { renderId: string; svg: string }>(); // source -> rendered SVG, so revisits draw instantly
const scopeSvg = (entry: { renderId: string; svg: string }, targetId: string) => entry.svg.split(entry.renderId).join(targetId);

export function Diagram({ source }: { source: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const targetId = `diagram-${id}`;
  const [svg, setSvg] = useState(() => {
    const cached = svgCache.get(source);
    return cached ? scopeSvg(cached, targetId) : "";
  });
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const cached = svgCache.get(source);
    setSvg(cached ? scopeSvg(cached, targetId) : "");
    setError("");
    if (cached) return;
    const renderId = `mermaid-render-${++renderSeq}`;
    loadMermaid().then(async mermaid => {
      const result = await mermaid.render(renderId, source);
      if (cancelled) return;
      const entry = { renderId, svg: result.svg };
      svgCache.set(source, entry);
      setSvg(scopeSvg(entry, targetId));
    }).catch(() => { if (!cancelled) setError("Couldn't render this diagram. Check the Mermaid syntax in Write mode."); });
    return () => { cancelled = true; };
  }, [source, targetId]);
  return error ? <p role="alert">{error}</p> : svg ? <div className="nerd-diagram" dangerouslySetInnerHTML={{ __html: svg }} /> : <p role="status">Drawing diagram…</p>;
}

// Transform text nodes only: code blocks and existing links keep their contents.
function wikiLinks() {
  type Node = { type: string; value?: string; url?: string; children?: Node[] };
  return (tree: Node) => {
    function visit(node: Node) {
      if (!node.children || node.type === "link" || node.type === "code" || node.type === "inlineCode") return;
      node.children = node.children.flatMap(child => {
        if (child.type !== "text" || !child.value) { visit(child); return [child]; }
        const parts: Node[] = [];
        let last = 0;
        for (const match of child.value.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
          parts.push({ type: "text", value: child.value.slice(last, match.index) });
          const [rawTitle, alias] = match[1].split("|");
          const title = rawTitle.trim();
          if (!title) {
            parts.push({ type: "text", value: match[0] });
          } else {
            parts.push({ type: "link", url: `#note=${encodeURIComponent(title)}`, children: [{ type: "text", value: alias || title }] });
          }
          last = match.index! + match[0].length;
        }
        parts.push({ type: "text", value: child.value.slice(last) });
        return parts;
      });
    }
    visit(tree);
  };
}

// Blue supporting emphasis uses text nodes only; code, math and links stay literal.
function blueHighlights() {
  type Node = { type: string; value?: string; children?: Node[]; data?: { hName: string } };
  return (tree: Node) => {
    function visit(node: Node) {
      if (!node.children || ["link", "code", "inlineCode", "math", "inlineMath"].includes(node.type)) return;
      node.children = node.children.flatMap(child => {
        if (child.type !== "text" || !child.value) { visit(child); return [child]; }
        const parts: Node[] = [];
        let last = 0;
        for (const match of child.value.matchAll(/==([^=\n]+)==/g)) {
          if (!match[1].trim()) continue;
          parts.push({ type: "text", value: child.value.slice(last, match.index) });
          parts.push({ type: "blueHighlight", data: { hName: "mark" }, children: [{ type: "text", value: match[1] }] });
          last = match.index! + match[0].length;
        }
        parts.push({ type: "text", value: child.value.slice(last) });
        return parts;
      });
    }
    visit(tree);
  };
}

const PLUGINS_WITH_WIKI = [remarkGfm, remarkMath, wikiLinks, blueHighlights];
const PLUGINS_PLAIN = [remarkGfm, remarkMath, blueHighlights];
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

// Memoized: parsing Markdown and KaTeX is the slow part, so skip it when the text is unchanged.
export const NotePreview = memo(function NotePreview({ body, openNote }: { body: string; openNote?: (title: string) => void }) {
  return <div className="nerd-prose"><Markdown remarkPlugins={openNote ? PLUGINS_WITH_WIKI : PLUGINS_PLAIN} rehypePlugins={[[rehypeKatex, { strict: false, trust: false }]]} components={{
    a: ({ href, children }) => openNote && href?.startsWith("#note=") ? <button className="nerd-wikilink" onClick={() => openNote(safeDecode(href.slice(6)))}>{children}</button> : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
    img: ({ alt }) => <span>[Image blocked for privacy: {alt || "external image"}]</span>,
    pre: ({ children, node }) => node?.children.some(child => child.type === "element" && child.tagName === "code" && Array.isArray(child.properties.className) && child.properties.className.includes("language-mermaid")) ? <div>{children}</div> : <pre>{children}</pre>,
    code: ({ className, children }) => className === "language-mermaid" ? <Diagram source={String(children).trim()} /> : <code className={className}>{children}</code>,
  }}>{body || "*This page is waiting for an idea.*"}</Markdown></div>;
});
