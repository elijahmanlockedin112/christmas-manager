// "Already played" memory for every game's question pool, kept in data/played.json so a question,
// would-you-rather or caption doesn't come back until the whole pool has been used, across games and
// restarts. Items are remembered by their text, not their position, so adding content never mixes them up.
import fs from 'node:fs';
import path from 'node:path';

export const itemKey = it => (typeof it === 'string' ? it
  : it && (it.q || (it.a && it.b && `${it.a}|${it.b}`) || it.scene || it.word || it.title) || JSON.stringify(it)).toLowerCase().slice(0, 120);

export class Played {
  constructor(dataDir, log = () => {}) {
    this.file = dataDir ? path.join(dataDir, 'played.json') : null;
    this.log = log;
    this.sets = {};
    try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(this.file, 'utf8')))) this.sets[k] = new Set(v); } catch { }
    this.t = null;
  }
  save() {
    if (!this.file || this.t) return;
    this.t = setTimeout(() => {
      this.t = null;
      try { fs.writeFileSync(this.file, JSON.stringify(Object.fromEntries(Object.entries(this.sets).map(([k, v]) => [k, [...v]])))); } catch (e) { this.log('played', e.message); }
    }, 1000);
  }
  // A Set-like view for one pool. i may be an index into the pool or the item itself (a string word, say).
  // size counts only items still in the pool, so "everything used" stays right when content changes.
  of(name, poolFn) {
    const keys = (this.sets[name] ||= new Set());
    const k = i => itemKey(typeof i === 'number' ? poolFn()[i] : i);
    return {
      has: i => keys.has(k(i)),
      add: i => { keys.add(k(i)); this.save(); },
      clear: () => { keys.clear(); this.save(); },
      get size() { return (poolFn() || []).reduce((n, it) => n + (keys.has(itemKey(it)) ? 1 : 0), 0); },
    };
  }
}
