// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { buildNoteGraph, NoteGraph } from "./NoteGraph";

afterEach(cleanup);

describe("NoteGraph", () => {
  const notes = [
    { id: "1", title: "Linear Algebra", body: "Connects to [[Eigenvalues]] and [[Matrix Calculus]]." },
    { id: "2", title: "Eigenvalues", body: "Back to [[Linear Algebra]]." },
  ];

  it("builds nodes, edges, and uncreated ghost targets deterministically", () => {
    const a = buildNoteGraph(notes);
    const b = buildNoteGraph(notes);
    expect(a.nodes).toEqual(b.nodes);
    expect(a.nodes).toHaveLength(3);
    expect(a.nodes.find((n) => n.missing)?.title).toBe("matrix calculus");
    expect(a.edges).toHaveLength(3);
  });

  it("opens existing notes and creates missing linked notes on click", () => {
    const onSelect = vi.fn();
    const onCreate = vi.fn();
    render(
      <NoteGraph
        notes={notes}
        selectedId="1"
        onSelectNote={onSelect}
        onCreateNote={onCreate}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open note Eigenvalues" }));
    expect(onSelect).toHaveBeenCalledWith("2");

    fireEvent.click(screen.getByRole("button", { name: "Create linked note matrix calculus" }));
    expect(onCreate).toHaveBeenCalledWith("matrix calculus");
  });
});
