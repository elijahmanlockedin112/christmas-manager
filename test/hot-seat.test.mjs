// Solo hot seat (pass-the-iPad trivia and Name That Song): everyone plays, in order, equally; skips are owed back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Games } from '../server/games.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const trivia = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'trivia-1.json'), 'utf8'));

function room(names) {
  const app = {
    config: { roster: [], settings: {} }, saveConfig() { }, changed() { }, log() { }, sfx() { }, ai: null,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'np-hot-')),
    state: { tv: {}, show: {} }, setTvScene() { }, lights: { overlay() { }, clearOverlays() { } },
    content: { trivia, hits: [], wyr: [], pictionary: [] },
  };
  const games = new Games(app);
  const ids = names.map(n => games.addLocal(n).id);
  return { games, ids };
}

// One real trivia turn: the next person is called up, taps ready, the question is shown, the answer is revealed.
const triviaTurn = games => { games.next(); if (games.g.phase !== 'turn') return null; const pid = games.g.turn.pid; games.turnReady(games.g.round); games.triviaReveal(); return pid; };
const playOut = (games, turns) => { for (let i = 0; i < 60 && games.g.phase !== 'final'; i++) { const p = triviaTurn(games); if (p) turns.push(p); } };

test('players added mid-game join the hot seat and everyone ends with the same number of turns', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy', 'Di', 'Ed']);
  games.start('trivia', { rounds: 10, auto: false });
  assert.equal(games.g.hotSeat, true);
  const turns = [];
  turns.push(triviaTurn(games), triviaTurn(games));
  const late = [games.addLocal('Fay').id, games.addLocal('Gus').id]; // 7 players now
  playOut(games, turns);
  assert.equal(games.g.phase, 'final');
  const all = [...ids, ...late];
  const counts = Object.fromEntries(all.map(id => [id, turns.filter(t => t === id).length]));
  assert.equal(new Set(Object.values(counts)).size, 1, `uneven turns: ${JSON.stringify(counts)}`);
  assert.ok(Object.values(counts)[0] >= 1);
  games.end();
});

test('a hot seat game nobody joins gives everyone equal turns in a fixed rotation', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy']);
  games.start('trivia', { rounds: 9, auto: false });
  const turns = [];
  playOut(games, turns);
  assert.equal(turns.length, 9);
  for (const id of ids) assert.equal(turns.filter(t => t === id).length, 3);
  assert.deepEqual(turns.slice(0, 3), turns.slice(3, 6)); // same order every lap
  games.end();
});

test('a skipped turn is owed back at the end, and a double tap right after a turn begins does nothing', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy']);
  games.start('trivia', { rounds: 6, auto: false });
  games.next();
  const first = games.g.turn.pid;
  games.next();                                            // immediate second tap: ignored
  assert.equal(games.g.round, 1);
  assert.equal(games.g.turn.pid, first);
  games.g.turnAt = 0;                                      // a real skip, a moment later
  const played = [];
  games.next();
  assert.equal(games.g.total, 7);
  assert.notEqual(games.g.turn.pid, first);
  played.push(games.g.turn.pid); games.turnReady(games.g.round); games.triviaReveal();
  playOut(games, played);
  assert.equal(games.g.phase, 'final');
  for (const id of ids) assert.equal(played.filter(p => p === id).length, 2, `${id} should play twice`);
  games.end();
});

test('removing a player mid-game does not make anyone else lose a turn', () => {
  const { games, ids } = room(['Ada', 'Bo', 'Cy', 'Di']);
  games.start('trivia', { rounds: 8, auto: false });
  const turns = [triviaTurn(games), triviaTurn(games)];
  const gone = ids.find(id => !turns.includes(id));
  games.players.delete(gone);
  const after = [];
  playOut(games, after);
  assert.ok(!after.includes(gone));
  const rest = ids.filter(id => id !== gone);
  const counts = rest.map(id => after.filter(t => t === id).length);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, JSON.stringify(counts));
  games.end();
});

// ---- Name That Song hot seat: everyone gets their own song ----
function songRoom(names) {
  const r = room(names);
  Object.assign(r.games.app, { songList: () => ['Jingle', 'Silent', 'Frosty', 'Rudolph', 'Holly'].map(t => ({ id: t.toLowerCase(), title: t })), playShow() { }, pauseShow() { }, stopShow() { } });
  return r;
}
const playSong = async (games, pick) => {
  games.next();
  const pid = games.g.turn.pid;
  assert.equal(games.g.phase, 'turn');
  await games.turnReady(games.g.round);
  assert.equal(games.g.phase, 'playing');
  pick(pid);
  return pid;
};

test('Name That Song hot seat: each player gets their own song, only they can answer, score counts', async () => {
  process.env.XM_PREVIEWS = '0';
  const { games, ids } = songRoom(['Ada', 'Bo', 'Cy']);
  games.start('name-that-song', { rounds: 6 });
  assert.equal(games.g.hotSeat, true);
  assert.equal(games.g.total, 6);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const right = i % 2 === 0;
    const pid = await playSong(games, pid => {
      const other = ids.find(x => x !== pid);
      games.songJudge(other, games.secret.answer);                 // someone else's tap is ignored
      assert.equal(games.g.phase, 'playing');
      games.songJudge(pid, right ? games.secret.answer : (games.secret.answer + 1) % 4);
    });
    seen.push(pid);
    assert.equal(games.g.phase, 'reveal');
    assert.equal(games.g.winner, right ? pid : null);
  }
  for (const id of ids) assert.equal(seen.filter(s => s === id).length, 2);
  assert.ok(games.players.get(seen[0]).score > 0);
  games.next();
  assert.equal(games.g.phase, 'final');
  games.end();
});

test('Name That Song hot seat: a player added mid-game is not skipped', async () => {
  process.env.XM_PREVIEWS = '0';
  const { games, ids } = songRoom(['Ada', 'Bo', 'Cy', 'Di']);
  games.start('name-that-song', { rounds: 8 });
  const seen = [];
  const one = async () => seen.push(await playSong(games, pid => games.songJudge(pid, games.secret.answer)));
  await one(); await one();
  const late = [games.addLocal('Fay').id, games.addLocal('Gus').id];
  for (let i = 0; i < 30 && !(games.g.round >= games.g.total); i++) await one();
  for (const id of [...ids, ...late]) assert.ok(seen.includes(id), `${id} never got a song`);
  const c = Object.fromEntries([...ids, ...late].map(id => [id, seen.filter(s => s === id).length]));
  assert.equal(new Set(Object.values(c)).size, 1, JSON.stringify(c));
  games.end();
});
