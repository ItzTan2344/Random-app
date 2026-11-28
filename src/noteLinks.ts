import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

type Node = { type: string; value?: string; url?: string; children?: Node[] };
const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const titleCache = new WeakMap<{ body: string }, string[]>();

function visitWikiText(node: Node, replace: (node: Node, value: string) => Node[]) {
  if (!node.children || ["link", "linkReference", "code", "inlineCode"].includes(node.type)) return;
  node.children = node.children.flatMap(child => {
    if (child.type === "text" && child.value?.includes("[[")) return replace(child, child.value);
    visitWikiText(child, replace);
    return [child];
  });
}

function* wikiMatches(value: string) {
  for (const match of value.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const [rawTitle, alias] = match[1].split("|");
    const title = rawTitle.trim();
    if (title) yield { index: match.index!, length: match[0].length, title, label: alias || title };
  }
}

export function wikiLinks() {
  return (tree: Node) => visitWikiText(tree, (_, value) => {
    const parts: Node[] = [];
    let last = 0;
    for (const { index, length, title, label } of wikiMatches(value)) {
      parts.push({ type: "text", value: value.slice(last, index) });
      parts.push({ type: "link", url: `#note=${encodeURIComponent(title)}`, children: [{ type: "text", value: label }] });
      last = index + length;
    }
    parts.push({ type: "text", value: value.slice(last) });
    return parts;
  });
}

export function outgoingNoteTitles(note: { body: string }) {
  let titles = titleCache.get(note);
  if (!titles) {
    const found: string[] = [];
    if (note.body.includes("[[")) {
      visitWikiText(parser.parse(note.body), (node, value) => {
        for (const { title } of wikiMatches(value)) found.push(title.toLowerCase());
        return [node];
      });
    }
    titleCache.set(note, found);
    titles = found;
  }
  return titles;
}
