#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { tools, studyInstructions } from './tools.mjs';

const [mode, path, database, ...extra] = process.argv.slice(2);
const headless = mode === '--headless';
const connectionPath = mode === '--connection' ? path : process.env.PROTOTYPE_STUDY_CONNECTION;
if (headless ? !path || !database || !isAbsolute(path) || !isAbsolute(database) || extra.length
             : !connectionPath || (mode && mode !== '--connection') || database) {
  process.stderr.write('Usage: node server.mjs --connection <connection file> or --headless <absolute Prototype executable> <absolute database file>\n');
  process.exit(1);
}
const clientId = randomUUID();
const server = new Server({ name: 'prototype-study', version: '1.0.0' }, {
  capabilities: { tools: {} },
  instructions: studyInstructions,
});
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
async function send(operation, args) {
  try {
    if (headless) {
      const input = JSON.stringify(args);
      if (Buffer.byteLength(input) > 2 * 1024 * 1024) throw Error('Request exceeds 2 MiB.');
      return await new Promise((resolve, reject) => {
        const child = execFile(path, ['--study-headless', database, operation], {
          windowsHide: true, timeout: 20000, maxBuffer: 64 * 1024 * 1024,
        }, (error, stdout, stderr) => {
          try {
            const text = (error ? stderr : stdout).trim();
            JSON.parse(text);
            resolve({ content: [{ type: 'text', text }], ...(error ? { isError: true } : {}) });
          } catch {
            reject(Error(error?.message || 'Invalid headless response. Check the executable and database paths.'));
          }
        });
        child.stdin.on('error', () => {}); // Early exits are reported by the execFile callback.
        child.stdin.end(input);
      });
    }
    let connection;
    try { connection = JSON.parse(await readFile(connectionPath, 'utf8')); }
    catch { throw Error('Open Prototype and enable Agent connection in Nerd room → Study sessions. Check the configured connection file path.'); }
    let url;
    try { url = new URL(connection.url); } catch { throw Error('Invalid connection file. Enable Agent connection in Prototype again.'); }
    if (connection.apiVersion !== 1 || typeof connection.token !== 'string' || !connection.token || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/v1' || !url.port || url.username || url.password || url.search || url.hash) {
      throw Error('Invalid connection: expected a version 1 authenticated loopback URL at 127.0.0.1. Enable the connection again.');
    }
    const body = JSON.stringify({ apiVersion: 1, operation, arguments: args, clientId });
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw Error('Request exceeds 2 MiB; use shorter responses.');
    let reply;
    try { reply = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', authorization: `Bearer ${connection.token}` }, body, signal: AbortSignal.timeout(20000) }); }
    catch { throw Error('Prototype is unavailable or timed out. Open the desktop app and enable Agent connection. Retry mutations with the SAME requestId to avoid duplicates.'); }
    const data = await reply.json();
    return { content: [{ type: 'text', text: JSON.stringify(data) }], ...(reply.ok ? {} : { isError: true }) };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code: 'connection', message: error instanceof Error ? error.message : 'Study connection failed' }) }] };
  }
}
server.setRequestHandler(CallToolRequestSchema, request => {
  if (!tools.some(tool => tool.name === request.params.name)) return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code: 'connection', message: 'Unknown study tool' }) }] };
  return send(request.params.name, request.params.arguments ?? {});
});
await server.connect(new StdioServerTransport());
// Heartbeat so the app can show how many agents are connected; failures (app closed/off) are expected.
if (!headless) {
  setInterval(() => void send('study_ping', {}), 10000).unref();
  void send('study_ping', {});
}
