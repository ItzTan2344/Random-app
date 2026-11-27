// Opt-in: run a debug desktop build with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9238.
// Creates/updates the useful example session in the connected app. Does not touch notes or the sketch board.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const browser = await chromium.connectOverCDP(process.env.STUDY_CDP_URL || 'http://127.0.0.1:9238');
const clients = [];
const probeRequests = [];
const probe = createServer((req,res) => { probeRequests.push(req.url); res.end('probe'); });
try {
  const page = browser.contexts()[0].pages().find(p => p.url().startsWith('http://tauri.localhost'));
  assert.ok(page, 'Open the desktop app before running this test');
  await new Promise(resolve => probe.listen(0,'127.0.0.1',resolve));
  await page.getByRole('button',{ name: 'Nerd room', exact:true }).click();
  await page.getByRole('button',{ name: 'Study sessions', exact:true }).click();
  if (process.env.STUDY_EXPECT_RESTART === '1') assert.equal(await page.locator('.study-connection > summary > span:last-child').textContent(),'Off','Agent connection starts disabled after restart');
  const details = page.locator('.study-connection');
  if (!(await details.evaluate(el => el.hasAttribute('open')))) {
    await details.locator('> summary').click();
  }
  await details.locator('button:not([disabled])').waitFor();
  const enable = page.getByRole('button',{ name:'Enable agent connection',exact:true });
  if (await enable.count()) await enable.click();
  await page.getByRole('button',{ name:'Disconnect agents',exact:true }).waitFor();
  await details.locator('summary').getByText(/\d+ agents? connected/).waitFor();
  const config = JSON.parse(await page.locator('.study-connection pre').textContent());
  const launch = config.mcpServers['prototype-study'];
  for (let i=0;i<2;i++) {
    const client = new Client({name:`desktop-test-${i}`,version:'1'});
    clients.push(client);
    await client.connect(new StdioClientTransport({command:process.execPath,args:launch.args,stderr:'pipe'}));
  }
  const call = async (name,args={},client=clients[0]) => {
    const result = await client.callTool({name,arguments:args});
    const data = JSON.parse(result.content[0].text);
    if (result.isError) throw Object.assign(Error(data.message),data);
    return data;
  };
  const example = JSON.parse(await readFile(new URL('../mcp/example-response.json',import.meta.url),'utf8'));
  const existing = (await call('study_list_sessions')).find(s => s.title==='Acceleration — interactive study');
  let session = existing ? await call('study_get_session',{sessionId:existing.id}) : await call('study_create_session',{title:'Acceleration — interactive study',requestId:'desktop-example-create-v1',response:example});
  const update = {sessionId:session.id,expectedRevision:session.revision,requestId:randomUUID(),response:example};
  session = await call('study_update_response',update);
  assert.deepEqual(await call('study_update_response',update),session,'Retry must return the same outcome');
  await page.getByRole('button',{ name:/Acceleration — interactive study/ }).click();
  await page.getByRole('heading',{ name:example.title }).waitFor();
  await page.locator('.nerd-diagram svg').waitFor();
  const frame = page.frameLocator('iframe[title="Try constant acceleration"]');
  await frame.locator('body[data-booted="true"]').waitFor();
  assert.equal(await frame.locator('#v').textContent(),'6.0');
  await frame.locator('#a').fill('4');
  assert.equal(await frame.locator('#v').textContent(),'12.0');
  if (process.env.STUDY_EXPECT_RESTART === '1') assert.equal(await page.getByRole('radio',{name:'It quadruples',exact:true}).isChecked(),true,'Quiz choice persists after app restart');
  await page.getByRole('radio',{name:'It quadruples',exact:true}).check();
  await page.getByText('Correct.',{exact:true}).waitFor();
  // WebView2 injects some initialization into subframes despite main-frame-only flags.
  // Verify commands cannot affect storage, rather than asserting that a namespace is absent.
  const quiz = example.blocks.find(b=>b.id==='check');
  const checks = await frame.locator('body').evaluate(async (_, {probeUrl,sessionId,quiz}) => {
    let parentBlocked=false,fetchBlocked=false,storageBlocked=false;
    try { void parent.document.body; } catch { parentBlocked=true; }
    try { await fetch(probeUrl); } catch { fetchBlocked=true; }
    try { localStorage.setItem('probe','x'); } catch { storageBlocked=true; }
    const image = document.createElement('img'); image.src=probeUrl+'/image'; document.body.appendChild(image);
    const child = document.createElement('iframe'); child.src=probeUrl+'/frame'; document.body.appendChild(child);
    const invoke = window.__TAURI_INTERNALS__?.invoke;
    let ipcResult = 'absent', sqlResult = 'absent';
    if(invoke) {
      ipcResult = await Promise.race([
        invoke('study_request',{operation:'study_set_interaction',arguments:{sessionId,responseId:'acceleration-lesson',blockId:'check',definition:quiz,value:0}}).then(()=> 'allowed',()=> 'blocked'),
        new Promise(resolve=>setTimeout(()=>resolve('unavailable'),500))
      ]);
      sqlResult = await Promise.race([
        invoke('plugin:sql|execute',{db:'sqlite:app.db',query:"UPDATE study_interactions SET value='0' WHERE session_id=?1",values:[sessionId]}).then(()=> 'allowed',()=> 'blocked'),
        new Promise(resolve=>setTimeout(()=>resolve('unavailable'),500))
      ]);
    }
    return {parentBlocked,fetchBlocked,storageBlocked,ipcResult,sqlResult,popupBlocked:window.open(probeUrl)===null};
  },{probeUrl:`http://127.0.0.1:${probe.address().port}`,sessionId:session.id,quiz});
  assert.equal(checks.parentBlocked,true); assert.equal(checks.fetchBlocked,true); assert.equal(checks.storageBlocked,true); assert.equal(checks.popupBlocked,true);
  assert.notEqual(checks.ipcResult,'allowed');
  assert.notEqual(checks.sqlResult,'allowed');
  const stored = await page.evaluate(async sessionId => window.__TAURI_INTERNALS__.invoke('study_request',{operation:'study_get_interactions',arguments:{sessionId}}),session.id);
  assert.equal(stored.find(i=>i.blockId==='check').value,1,'Artifact cannot write through app commands or the SQL plugin');
  // A second agent adds a follow-up while the view stays mounted.
  const followup = {id:`followup-${randomUUID()}`,title:'A second look',prompt:'Why does distance grow faster?',blocks:[{id:'explanation',type:'markdown',body:'You gain velocity throughout the interval, so each later second covers more distance.'}]};
  const before = session;
  session = await call('study_append_response',{sessionId:session.id,expectedRevision:session.revision,requestId:randomUUID(),response:followup},clients[1]);
  await page.getByRole('heading',{name:'A second look',exact:true}).waitFor();
  await assert.rejects(call('study_append_response',{sessionId:session.id,expectedRevision:before.revision,requestId:randomUUID(),response:{...followup,id:randomUUID()}}),e=>e.code==='conflict');
  await call('study_undo',{sessionId:session.id,expectedRevision:session.revision,requestId:randomUUID()});
  await page.getByRole('heading',{name:'A second look',exact:true}).waitFor({state:'detached'});
  assert.equal(await page.getByRole('radio',{name:'It quadruples',exact:true}).isChecked(),true);
  await page.getByRole('button',{name:'Write',exact:true}).click();
  await page.getByRole('button',{name:'Study sessions',exact:true}).click();
  await page.getByRole('radio',{name:'It quadruples',exact:true}).waitFor();
  assert.equal(await page.getByRole('radio',{name:'It quadruples',exact:true}).isChecked(),true);
  assert.deepEqual(probeRequests,[],'Artifact must not issue external requests');
  console.log('PASS: real WebView2 renderer, all blocks, Mermaid, persisted quiz state, two MCP clients, revisions, retries, undo, live updates, and HTML isolation.');
  console.log(`Example session: ${session.id}`);
} finally {
  probe.closeAllConnections?.();
  await Promise.allSettled([
    ...clients.map(client => client.close()),
    probe.listening ? new Promise(resolve=>probe.close(resolve)) : Promise.resolve(),
    browser.close(),
  ]);
}
