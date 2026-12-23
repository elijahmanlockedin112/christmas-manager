// Real key presses (Chrome DevTools Input.dispatchKeyEvent) into the app's text fields, the way the iPad does it:
// a tapped button does NOT take focus on iPad Safari, so el.click() is used (a real Chrome mouse click would blur the field).
// Checks the two things that made iPad text fields feel dead:
//   1. a keydown handler that returns false swallowed every letter (Mad Libs word),
//   2. the "wait while typing" guard held back the screen update a button tap asked for (Mad Libs Next/Enter, Secret Santa Draw).
// usage: node test/e2e/typing.mjs        (needs Chrome; set CHROME_PATH if it is not in the usual place)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const APP_PORT = 47951, DBG_PORT = 47952;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'np-typing-data-'));
const PROFILE = path.join(os.tmpdir(), 'np-typing-cdp');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(APP_PORT), XM_DATA: DATA, XM_HUE_PORT: '0', XM_PREVIEWS: '0', XM_FAKE_AI: '1' }, stdio: 'ignore' });
let chrome;
const cleanup = () => { try { chrome?.kill(); } catch {} try { srv.kill(); } catch {} setTimeout(() => { try { fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {} }, 1500); };
async function waitFor(fn, what, ms = 15000) { const t = Date.now(); for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now() - t > ms) throw new Error('timeout: ' + what); await sleep(150); } }

let failed = 0;
const check = (name, ok, got) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  (got ' + JSON.stringify(got) + ')'}`); if (!ok) failed++; };

try {
  await waitFor(() => fetch(`http://127.0.0.1:${APP_PORT}/api/whoami`).then(r => r.ok), 'server');
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${DBG_PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--mute-audio', '--window-size=1080,800', 'about:blank'], { stdio: 'ignore' });
  const target = await waitFor(async () => (await (await fetch(`http://127.0.0.1:${DBG_PORT}/json/list`)).json()).find(t => t.type === 'page'), 'chrome');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result?.result?.value; };
  const key = async (k, extra = {}) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k.length === 1 ? k : undefined, unmodifiedText: k.length === 1 ? k : undefined, ...extra }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, ...extra }); };
  const enter = () => key('Enter', { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  const label = () => ev(`document.querySelector('.host-meta')?.textContent || ''`);

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
  await waitFor(() => ev(`!!document.querySelector('[data-tab="fun"]')`), 'page loaded');
  await ev(`document.querySelector('[data-tab="fun"]').click()`);
  await waitFor(() => ev(`!!document.querySelector('#mlWord')`), 'mad libs field');

  await ev(`document.querySelector('#mlWord').focus()`);
  for (const c of 'abc') await key(c);
  await sleep(150);
  check('typing real letters into the Mad Libs word field shows them', (await ev(`document.querySelector('#mlWord').value`)) === 'abc', await ev(`document.querySelector('#mlWord').value`));
  await ev(`document.querySelector('#mlNext').click()`);
  await sleep(400);
  const l1 = await label();
  check('tapping Next while the field is focused moves to word 2', /Word 2 of/.test(l1), l1);
  for (const c of 'def') await key(c);
  await enter();
  await sleep(400);
  const l2 = await label();
  check('pressing Enter moves to word 3', /Word 3 of/.test(l2), l2);

  await ev(`document.querySelector('#ssNames').focus()`);
  await send('Input.insertText', { text: 'Mom\nDad\nGran\nE' });
  await ev(`document.querySelector('#ssDraw').click()`);
  await sleep(900);
  const drawn = await ev(`!document.querySelector('#ssNames') && /Start over/.test(document.querySelector('#ssBox').textContent)`);
  check('tapping Draw names while the box is focused shows the drawn names', drawn === true, drawn);
} catch (e) { console.log('ERROR', e.message); failed++; }
cleanup();
setTimeout(() => process.exit(failed ? 1 : 0), 2500);
