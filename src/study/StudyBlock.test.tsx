// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StudyBlockView } from "./StudyBlock";
import { artifactDocument } from "./artifact";
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => "http://study-artifact.localhost/example" }));

afterEach(cleanup);
test("quiz gives feedback and persists the selected answer", () => {
  const values: unknown[] = [];
  const block = { id: "q", type: "quiz" as const, question: "2 + 2?", choices: ["3", "4"], answer: 1, explanation: "Two pairs make four." };
  const { rerender } = render(<StudyBlockView block={block} onStateChange={v => values.push(v)} />);
  fireEvent.click(screen.getByRole("radio", { name: "4" }));
  expect(values).toEqual([1]);
  rerender(<StudyBlockView block={block} state={1} onStateChange={v => values.push(v)} />);
  expect(screen.getByRole("status").textContent).toContain("Correct");
  expect(screen.getByText("Two pairs make four.")).toBeTruthy();
  rerender(<StudyBlockView block={block} state={0} onStateChange={v => values.push(v)} />);
  expect(screen.getByRole("status").textContent).toContain("Try another answer");
  expect(screen.queryByText("Two pairs make four.")).toBeNull(); // a wrong pick must not reveal the answer
});
test("slider uses declared bounds and forwards a number", () => {
  const values: unknown[] = [];
  const block = { id: "s", type: "slider" as const, label: "Speed", min: 1, max: 10, step: 1, value: 3 };
  const onStateChange = (value: number | boolean) => values.push(value);
  const { rerender } = render(<StudyBlockView block={block} onStateChange={onStateChange} />);
  const slider = screen.getByRole("slider", { name: "Speed" });
  expect(slider.getAttribute("min")).toBe("1");
  expect(slider.getAttribute("max")).toBe("10");
  expect(screen.getByRole("status").textContent).toBe("3");
  fireEvent.change(slider, { target: { value: "8" } });
  expect(values).toEqual([8]);
  rerender(<StudyBlockView block={block} state={8} onStateChange={onStateChange} />);
  expect(screen.getByRole("status").textContent).toBe("8");
});
test("reveal is optional and exposes an accessible button", () => {
  render(<StudyBlockView block={{ id: "r", type: "reveal", label: "Why?", body: "Because." }} state={true} onStateChange={() => {}} />);
  expect(screen.getByRole("button", { name: /Why/ }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Because.")).toBeTruthy();
});
test("optional detail can be opened from the keyboard", async () => {
  const user = userEvent.setup();
  const values: unknown[] = [];
  render(<StudyBlockView block={{ id: "r", type: "reveal", label: "More detail", body: "A detail." }} onStateChange={value => values.push(value)} />);
  await user.tab();
  await user.keyboard("{Enter}");
  expect(values).toEqual([true]);
});
test("HTML gets scripts-only sandbox and a restrictive CSP before agent markup", async () => {
  const html = '<script>window.example = 1</script><p>Demo</p>';
  const source = artifactDocument(html);
  expect(source.indexOf("Content-Security-Policy")).toBeLessThan(source.indexOf("window.example"));
  expect(source).toContain("connect-src 'none'");
  expect(source).toContain("x-dns-prefetch-control");
  expect(source).toContain("RTCPeerConnection");
  render(<StudyBlockView block={{ id: "h", type: "html", title: "Demo", html }} onStateChange={() => {}} />);
  const frame = await screen.findByTitle("Demo");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toMatch(/^http:\/\/study-artifact.localhost\//);
});

test("blue supporting phrases render without changing code, math or links", () => {
  const { container } = render(<StudyBlockView block={{ id: "blue", type: "markdown", body: 'A ==supporting idea== and ==example detail==. `==literal==` [==link==](https://example.com) $x == y$ and ==unfinished' }} onStateChange={() => {}} />);
  expect(Array.from(container.querySelectorAll("mark"), node => node.textContent)).toEqual(["supporting idea", "example detail"]);
  expect(container.querySelector("code")?.textContent).toBe("==literal==");
  expect(container.querySelector("a")?.textContent).toBe("==link==");
  expect(container.querySelector(".katex")).toBeTruthy();
  expect(container.textContent).toContain("==unfinished");
});
