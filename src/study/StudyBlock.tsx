import { Component, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { Diagram, NotePreview } from "../NotePreview";
import { ghost } from "../ui";
import { HtmlArtifact } from "./HtmlArtifact";
import type { StudyBlock } from "./types";

class BlockBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert">This block could not render. Other study materials are still available.</p> : this.props.children; }
}
export function StudyBlockView(props: { block: StudyBlock; state?: number | boolean; onStateChange: (value: number | boolean) => void }) {
  return <BlockBoundary key={JSON.stringify(props.block)}><BlockContent {...props} /></BlockBoundary>;
}
function BlockContent({ block, state, onStateChange }: { block: StudyBlock; state?: number | boolean; onStateChange: (value: number | boolean) => void }) {
  const inputId = useId();
  const range = useRef<HTMLInputElement>(null);
  const output = useRef<HTMLOutputElement>(null);
  useLayoutEffect(() => {
    if (range.current && output.current) output.current.value = range.current.value;
  }, [block, state]);
  switch (block.type) {
    case "markdown": return <NotePreview body={block.body} />;
    case "diagram": return <Diagram source={block.source} />;
    case "html": return <HtmlArtifact html={block.html} title={block.title} />;
    case "reveal": return <div className="study-reveal"><button className={ghost} aria-expanded={state === true} aria-controls={inputId} onClick={() => onStateChange(state !== true)}>{state === true ? "−" : "+"} {block.label}</button>{state === true && <div id={inputId}><NotePreview body={block.body} /></div>}</div>;
    case "quiz": {
      const selected = typeof state === "number" ? state : undefined;
      return <fieldset className="study-quiz"><legend>{block.question}</legend><div className="study-choices">{block.choices.map((choice, index) => <label key={index} className={selected === index ? `is-selected${index !== block.answer ? " is-incorrect" : ""}` : ""}><input type="radio" name={inputId} checked={selected === index} onChange={() => onStateChange(index)} />{choice}</label>)}</div>{selected !== undefined && <div className="study-feedback"><p role="status" className={selected !== block.answer ? "is-incorrect" : undefined}>{selected === block.answer ? "Correct." : "Try another answer."}</p>{selected === block.answer && <NotePreview body={block.explanation} />}</div>}</fieldset>;
    }
    case "slider": {
      const value = typeof state === "number" ? Math.max(block.min, Math.min(block.max, state)) : block.value;
      return <div className="study-slider"><div><label htmlFor={inputId}>{block.label}</label><output ref={output} htmlFor={inputId} /></div>{block.description && <p>{block.description}</p>}<input ref={range} id={inputId} type="range" min={block.min} max={block.max} step={block.step} value={value} onChange={e => onStateChange(Number(e.target.value))} /><footer><span>{block.minLabel ?? block.min}</span><span>{block.maxLabel ?? block.max}</span></footer></div>;
    }
  }
}
