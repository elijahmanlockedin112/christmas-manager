// Screenshots of every game's iPad screen at the family iPad's size (1080x810 landscape), for design review,
// plus a check that the main tap targets are big. Own server on 47937, temp data.
// node test/e2e/ipad-games.mjs [outDir]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = process.argv[2] || path.join(os.tmpdir(), 'np-ipad-games');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 47937, BASE = `http://127.0.0.1:${PORT}`;
const DATA = path.join(os.tmpdir(), 'np-ipad-games-data');
fs.rmSync(DATA, { recursive: true, force: true });
const srv = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), XM_DATA: DATA, XM_HUE_PORT: '0', XM_PREVIEWS: '0', XM_FAKE_AI: '1' }, stdio: 'ignore' });
for (let i = 0; i < 40; i++) { try { await fetch(`${BASE}/api/state`); break; } catch { await sleep(200); } }
const act = (name, args = {}) => fetch(`${BASE}/api/act/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) }).then(r => r.json());
const state = () => fetch(`${BASE}/api/state`).then(r => r.json());

for (const n of ['Elijah', 'Trinity', 'Bryson', 'Wesley', 'Crystal']) await act('game.addPlayer', { name: n });
const W = +(process.env.W || 1080), H = +(process.env.H || 810);
const chrome = await launch({ port: 9347 });
const small = [], passes = [];
try {
  var tv = await chrome.page(`${BASE}/tv`, { width: 1920, height: 1080, scale: 0.5 });
  const ipad = await chrome.page(`${BASE}/`, { width: W, height: H, mobile: true });
  await sleep(1200);
  const shot = async name => {
    await sleep(700);
    await ipad.shot(path.join(OUT, `${name}.png`));
    // every button in the game area should be an easy target (44 px is Apple's minimum; we want more)
    const tiny = await ipad.eval(`[...document.querySelectorAll('.view.on button, .view.on .btn')].filter(b => { const r = b.getBoundingClientRect(); return r.width && r.height && (r.height < 52 || r.width < 52); }).map(b => (b.id || b.className) + ' ' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height))`);
    if (tiny.length) small.push(`${name}: ${tiny.join(', ')}`);
    console.log('shot', name);
  };
  const go = async (kind, steps) => {
    await act('game.start', { kind }); await sleep(500);
    await shot(`${kind}-lobby`);
    await act('game.next'); await sleep(600);
    for (const s of steps) await s();
    await act('game.end'); await sleep(600);
  };
  const st = await state();
  const ids = st.players.map(p => p.id);
  await go('trivia', [async () => shot('trivia-turn'), async () => { await act('game.turnReady', { round: 1 }); await shot('trivia-question'); }]);
  const tvShot = async name => { await tv.send('Page.bringToFront'); await sleep(900); await tv.shot(path.join(OUT, `tv-${name}.png`)); await ipad.send('Page.bringToFront'); };
  await go('would-you-rather', [async () => {
    await shot('wyr-vote'); await tvShot('wyr-pass');
    await ipad.tap('#hoGo'); await shot('wyr-choose'); await tvShot('wyr-choosing');
    await ipad.tap('.duel-opt.a'); await sleep(200); await shot('wyr-locked');
    const g = (await state()).game;
    passes.push(['WYR vote counted and the next person is up', g.voted?.length === 1 && !!(await ipad.eval(`!!document.querySelector('#hoGo')`))]);
  }]);
  await go('name-that-song', [async () => shot('song-playing')]);
  await go('most-likely', [async () => { await shot('ml-vote'); await ipad.tap('#hoGo'); await shot('ml-choose'); }]);
  await go('mind-reader', [async () => shot('mr-turn'), async () => { const g = (await state()).game; await act('game.turnReady', { round: g.round }); await sleep(400); await shot('mr-pick'); const g2 = (await state()).game; await act('game.pickSide', { pid: g2.x.spot.id, side: 'a' }); await shot('mr-guess'); }]);
  await go('caption-chaos', [async () => { await shot('cap-write'); await ipad.tap('#hoGo'); await shot('cap-writing'); }]);
} finally { await chrome.close(); srv.kill(); await sleep(300); fs.rmSync(DATA, { recursive: true, force: true }); }
for (const [n, ok] of passes) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`);
console.log(small.length ? `\nSMALL TAP TARGETS:\n${small.join('\n')}` : '\nall tap targets big');
console.log('shots in', OUT);
