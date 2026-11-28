import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('bundled MCP saves to a headless workspace and the CLI can read it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'prototype headless-'));
  const database = join(dir, 'app.db');
  const exe = resolve(process.env.PROTOTYPE_TEST_EXE || 'src-tauri/target/release/prototype_app.exe');
  const client = new Client({ name: 'headless-test', version: '1' });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [resolve('mcp/dist/server.mjs'), '--headless', exe, database], stderr: 'pipe' }));
    const { tools } = await client.listTools();
    assert.ok(tools.find(tool => tool.name === 'study_create_session').inputSchema.properties.response);
    const response = { id: 'intro', title: 'Introduction', blocks: [] };
    const args = { title: 'Headless smoke test', requestId: 'create-once', response };
    const create = () => client.callTool({ name: 'study_create_session', arguments: args });
    const created = await create();
    assert.ok(!created.isError, created.content[0].text);
    const session = JSON.parse(created.content[0].text);
    assert.deepEqual(session.responses, [response]);
    assert.deepEqual(JSON.parse((await create()).content[0].text), session);
    const read = spawnSync(exe, ['--study-headless', database, 'study_get_session'], {
      input: JSON.stringify({ sessionId: session.id }), encoding: 'utf8', timeout: 20000,
    });
    assert.equal(read.status, 0, read.stderr);
    assert.deepEqual(JSON.parse(read.stdout), session);
    const page = await client.callTool({ name: 'study_get_session', arguments: { sessionId: session.id, responseIndex: 0 } });
    assert.equal(page.isError, undefined);
    assert.deepEqual(JSON.parse(page.content[0].text), { ...session, responseIndex: 0, responseCount: 1 });
    const denied = spawnSync(exe, ['--study-headless', database, 'study_delete_session'], {
      input: '{}', encoding: 'utf8', timeout: 20000,
    });
    assert.equal(denied.status, 1);
    assert.equal(JSON.parse(denied.stderr).code, 'unsupported');
    const missing = await client.callTool({ name: 'study_get_session', arguments: { sessionId: 'missing' } });
    assert.equal(missing.isError, true);
    assert.equal(JSON.parse(missing.content[0].text).code, 'not_found');
  } finally {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  }
});
