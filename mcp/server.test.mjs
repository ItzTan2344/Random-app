import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('stdio MCP initializes, advertises typed tools, forwards operations and handles errors', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'prototype-mcp-'));
  const path = join(dir, 'connection.json');
  const received = [];
  let serverError;
  let forceNonJson = false;
  let largeResult = false;
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.headers.authorization, 'Bearer testing');
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const envelope = JSON.parse(Buffer.concat(chunks)); if (envelope.operation !== 'study_ping') received.push(envelope); assert.equal(typeof envelope.clientId, 'string');
      if (forceNonJson) {
        res.statusCode = 404; res.setHeader('content-type', 'text/html'); res.end('<html>Not Found</html>'); return;
      }
      res.setHeader('content-type', 'application/json');
      if (largeResult && ['study_get_session', 'study_append_response'].includes(envelope.operation)) {
        const full = envelope.arguments.responseIndex === undefined;
        res.end(JSON.stringify({ id: 's1', revision: 12, responses: [{ body: 'x'.repeat(full ? 10 * 1024 * 1024 : 3) }] }));
      } else if (envelope.operation === 'study_get_session') {
        res.statusCode = 400; res.end(JSON.stringify({ code: 'not_found', message: 'Session not found' }));
      } else if (envelope.operation === 'study_update_response') {
        res.statusCode = 400; res.end(JSON.stringify({ code: 'conflict', message: 'Read the session again', currentRevision: 3 }));
      } else res.end(JSON.stringify(envelope.operation === 'study_list_sessions' ? [] : { id: 's1', revision: 0 }));
    } catch (err) {
      serverError = err;
      res.statusCode = 500;
      res.end(JSON.stringify({ code: 'connection', message: String(err) }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await writeFile(path, JSON.stringify({ apiVersion: 1, url: `http://127.0.0.1:${server.address().port}/v1`, token: 'testing' }));
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('server.mjs', import.meta.url)), '--connection', path], stderr: 'pipe' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 8);
    assert.equal(tools.find(t => t.name === 'study_append_response').inputSchema.properties.response.properties.blocks.items.oneOf.length, 6);
    const list = await client.callTool({ name: 'study_list_sessions', arguments: {} });
    assert.deepEqual(JSON.parse(list.content[0].text), []);
    const response = { id: 'r1', title: 'Hello', blocks: [] };
    const toolArgs = {
      study_create_session: { title: 'Topic', requestId: 'r1', response },
      study_append_response: { sessionId: 's1', expectedRevision: 0, requestId: 'r1', response },
      study_update_response: { sessionId: 's1', expectedRevision: 0, requestId: 'r1', response },
      study_undo: { sessionId: 's1', expectedRevision: 0, requestId: 'r1' },
      study_list_notes: {},
      study_get_note: { noteId: 'n1' },
    };
    for (const [name, args] of Object.entries(toolArgs)) {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError === true, name === 'study_update_response');
    }
    const missing = await client.callTool({ name: 'study_get_session', arguments: { sessionId: 'absent' } });
    assert.equal(missing.isError, true);
    assert.equal(JSON.parse(missing.content[0].text).code, 'not_found');
    assert.equal(received[0].apiVersion, 1);
    assert.equal(received[0].operation, 'study_list_sessions');

    const unknownTool = await client.callTool({ name: 'study_delete_session', arguments: {} });
    assert.equal(unknownTool.isError, true);
    assert.equal(JSON.parse(unknownTool.content[0].text).code, 'unsupported');

    const tooLarge = await client.callTool({ name: 'study_append_response', arguments: { sessionId: 's1', expectedRevision: 0, requestId: 'big', response: { id: 'r', title: 'T', blocks: [{ id: 'b', type: 'markdown', body: 'x'.repeat(2 * 1024 * 1024) }] } } });
    assert.equal(tooLarge.isError, true);
    assert.equal(JSON.parse(tooLarge.content[0].text).code, 'validation');

    largeResult = true;
    const largeSession = await client.callTool({ name: 'study_get_session', arguments: { sessionId: 's1' } });
    assert.equal(JSON.parse(largeSession.content[0].text).code, 'result_too_large');
    const saved = await client.callTool({ name: 'study_append_response', arguments: toolArgs.study_append_response });
    assert.equal(saved.isError, undefined);
    assert.deepEqual(JSON.parse(saved.content[0].text), { id: 's1', revision: 12, responsesOmitted: true, responseCount: 1 });
    const page = await client.callTool({ name: 'study_get_session', arguments: { sessionId: 's1', responseIndex: 0 } });
    assert.deepEqual(JSON.parse(page.content[0].text).responses, [{ body: 'xxx' }]);
    largeResult = false;

    forceNonJson = true;
    const nonJson = await client.callTool({ name: 'study_list_sessions', arguments: {} });
    assert.equal(nonJson.isError, true);
    assert.match(JSON.parse(nonJson.content[0].text).message, /HTTP 404/);
    forceNonJson = false;

    await writeFile(path, JSON.stringify({ apiVersion: 1, url: `http://127.0.0.1:${server.address().port}/v1`, token: 'testing', pid: 99999999 }));
    const beforeDeadPid = received.length;
    const deadPid = await client.callTool({ name: 'study_list_sessions', arguments: {} });
    assert.equal(deadPid.isError, true);
    assert.equal(received.length, beforeDeadPid);

    await writeFile(path, '{}');
    const offline = await client.callTool({ name: 'study_list_sessions', arguments: {} });
    assert.equal(offline.isError, true);
    assert.match(offline.content[0].text, /Enable|connection/i);
    await writeFile(path, JSON.stringify({ apiVersion: 1, url: 'https://external.example/v1', token: 'secret' }));
    const invalid = await client.callTool({ name: 'study_list_sessions', arguments: {} });
    assert.equal(invalid.isError, true);
    assert.match(invalid.content[0].text, /loopback|127.0.0.1/i);
    assert.ifError(serverError);
  } finally {
    server.closeAllConnections?.();
    await Promise.allSettled([
      client.close(),
      new Promise(resolve => server.close(resolve)),
      rm(dir, { recursive: true, force: true }),
    ]);
  }
});
