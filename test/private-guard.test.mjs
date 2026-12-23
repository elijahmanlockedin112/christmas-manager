import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Real server on its own port and a throwaway data folder. Requests are shaped like Tailscale's:
//  - public (Funnel):    from 127.0.0.1 WITH X-Forwarded-For, no Tailscale-User-Login
//  - family (Serve):     from 127.0.0.1 with X-Forwarded-For AND Tailscale-User-Login
//  - the Pi's own TV:    from 127.0.0.1, neither header
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 47947;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'np-guard-'));
const PUBLIC = { 'x-forwarded-for': '203.0.113.9' };
const FAMILY = { 'x-forwarded-for': '100.86.174.60', 'tailscale-user-login': 'someone@example.com' };
const PAGE = { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8' };
let srv;

before(async () => {
  srv = spawn(process.execPath, ['server/index.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), XM_DATA: DATA, XM_HUE_PORT: '0', XM_PREVIEWS: '0', XM_FAKE_AI: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/whoami`)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(() => { try { srv.kill(); } catch {} fs.rmSync(DATA, { recursive: true, force: true }); });

const get = (p, headers) => fetch(BASE + p, { headers, redirect: 'manual' });

test('a browser outside the tailnet gets a page that says what to do, with status 403', async () => {
  const r = await get('/', { ...PUBLIC, ...PAGE });
  assert.equal(r.status, 403);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const html = await r.text();
  assert.match(html, /Tailscale/);
  assert.match(html, /\/api\/whoami/); // the poll that reloads it once Tailscale is on
});

test('the public page leaks nothing about the house', async () => {
  const html = await (await get('/', { ...PUBLIC, ...PAGE })).text();
  assert.doesNotMatch(html, /192\.168|elijahman|north-pole|taileb0bc0|@gmail/i);
});

test('API calls and non-page requests outside the tailnet still get a bare 403 Private', async () => {
  for (const p of ['/api/state', '/api/whoami', '/api/act/tv.kiosk']) { // even when the caller claims to want HTML
    const r = await get(p, { ...PUBLIC, ...PAGE });
    assert.equal(r.status, 403, p);
    assert.equal(await r.text(), 'Private', p);
  }
  for (const p of ['/web/app.js', '/web/app.css', '/web/icon.svg']) { // sub-resources send */*, not a page Accept
    const r = await get(p, { ...PUBLIC, accept: '*/*' });
    assert.equal(r.status, 403, p);
    assert.equal(await r.text(), 'Private', p);
  }
  const noAccept = await get('/', { ...PUBLIC, accept: '*/*' });
  assert.equal(noAccept.status, 403);
  assert.equal(await noAccept.text(), 'Private');
  const post = await fetch(`${BASE}/api/act/tv.kiosk`, { method: 'POST', headers: PUBLIC, body: '{}' });
  assert.equal(post.status, 403);
});

test('the Alexa skill endpoint stays reachable from outside (and rejects a fake request itself)', async () => {
  const r = await fetch(`${BASE}/alexa/skill`, { method: 'POST', headers: { ...PUBLIC, 'content-type': 'application/json' }, body: '{}' });
  assert.notEqual(r.status, 403);
  assert.equal(r.status, 400);
});

test('family devices on the tailnet get the real app and /api/whoami says so', async () => {
  const r = await get('/', { ...FAMILY, ...PAGE });
  assert.equal(r.status, 200);
  assert.doesNotMatch(await r.text(), /isn't on the family network/);
  const w = await (await get('/api/whoami', FAMILY)).json();
  assert.equal(w.public, false);
  assert.equal(w.user, 'tailnet member');
});

test('the Pi\'s own TV (no proxy headers) is unaffected', async () => {
  const r = await get('/tv', PAGE);
  assert.equal(r.status, 200);
  assert.equal((await get('/api/state', {})).status, 200);
});
