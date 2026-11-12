import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const path = new URL(`../.note-preview-test-${process.pid}.mjs`, import.meta.url);
const source = await readFile(new URL('../src/NotePreview.tsx', import.meta.url), 'utf8');
await writeFile(path, ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText);
let NotePreview;
try { ({ NotePreview } = await import(path.href)); }
finally { await unlink(path); }
const render = body => renderToStaticMarkup(React.createElement(NotePreview, { body, openNote() {} }));

test('wiki links support aliases and punctuation without changing code', () => {
  const html = render('See [[Linear algebra|vectors]] and [[A & B]].\n\n`[[code]]`\n\n```text\n[[example]]\n```');
  assert.match(html, /nerd-wikilink[^>]*>vectors<\/button>/);
  assert.match(html, />A &amp; B<\/button>/);
  assert.match(html, /<code>\[\[code\]\]<\/code>/);
  assert.match(html, /\[\[example\]\]/);
  assert.equal((html.match(/nerd-wikilink/g) || []).length, 2);
});
test('raw HTML and unsafe links cannot execute', () => {
  const html = render('<script>alert(1)</script>\n\n[bad](javascript:alert%281%29)\n\n[safe](https://example.com)');
  assert.doesNotMatch(html, /<script|href="javascript:/);
  assert.match(html, /href="https:\/\/example.com"/);
  assert.match(html, /rel="noreferrer"/);
});
test('renders tables, tasks and headings', () => {
  const html = render('# Topic\n\n- [x] Learned\n\n| A | B |\n| - | - |\n| 1 | 2 |');
  assert.match(html, /<h1>Topic<\/h1>/);
  assert.match(html, /<table>/);
  assert.match(html, /type="checkbox"/);
});

test('remote note images cannot trigger tracking requests', () => {
  const html = render('![private](https://tracker.example/pixel)');
  assert.doesNotMatch(html, /<img|src="https:/);
  assert.match(html, /Image blocked for privacy/);
});
