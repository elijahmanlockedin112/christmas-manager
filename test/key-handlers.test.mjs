import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `field.onkeydown = e => e.key === 'Enter' && send()` returns false for every key that is not Enter, and a
// handler that returns false cancels the event: the letter is never typed. That is what made "Tell Alexa
// anything", the Mad Libs word and the phone guess box dead on the iPad. Key handlers must use a block body.
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
const KEY_HANDLER_EXPR = /\bon(?:keydown|keyup|keypress|beforeinput)\s*=\s*(?:[\w$]+|\([^)]*\))\s*=>(?!\s*\{)/g;

const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(js|mjs|html)$/.test(f.name)) files.push(p); } })(WEB);

test('the check itself catches the bad pattern', () => {
  assert.match(`$('#a').onkeydown = e => e.key === 'Enter' && send();`, new RegExp(KEY_HANDLER_EXPR.source));
  assert.match(`i.onkeydown = (e) => go(e)`, new RegExp(KEY_HANDLER_EXPR.source));
  assert.doesNotMatch(`$('#a').onkeydown = e => { if (e.key === 'Enter') send(); };`, new RegExp(KEY_HANDLER_EXPR.source));
});

test('no web page assigns an expression-bodied arrow to a key handler', () => {
  const bad = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((l, i) => { if (new RegExp(KEY_HANDLER_EXPR.source).test(l)) bad.push(`${path.relative(WEB, f)}:${i + 1}  ${l.trim().slice(0, 110)}`); });
  }
  assert.deepEqual(bad, [], 'a key handler that returns false cancels the key:\n' + bad.join('\n'));
});
