// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotePreview } from "./NotePreview";

afterEach(cleanup);

it("renders LaTeX with KaTeX", () => {
  const { container } = render(<NotePreview body={"Inline $E=mc^2$\n\n$$\n\\frac{1}{3}\n$$"} openNote={() => {}} />);
  expect(container.querySelectorAll(".katex").length).toBe(2);
  expect(container.querySelectorAll(".katex-display").length).toBe(1);
});

it("handles malformed #note= URLs without throwing URIError and disables wiki-links without openNote", () => {
  const openNote = vi.fn();
  render(<NotePreview body={"[sale](#note=50%)"} openNote={openNote} />);
  fireEvent.click(screen.getByRole("button", { name: "sale" }));
  expect(openNote).toHaveBeenCalledWith("50%");

  const { container } = render(<NotePreview body={"Array index a[[i]]"} />);
  expect(container.querySelector("button")).toBeNull();
  expect(container.textContent).toContain("a[[i]]");
});
