// Pictionary on a shared iPad: when the clock runs out the round stays open long enough to tap who got it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Games } from '../server/games.mjs';

function room(names) {
  const app = {
    config: { roster: [], settings: {} }, saveConfig() { }, changed() { }, log() { }, sfx() { }, ai: null, broadcastTo() { },
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'np-pict-')),
    state: { tv: {}, show: {} }, setTvScene() { }, lights: { overlay() { }, clearOverlays() { } },
    content: { trivia: [], hits: [], wyr: [], pictionary: [{ word: 'moose', level: 1 }, { word: 'lantern', level: 1 }, { word: 'sled', level: 1 }] },
  };
  const games = new Games(app);
  const ids = names.map(n => games.addLocal(n).id);
  return { games, ids };
}

test('time up with nobody tapped: the round stays open for the iPad to tap who got it, then points count', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy']);
  games.start('pictionary', { rounds: 3 });
  games.next();
  games.drawReady();
  assert.equal(games.g.phase, 'draw');
  games.pictTimeUp();                                   // the clock ran out
  assert.equal(games.g.phase, 'draw');                  // still open
  assert.ok(games.g.grace > Date.now());
  const guesser = ids.find(id => id !== games.g.drawer.pid);
  games.award(guesser);
  assert.ok(games.players.get(guesser).score >= 300);
  assert.equal(games.g.correct.length, 1);
  games.pictReveal();
  assert.equal(games.g.phase, 'reveal');
  games.end();
});

test('time up after someone already got it ends the round, and a second grace never stacks', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy']);
  games.start('pictionary', { rounds: 3 });
  games.next(); games.drawReady();
  games.award(ids.find(id => id !== games.g.drawer.pid));
  games.pictTimeUp();
  assert.equal(games.g.phase, 'reveal');
  games.next(); games.drawReady();
  games.pictTimeUp(); assert.equal(games.g.phase, 'draw');
  games.pictTimeUp(); assert.equal(games.g.phase, 'reveal'); // the second call (the grace timer) closes it
  games.end();
});
