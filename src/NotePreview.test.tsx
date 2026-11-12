// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { NotePreview } from "./NotePreview";

it("renders LaTeX with KaTeX", () => {
  const { container } = render(<NotePreview body={"Inline $E=mc^2$\n\n$$\n\\frac{1}{3}\n$$"} openNote={() => {}} />);
  expect(container.querySelectorAll(".katex").length).toBe(2);
  expect(container.querySelectorAll(".katex-display").length).toBe(1);
});
