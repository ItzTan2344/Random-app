const string = (description, maxLength) => ({ type: 'string', description, ...(maxLength ? { maxLength } : {}) });
const id = string('Stable unique id', 200);
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const block = (type, properties) => object({ id, type: { const: type, type: 'string' }, ...properties });
const slider = block('slider', { label: string('What this value represents'), min: { type: 'number' }, max: { type: 'number' }, step: { type: 'number', exclusiveMinimum: 0 }, value: { type: 'number' }, minLabel: string('Optional minimum label'), maxLabel: string('Optional maximum label'), description: string('Optional context') });
slider.required = slider.required.filter(k => !['minLabel','maxLabel','description'].includes(k));
export const responseSchema = object({
  id,
  title: string('Short response heading', 500),
  prompt: string('Optional original user prompt or follow-up context', 65536),
  blocks: { type: 'array', maxItems: 100, items: { oneOf: [
    block('markdown', { body: string('Concise Markdown explanation; supports GFM, Mermaid fences, and LaTeX ($inline$, $$block$$). Use **key terms** sparingly for purple emphasis, `inline code` for cyan technical terms, and *emphasis* for amber accents. Highlight only important words, not whole paragraphs. These styles also work in reveal bodies and quiz explanations.') }),
    block('diagram', { source: string('Mermaid diagram source') }),
    block('quiz', { question: string('A short question'), choices: { type: 'array', minItems: 2, maxItems: 20, items: string('Choice text') }, answer: { type: 'integer', minimum: 0, description: 'Zero-based correct choice index' }, explanation: string('Short feedback in Markdown') }),
    block('reveal', { label: string('Optional detail heading'), body: string('Optional detail in Markdown') }),
    slider,
    block('html', { title: string('Accessible title', 500), html: string('Self-contained HTML with inline CSS/JS/SVG/canvas. No external URLs, imports, fetch, frames, storage or desktop APIs. Maximum 256 KiB UTF-8.') }),
  ] } },
}, ['id','title','blocks']);
const mutation = { sessionId: id, expectedRevision: { type: 'integer', minimum: 0 }, requestId: string('Unique idempotency key. Reuse only when retrying the exact same request.', 200) };
const tool = (name, description, properties = {}, required) => ({ name, description, inputSchema: object(properties, required), annotations: { readOnlyHint: !['study_create_session','study_append_response','study_update_response','study_undo'].includes(name), destructiveHint: false, idempotentHint: true, openWorldHint: false } });
export const tools = [
  tool('study_list_sessions','List saved Nerd room study sessions, IDs, revisions, and response counts.'),
  tool('study_get_session','Read an entire session before revising it. Use its current revision for mutations.',{ sessionId: id }),
  tool('study_create_session','Create an empty saved session. Add content with study_append_response. Returns the persisted document.',{ title: string('Session topic',500),requestId: mutation.requestId },['title','requestId']),
  tool('study_append_response','Append a COMPLETE study response. All blocks render together. Mix short explanations with diagrams, questions, and useful interactive visuals. Example response: {"id":"lesson-1","title":"Acceleration","blocks":[{"id":"intro","type":"markdown","body":"Acceleration changes velocity."},{"id":"check","type":"quiz","question":"What changes?","choices":["Velocity","Mass"],"answer":0,"explanation":"Acceleration is a change in velocity over time."}]}',{ ...mutation,response: responseSchema }),
  tool('study_update_response','Replace an existing response by its ID. Preserve IDs of unchanged blocks so learner state survives. Read the current session first.',{ ...mutation,response: responseSchema }),
  tool('study_undo','Undo the latest document edit while keeping the revision monotonic. Learner interaction values are not an undo history.',mutation),
  tool('study_list_notes','List saved notebook note IDs and titles for study context.'),
  tool('study_get_note','Read a saved notebook note as Markdown.',{ noteId: id }),
];
