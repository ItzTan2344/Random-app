import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../src/db.ts', import.meta.url), 'utf8');
async function storage(mock) {
  globalThis.__storageMock = mock;
  const mocked = source
    .replace('import Database from "@tauri-apps/plugin-sql";', 'const Database = globalThis.__storageMock;')
    .replace('import { invoke } from "@tauri-apps/api/core";', 'const invoke = globalThis.__storageMock.invoke;');
  const js = ts.transpileModule(mocked, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js + `\n// ${Math.random()}`).toString('base64'));
}
test('failed connection can be retried', async () => {
  let attempts = 0;
  const store = await storage({ load: async () => { if (++attempts === 1) throw Error('offline'); return { execute: async () => ({}), select: async () => [] }; } });
  await assert.rejects(store.db(), /offline/);
  await store.db();
  assert.equal(attempts, 2);
});
test('writes stay ordered and failed drafts survive reads and subsequent saves', async () => {
  const saved = new Map(); let fail = false; let active = 0; let maximum = 0;
  const store = await storage({ load: async () => ({
    execute: async (sql, params) => {
      if (!sql.startsWith('INSERT INTO kv')) return {};
      maximum = Math.max(maximum, ++active);
      await new Promise(resolve => setTimeout(resolve, params[1] === 'old' ? 20 : 1));
      active--;
      if (fail) throw Error('disk full');
      saved.set(params[0], params[1]); return {};
    },
    select: async (_, [key] = []) => saved.has(key) ? [{ value: saved.get(key) }] : [],
  }) });
  await Promise.all([store.setKv('board', 'old'), store.setKv('board', 'new')]);
  assert.equal(maximum, 1);
  assert.equal(await store.getKv('board'), 'new');
  fail = true;
  await assert.rejects(store.setKv('notes', 'unsaved draft'), /disk full/);
  await assert.rejects(store.getKv('notes'), /disk full/);
  fail = false;
  assert.equal(await store.getKv('notes'), 'unsaved draft');
  await store.setKv('notes', 'recovered');
  assert.equal(saved.get('notes'), 'recovered');
});
test('backup retries failed drafts before taking a snapshot', async () => {
  const saved = new Map();
  let fail = true;
  let snapshot;
  const store = await storage({ load: async () => ({
    execute: async (sql, params) => {
      if (sql.startsWith('INSERT INTO kv')) {
        if (fail) throw Error('disk full');
        saved.set(...params);
      }
      if (sql.startsWith('VACUUM INTO')) snapshot = new Map(saved);
      return {};
    },
    select: async (sql) => sql.includes('sqlite_master') ? [] : [{ name: 'main', file: 'app.db' }],
  }) });
  await assert.rejects(store.setKv('notes', 'latest draft'), /disk full/);
  await assert.rejects(store.backupDatabase(), /disk full/);
  fail = false;
  assert.match(await store.backupDatabase(), /^app\.db\.backup-/);
  assert.equal(snapshot.get('notes'), 'latest draft');
});
test('local date uses calendar components rather than locale formatting', async () => {
  const store = await storage({});
  assert.equal(store.localDate(new Date(2026, 0, 2, 23)), '2026-01-02');
});
test('due labels are relative near today and dated otherwise', async () => {
  const { dueLabel } = await storage({});
  assert.equal(dueLabel('2026-03-01', '2026-03-01'), 'Today');
  assert.equal(dueLabel('2026-03-01', '2026-02-28'), 'Tomorrow');
  assert.equal(dueLabel('2025-12-31', '2026-01-01'), 'Yesterday');
  assert.match(dueLabel('2026-03-09', '2026-03-01'), /9/);
  assert.doesNotMatch(dueLabel('2026-03-09', '2026-03-01'), /2026/);
  assert.match(dueLabel('2027-03-09', '2026-03-01'), /2027/);
});
test('repeating tasks land on the next date after today', async () => {
  const { nextDue } = await storage({});
  assert.equal(nextDue('2026-03-01', 'daily', '2026-03-01'), '2026-03-02');
  assert.equal(nextDue('2026-02-20', 'daily', '2026-03-01'), '2026-03-02');
  assert.equal(nextDue('2026-03-02', 'weekly', '2026-03-11'), '2026-03-16');
  assert.equal(nextDue('2026-01-31', 'monthly', '2026-01-31'), '2026-02-28');
  assert.equal(nextDue('2026-12-15', 'monthly', '2026-12-01'), '2027-01-15');
  assert.equal(nextDue(null, 'weekly', '2026-03-01'), '2026-03-08');
});
test('monthly tasks retain their original day after a short month', async () => {
  const { toggleTask } = await storage({});
  const task = { id: 1, done: 0, repeat: 'monthly', due: '2027-01-31' };
  const [, feb] = toggleTask(task, '2027-01-31');
  assert.deepEqual(feb, ['2027-02-28', 31, 1]);
  const [, mar] = toggleTask({ ...task, due: feb[0], repeat_day: feb[1] }, '2027-02-28');
  assert.deepEqual(mar, ['2027-03-31', 31, 1]);
});

test('legacy task table migration is delegated to SQLite and can be retried', async () => {
  let legacy = true;
  let attempts = 0;
  const store = await storage({
    load: async () => ({
      execute: async () => ({}),
      select: async () => [{ sql: legacy ? "CHECK (kind IN ('study'))" : "kind TEXT" }],
    }),
    invoke: async (command) => {
      assert.equal(command, 'migrate_task_lists');
      if (++attempts === 1) throw Error('disk full');
      legacy = false;
    },
  });
  await assert.rejects(store.db(), /disk full/);
  await store.db();
  assert.equal(attempts, 2);
});

test('display and recurrence handle dates outside the supported range', async () => {
  const { dueLabel, nextDue, toggleTask } = await storage({});
  assert.match(nextDue('0250-01-01', 'daily', '2026-11-27'), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(nextDue('10000-01-01', 'daily', '2026-11-27'), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(dueLabel('250-01-02', '2026-11-27'), '250-01-02');
  assert.equal(dueLabel('10000-01-01', '2026-11-27'), '10000-01-01');
  assert.deepEqual(
    toggleTask({ id: 1, done: 0, repeat: 'daily', due: '9999-12-31' }, '2026-11-27'),
    ['UPDATE tasks SET done = $1 WHERE id = $2', [1, 1]],
  );
});
