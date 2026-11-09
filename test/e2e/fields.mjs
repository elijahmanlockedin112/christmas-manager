// Every text field on the iPad, typed into like a person would: tap it, type slowly while the
// server keeps sending state (lights changing, Alexa status, etc.), then check the text is still
// there, the field still has focus (the keyboard stays up) and it wasn't rebuilt underneath.
// Own server on 47936 with a temp data dir.  node test/e2e/fields.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 47936, BASE = `http://127.0.0.1:${PORT}`;
const DATA = path.join(os.tmpdir(), 'np-fields-data');
fs.rmSync(DATA, { recursive: true, force: true });
const srv = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), XM_DATA: DATA, XM_HUE_PORT: '0', XM_PREVIEWS: '0', XM_FAKE_AI: '1' }, stdio: 'ignore' });
for (let i = 0; i < 40; i++) { try { await fetch(`${BASE}/api/state`); break; } catch { await sleep(200); } }
const act = (name, args = {}) => fetch(`${BASE}/api/act/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) }).then(r => r.json());

for (const n of ['Elijah', 'Trinity', 'Bryson']) await act('game.addPlayer', { name: n });
await act('ai.setKey', { key: 'sk-ant-fake-for-tests' }).catch(() => {});

// keep the server broadcasting state the whole time, like a real evening does
let churn = true, b = 0;
(async () => { while (churn) { await act('lights.set', { brightness: (b++ % 2) ? 0.7 : 0.8 }); await sleep(300); } })();
// a phone that keeps dropping off Wi-Fi and coming back (changes who is online)
(async () => {
  while (churn) {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?role=player&pid=phoneprobe`);
    await new Promise(r => (ws.onopen = r));
    ws.send(JSON.stringify({ type: 'join', name: 'Wesley', team: 'red' }));
    await sleep(1100); ws.close(); await sleep(900);
  }
})();

const chrome = await launch({ port: 9346 });
let fails = 0, total = 0;
try {
  await chrome.page(`${BASE}/tv`, { width: 960, height: 540 }); // the TV reports fps etc. like the real one
  const ipad = await chrome.page(`${BASE}/`, { width: 1180, height: 820, mobile: true });
  await sleep(1500);
  for (const tab of ['lights', 'music', 'games', 'fun', 'tv', 'setup']) {
    await ipad.tap(`.tab[data-tab="${tab}"]`); await sleep(500);
    const fields = await ipad.eval(`[...document.querySelectorAll('.view.on input, .view.on textarea')].filter(e => { const t = (e.type || 'text'); if (!/^(text|search|number|email|url|password|tel|textarea)$/.test(t) && e.tagName !== 'TEXTAREA') return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled; }).map((e, i) => { e.dataset.fprobe = '${tab}-' + i; return { sel: '[data-fprobe="${tab}-' + i + '"]', id: e.id || e.placeholder || e.name || ('#' + i), num: e.type === 'number' }; })`);
    for (const f of fields) {
      total++;
      let why = '';
      try {
        await ipad.tap(f.sel);
        const focused = await ipad.eval(`document.activeElement === document.querySelector(${JSON.stringify(f.sel)})`);
        if (!focused) why = 'tap did not focus it';
        else {
          await ipad.eval(`(() => { const e = document.querySelector(${JSON.stringify(f.sel)}); window.__probe = e; e.value = ''; })()`);
          const txt = f.num ? '12345' : 'snowy';
          for (const ch of txt) { await ipad.type(ch); await sleep(350); }
          await sleep(1200);
          const r = await ipad.eval(`(() => { const e = window.__probe; return { connected: e.isConnected, focus: document.activeElement === e, value: e.value }; })()`);
          if (!r.connected) why = 'field was rebuilt while typing (keyboard would close, text lost)';
          else if (!r.focus) why = 'field lost focus while typing (keyboard would close)';
          else if (r.value !== txt) why = `text changed to "${r.value}"`;
        }
      } catch (e) { why = e.message; }
      if (why) fails++;
      console.log(`${why ? 'FAIL' : 'PASS'}  ${tab}: ${f.id}${why ? '  ' + why : ''}`);
      await ipad.eval(`document.activeElement?.blur?.()`);
    }
  }
  if (ipad.errors.length) console.log('page errors:', ipad.errors.slice(0, 5));
} finally {
  churn = false; await chrome.close(); srv.kill(); await sleep(300); fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${total - fails}/${total} fields keep their text`);
process.exit(fails ? 1 : 0);
