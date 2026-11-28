#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { tools, studyInstructions } from './tools.mjs';

const argv = process.argv.slice(2);
const headless = argv.length === 3 && argv[0] === '--headless' && isAbsolute(argv[1]) && isAbsolute(argv[2]);
const cliConnection = argv.length === 2 && argv[0] === '--connection' ? argv[1] : '';
const envConnection = argv.length === 0 ? process.env.PROTOTYPE_STUDY_CONNECTION : '';
const connectionPath = cliConnection || envConnection;
if (!headless && !connectionPath) {
  process.stderr.write('Usage: node server.mjs --connection <connection file> or --headless <absolute Prototype executable> <absolute database file>\n');
  process.exit(1);
}
const [, path, database] = argv;
const clientId = randomUUID();
const shutdown = new AbortController();
// Leave room for the JSON-RPC envelope inside the SDK's default 10 MiB read buffer.
const maxStdioResultBytes = 10 * 1024 * 1024 - 64 * 1024;
const sessionMutations = new Set(['study_create_session', 'study_append_response', 'study_update_response', 'study_undo']);
class StudyError extends Error {
  constructor(code, message, field) {
    super(message);
    this.code = code;
    if (field) this.field = field;
  }
}
const server = new Server({ name: 'prototype-study', version: '1.0.0' }, {
  capabilities: { tools: {} },
  instructions: studyInstructions,
});
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
async function send(operation, args) {
  try {
    if (headless) {
      const input = JSON.stringify(args);
      if (Buffer.byteLength(input) > 2 * 1024 * 1024) throw new StudyError('validation', 'Request exceeds 2 MiB.', 'arguments');
      return await new Promise((resolve, reject) => {
        const child = execFile(path, ['--study-headless', database, operation], {
          windowsHide: true, timeout: 20000, maxBuffer: 64 * 1024 * 1024,
        }, (error, stdout, stderr) => {
          try {
            const text = (error ? stderr : stdout).trim();
            JSON.parse(text);
            resolve({ content: [{ type: 'text', text }], ...(error ? { isError: true } : {}) });
          } catch {
            if (error?.killed || error?.code === 'ETIMEDOUT') {
              reject(new StudyError('connection', 'Prototype timed out. Retry mutations with the SAME requestId to avoid duplicates.'));
            } else {
              reject(new StudyError('connection', 'Invalid headless response. Check the executable and database paths.'));
            }
          }
        });
        child.stdin.on('error', () => {}); // Early exits are reported by the execFile callback.
        child.stdin.end(input);
      });
    }
    let rawConnection;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        rawConnection = await readFile(connectionPath, 'utf8');
        break;
      } catch (err) {
        if (attempt < 2 && (err?.code === 'ENOENT' || err?.code === 'EPERM' || err?.code === 'EBUSY')) {
          await new Promise(resolve => setTimeout(resolve, 50));
          continue;
        }
        throw new StudyError('connection', 'Open Prototype and enable Agent connection in Nerd room → Study sessions. Check the configured connection file path.');
      }
    }
    let connection;
    try { connection = JSON.parse(rawConnection); }
    catch { throw new StudyError('connection', 'Invalid connection file. Enable Agent connection in Prototype again.'); }
    let url;
    try { url = new URL(connection.url); } catch { throw new StudyError('connection', 'Invalid connection file. Enable Agent connection in Prototype again.'); }
    if (connection.apiVersion !== 1 || typeof connection.token !== 'string' || !connection.token || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/v1' || !url.port || url.username || url.password || url.search || url.hash) {
      throw new StudyError('connection', 'Invalid connection: expected a version 1 authenticated loopback URL at 127.0.0.1. Enable the connection again.');
    }
    if (connection.pid !== undefined) {
      if (!Number.isInteger(connection.pid) || connection.pid <= 0) {
        throw new StudyError('connection', 'Invalid connection file. Enable Agent connection in Prototype again.');
      }
      try { process.kill(connection.pid, 0); }
      catch (err) {
        if (err?.code === 'ESRCH') {
          throw new StudyError('connection', 'Open Prototype and enable Agent connection in Nerd room → Study sessions. Check the configured connection file path.');
        }
      }
    }
    const body = JSON.stringify({ apiVersion: 1, operation, arguments: args, clientId });
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw new StudyError('validation', 'Request exceeds 2 MiB; use shorter responses.', 'arguments');
    let reply;
    let raw;
    try {
      const signal = AbortSignal.any([AbortSignal.timeout(20000), shutdown.signal]);
      reply = await fetch(url, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', authorization: `Bearer ${connection.token}` }, body, signal });
      raw = await reply.text();
    } catch {
      throw new StudyError('connection', 'Prototype is unavailable or timed out. Open the desktop app and enable Agent connection. Retry mutations with the SAME requestId to avoid duplicates.');
    }
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new StudyError('connection', `Unexpected non-JSON response (HTTP ${reply.status}). Open Prototype and re-enable Agent connection.`); }
    return { content: [{ type: 'text', text: JSON.stringify(data) }], ...(reply.ok ? {} : { isError: true }) };
  } catch (error) {
    const code = error instanceof StudyError ? error.code : 'connection';
    const message = error instanceof Error ? error.message : 'Study connection failed';
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, ...(error?.field ? { field: error.field } : {}) }) }] };
  }
}
server.setRequestHandler(CallToolRequestSchema, async request => {
  if (!tools.some(tool => tool.name === request.params.name)) return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code: 'unsupported', message: 'Unknown study tool' }) }] };
  const { name, arguments: args } = request.params;
  const result = await send(name, args ?? {});
  if (Buffer.byteLength(JSON.stringify(result)) <= maxStdioResultBytes) return result;
  if (!result.isError && sessionMutations.has(name)) {
    const { responses, ...summary } = JSON.parse(result.content[0].text);
    return { content: [{ type: 'text', text: JSON.stringify({ ...summary, responseCount: responses.length, responsesOmitted: true }) }] };
  }
  const message = name === 'study_get_session' && args?.responseIndex === undefined
    ? 'Session is too large for one MCP reply. Call study_get_session with responseIndex to read one response at a time.'
    : 'Result is too large for an MCP reply. Open the data in Prototype.';
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code: 'result_too_large', message }) }] };
});
await server.connect(new StdioServerTransport());
// Heartbeat so the app can show how many agents are connected; failures (app closed/off) are expected.
if (!headless) {
  let pingInFlight = false;
  const ping = () => {
    if (pingInFlight || shutdown.signal.aborted) return;
    pingInFlight = true;
    void send('study_ping', {}).finally(() => { pingInFlight = false; });
  };
  const heartbeat = setInterval(ping, 10000);
  heartbeat.unref();
  server.onclose = () => {
    clearInterval(heartbeat);
    shutdown.abort();
  };
  ping();
}
