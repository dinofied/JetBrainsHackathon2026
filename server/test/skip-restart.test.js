'use strict';
// Skip a question (costs a turn) and restart (abandons the game in progress, no board entry).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { QuestionStore } = require('../src/questions');
const { GameManager } = require('../src/game');
const { Leaderboard } = require('../src/leaderboard');
const { createApp } = require('../src/app');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'questions.sample.json');
const quiet = { info() {}, warn() {}, error() {} };
const config = {
  answerWindowMs: 30_000, deadlineGraceMs: 1_500, winStep: 30, playerStart: 0, bugStart: -5,
  gameTtlMs: 3600_000, liveIdleMs: 120_000, webDir: path.join(__dirname, 'nowhere'),
};

function makeGames(now, leaderboard = null) {
  let seq = 0;
  return new GameManager({
    questions: new QuestionStore(FIXTURE, { log: quiet }),
    judge: { judge: async () => ({ verdict: 'correct', matched: 'X', rarity: 3, source: 't' }) },
    config, log: quiet, now: () => now.t, random: () => (seq++ * 0.37) % 1, leaderboard,
  });
}

test('skip: costs a turn (Kodee 0, bug moves), next question is new, repeat request returns the same result', () => {
  const now = { t: 0 };
  const games = makeGames(now);
  const g = games.create('Sky');
  const q1 = games.question(g.id);
  const r = games.skip(g.id, q1.questionId);
  assert.deepEqual(r, { verdict: 'skipped', matched: null, rarity: 0, jetbrainsBonus: 0, playerMoved: 0, bugMoved: 2, funFact: null,
    state: { player: 0, bug: -3, turn: 1, status: 'playing' } });
  assert.deepEqual(games.skip(g.id, q1.questionId), r, 'idempotent');
  const q2 = games.question(g.id);
  assert.notEqual(q2.questionId, q1.questionId);
  assert.throws(() => games.skip(g.id, 'other'), { code: 'stale_question' });
});

test('skip: can get you eaten; after the deadline it is a timeout', () => {
  const now = { t: 0 };
  const games = makeGames(now);
  const g = games.create('Ed');
  let r;
  for (let i = 0; i < 3; i++) r = games.skip(g.id, games.question(g.id).questionId);
  assert.equal(r.state.status, 'eaten');
  assert.throws(() => games.skip(g.id, 'x'), { code: 'game_over' });

  const g2 = games.create('Flo');
  const q = games.question(g2.id);
  now.t += 40_000;
  assert.equal(games.skip(g2.id, q.questionId).verdict, 'timeout');
});

test('abandon: game is dropped without a board entry and the name is free again', async () => {
  const now = { t: 0 };
  const board = new Leaderboard({ startedAt: 0 });
  const games = makeGames(now, board);
  const g = games.create('Gus', 'phone-aaaaaaaaaaaaa');
  await games.answer(g.id, games.question(g.id).questionId, 'x');
  assert.throws(() => games.create('Gus', 'phone-bbbbbbbbbbbbb'), { code: 'name_taken' });
  assert.deepEqual(games.abandon(g.id), { abandoned: true });
  assert.throws(() => games.get(g.id), { code: 'game_not_found' });
  assert.equal(board.entries().length, 0);
  assert.deepEqual(games.live(), []);
  assert.deepEqual(games.abandon(g.id), { abandoned: false }, 'repeat is harmless');
  const again = games.create('Gus', 'phone-aaaaaaaaaaaaa');
  assert.equal(again.turn, 0);
});

test('HTTP: POST /skip and /abandon', async () => {
  const now = { t: Date.now() };
  const games = makeGames(now);
  const judge = { mode: 'fake', backendHealthy: null, stats: {}, cache: new Map() };
  const server = createApp({ games, judge, questions: games.questions, config, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return [res.status, await res.json().catch(() => null)];
  };
  try {
    let [s, b] = await call('POST', '/api/game', { name: 'Hal' });
    const id = b.gameId;
    [s, b] = await call('GET', `/api/game/${id}/question`);
    [s, b] = await call('POST', `/api/game/${id}/skip`, { questionId: b.questionId });
    assert.equal(s, 200);
    assert.equal(b.verdict, 'skipped');
    assert.equal(b.bugMoved, 2);
    [s, b] = await call('POST', `/api/game/${id}/skip`, {});
    assert.equal(s, 400);
    [s, b] = await call('POST', `/api/game/${id}/abandon`);
    assert.deepEqual([s, b], [200, { abandoned: true }]);
    [s] = await call('GET', `/api/game/${id}`);
    assert.equal(s, 404);
  } finally {
    server.close();
  }
});
