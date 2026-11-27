import { expect, test } from "vitest";
import { sessionMarkdown } from "./StudySessions";

test("flattens a session to Markdown", () => {
  const md = sessionMarkdown({ id: "s", title: "T", revision: 0, createdAt: "", updatedAt: "", responses: [{ id: "r", title: "R", prompt: "a\nb", blocks: [
    { id: "1", type: "markdown", body: "Hi" },
    { id: "2", type: "quiz", question: "Q?", choices: ["x", "y"], answer: 1, explanation: "because" },
    { id: "3", type: "diagram", source: "graph TD; A-->B" },
    { id: "4", type: "slider", label: "Confidence", min: 1, max: 5, step: 1, value: 3, minLabel: "Low", maxLabel: "High", description: "Self check" },
  ] }] });
  expect(md).toBe("# T\n\n## R\n\n> a\n> b\n\nHi\n\n**Q:** Q?\n\nA. x\nB. y\n\n**Answer:** B. because\n\n```mermaid\ngraph TD; A-->B\n```\n\n**Confidence** (Low – High)\n\nSelf check\n");
});
