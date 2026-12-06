'use strict';
// Round 3: rewards (stickers, pins, Kodee plushies released through the day, claim codes).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Rewards, DEFAULTS, parseConfig, CODE_ALPHABET } = require('../src/rewards');
const { JsonFileStorage } = require('../src/storage');
const { QuestionStore } = require('../src/questions');
const { GameManager } = require('../src/game');
const { Leaderboard } = require('../src/leaderboard');
const { createApp } = require('../src/app');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'questions.sample.json');
const quiet = { info() {}, warn() {}, error() {} };
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ec-rewards-'));
// Server local time, like the release schedule.
const at = (h, m = 0, day = 6) => new Date(2026, 11, day, h, m).getTime();

function setup(config = {}, t = at(10)) {
  const dir = tmpDir();
  const file = path.join(dir, 'rewards.json');
  fs.writeFileSync(file, JSON.stringify({ ...DEFAULTS, ...config }));
  const storage = new JsonFileStorage(dir, { log: quiet });
  const now = { t };
  const rewards = new Rewards({ file, storage, log: quiet, now: () => now.t });
  rewards.reloadConfig(true);
  return { dir, file, storage, now, rewards };
}

let n = 0;
const win = (playerId, turns = 5) => ({ gameId: `g${++n}`, playerId, name: playerId, status: 'won', step: 23, turns });
const eaten = (playerId, step) => ({ gameId: `g${++n}`, playerId, name: playerId, status: 'eaten', step, turns: 6 });

test('schedule: nothing before opening, first at opening, evenly through the day, all from closing', () => {
  const { rewards } = setup(); // 10 plushies, 100 pins, 10:00–18:00
  assert.deepEqual(rewards.schedule('plushie', at(9, 59)), { unlocked: 0, nextUnlockAt: at(10) });
  assert.deepEqual(rewards.schedule('plushie', at(10)), { unlocked: 1, nextUnlockAt: at(10, 48) });
  assert.deepEqual(rewards.schedule('plushie', at(10, 47)), { unlocked: 1, nextUnlockAt: at(10, 48) });
  assert.deepEqual(rewards.schedule('plushie', at(10, 48)), { unlocked: 2, nextUnlockAt: at(11, 36) });
  assert.deepEqual(rewards.schedule('plushie', at(14)), { unlocked: 6, nextUnlockAt: at(14, 48) });
  assert.deepEqual(rewards.schedule('plushie', at(17, 59)), { unlocked: 10, nextUnlockAt: null });
  assert.deepEqual(rewards.schedule('plushie', at(18)), { unlocked: 10, nextUnlockAt: null });
  assert.deepEqual(rewards.schedule('pin', at(10)), { unlocked: 1, nextUnlockAt: at(10) + 288_000 });
});

test('tiers: stickers for everyone, 2 from the bonus step or on a win, pin for a win, plushie for a fast win', () => {
  const { rewards, now } = setup({ plushie: { perDay: 10, maxTurns: 7 }, pin: { perDay: 100 } }, at(18));
  assert.deepEqual(rewards.award(eaten('a-player', 4)), { tier: 'sticker', code: null, missed: null });
  assert.deepEqual(rewards.award(eaten('a-player', 15)), { tier: 'sticker2', code: null, missed: null });

  const slow = rewards.award(win('b-player', 8));
  assert.equal(slow.tier, 'pin');
  assert.match(slow.code, new RegExp(`^[${CODE_ALPHABET}]{4}$`));
  assert.deepEqual(slow.missed, { tier: 'plushie', reason: 'too_slow', maxTurns: 7 });

  const fast = rewards.award(win('c-player', 7));
  assert.deepEqual([fast.tier, fast.missed], ['plushie', null], 'maxTurns itself still counts');
  const again = rewards.award(win('c-player', 6));
  assert.deepEqual([again.tier, again.missed], ['pin', { tier: 'plushie', reason: 'already_got' }]);
  const third = rewards.award(win('c-player', 6));
  assert.deepEqual([third.tier, third.code, third.missed], ['sticker2', null, { tier: 'plushie', reason: 'already_got' }]);

  const view = rewards.view(fast);
  assert.deepEqual(view, { tier: 'plushie', code: fast.code, status: 'reserved', expiresAt: now.t + 30 * 60_000, missed: null });
  assert.deepEqual(rewards.view({ tier: 'sticker', code: null, missed: null }),
    { tier: 'sticker', code: null, status: null, expiresAt: null, missed: null });
});

test('stock: the last plushie goes to the first winner; the next gets a pin, then 2 stickers', () => {
  const { rewards } = setup({ plushie: { perDay: 2, maxTurns: 7 }, pin: { perDay: 2 } }, at(10));
  assert.equal(rewards.award(win('p1')).tier, 'plushie');
  const second = rewards.award(win('p2'));
  assert.equal(second.tier, 'pin');
  assert.deepEqual(second.missed, { tier: 'plushie', reason: 'stock', nextUnlockAt: at(14) });
  const third = rewards.award(win('p3'));
  assert.equal(third.tier, 'sticker2');
  assert.deepEqual(third.missed, { tier: 'plushie', reason: 'stock', nextUnlockAt: at(14) });
  assert.deepEqual(rewards.summary(), {
    open: true,
    plushie: { left: 1, available: 0, nextUnlockAt: at(14), maxTurns: 7 },
    pin: { left: 1, available: 0, nextUnlockAt: at(14) },
  });
});

test('nothing unlocked before opening; none left means no next unlock', () => {
  const { rewards, now } = setup({ plushie: { perDay: 1, maxTurns: 7 }, pin: { perDay: 0 } }, at(9));
  const early = rewards.award(win('early'));
  assert.deepEqual([early.tier, early.missed], ['sticker2', { tier: 'plushie', reason: 'stock', nextUnlockAt: at(10) }]);
  assert.equal(rewards.summary().open, false);
  now.t = at(12);
  assert.equal(rewards.award(win('first')).tier, 'plushie');
  assert.deepEqual(rewards.award(win('late')).missed, { tier: 'plushie', reason: 'stock', nextUnlockAt: null });
});

test('claims: given once, unknown and expired codes refused; an expired reservation returns to the pool', () => {
  const { rewards, now } = setup({ plushie: { perDay: 1, maxTurns: 7 }, claimMinutes: 30 }, at(18));
  const r = rewards.award(win('x-player'));
  assert.equal(r.tier, 'plushie');
  assert.equal(rewards.stock('plushie').available, 0);

  now.t += 31 * 60_000;
  assert.equal(rewards.view(r).status, 'expired');
  assert.equal(rewards.stock('plushie').available, 1, 'expired reservation is back in the pool');
  assert.throws(() => rewards.claim(r.code), (e) => e.status === 410 && e.code === 'expired');

  const r2 = rewards.award(win('x-player'));
  assert.equal(r2.tier, 'plushie', 'an expired reservation does not count as already got');
  assert.deepEqual(rewards.claim(r2.code.toLowerCase()), { code: r2.code, tier: 'plushie', name: 'x-player', status: 'given' });
  assert.equal(rewards.view(r2).status, 'given');
  now.t += 60 * 60_000;
  assert.equal(rewards.view(r2).status, 'given', 'given never expires');
  assert.throws(() => rewards.claim(r2.code), (e) => e.status === 409 && e.code === 'already_given');
  assert.throws(() => rewards.claim('ZZZZ'), (e) => e.status === 404 && e.code === 'code_not_found');

  const admin = rewards.admin();
  assert.deepEqual(admin.today.plushie, { unlocked: 1, reserved: 0, given: 1 });
  assert.deepEqual(admin.claims.map((c) => c.status), ['given', 'expired']);
});

test('ledger: claims survive a restart, a game keeps its reward; a new day starts from zero', async () => {
  const { file, storage, now, rewards } = setup({ plushie: { perDay: 1, maxTurns: 7 } }, at(18));
  const game = win('y-player');
  const r = rewards.award(game);
  rewards.claim(r.code);
  const pin = rewards.award(win('z-player'));

  const restarted = new Rewards({ file, storage, log: quiet, now: () => now.t });
  assert.equal(await restarted.load(), 2);
  assert.equal(restarted.view(r).status, 'given');
  assert.equal(restarted.view(pin).status, 'reserved');
  assert.deepEqual(restarted.award(game), { tier: 'plushie', code: r.code, missed: null }, 'chosen once per game');
  assert.deepEqual(restarted.forGame(game.gameId), { tier: 'plushie', code: r.code, missed: null });
  assert.equal(restarted.stock('plushie').available, 0);

  now.t = at(10, 0, 7);
  assert.equal(restarted.stock('plushie').available, 1, 'new day, fresh stock');
  assert.equal(restarted.award(win('y-player')).tier, 'plushie', 'one per player per day, not per event');
});

test('a broken ledger line is skipped', async () => {
  const { dir, file, storage, now } = setup();
  fs.writeFileSync(path.join(dir, 'rewards-ledger.jsonl'),
    JSON.stringify({ v: 1, event: 'reserved', code: 'ABCD', day: '2026-12-06', tier: 'pin', gameId: 'g', playerId: 'p',
      name: 'Ana', at: at(10), expiresAt: at(10, 30) }) + '\n{"v":1,"event":"giv');
  const r = new Rewards({ file, storage, log: quiet, now: () => now.t });
  assert.equal(await r.load(), 1);
});

test('config: created with defaults when missing, merged when partial, last good kept when broken, reloaded on change', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'rewards.json');
  const now = { t: at(12) };
  const warnings = [];
  const r = new Rewards({ file, log: { ...quiet, warn: (m) => warnings.push(m) }, now: () => now.t });
  r.reloadConfig(true);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), DEFAULTS, 'missing file is created with the defaults');

  fs.writeFileSync(file, JSON.stringify({ pin: { perDay: 60 } }));
  fs.utimesSync(file, new Date(now.t), new Date(now.t + 1000));
  r.reloadConfig(true);
  assert.equal(r.config.pin.perDay, 60);
  assert.equal(r.config.plushie.maxTurns, 7, 'missing keys come from the defaults');

  fs.writeFileSync(file, '{ "pin": { "perDay": 70 ');
  fs.utimesSync(file, new Date(now.t), new Date(now.t + 2000));
  now.t += 1000;
  r.reloadConfig();
  assert.equal(r.config.pin.perDay, 60, 'checked at most every 2 s');
  now.t += 1500;
  r.reloadConfig();
  assert.equal(r.config.pin.perDay, 60, 'broken file: last good config kept');
  assert.equal(warnings.length, 1);

  fs.writeFileSync(file, JSON.stringify({ pin: { perDay: 70 } }));
  fs.utimesSync(file, new Date(now.t), new Date(now.t + 3000));
  now.t += 2500;
  assert.equal(r.reloadConfig().pin.perDay, 70);

  assert.throws(() => parseConfig({ opensAt: '18:00', closesAt: '10:00' }), /after opensAt/);
  assert.throws(() => parseConfig({ opensAt: '25:00' }), /HH:MM/);
  assert.throws(() => parseConfig({ plushie: { perDay: -1 } }), /plushie.perDay/);
  assert.throws(() => parseConfig({ claimMinutes: 1.5 }), /claimMinutes/);
  assert.throws(() => parseConfig([]), /object/);
});

function manager({ now, rewards, storage = null, leaderboard = null }) {
  let seq = 0;
  return new GameManager({
    questions: new QuestionStore(FIXTURE, { log: quiet }),
    judge: { judge: async () => ({ verdict: 'correct', matched: 'X', rarity: 6, source: 't' }) },
    config: { answerWindowMs: 30_000, deadlineGraceMs: 1_500, winStep: 30, playerStart: 0, bugStart: -5, gameTtlMs: 3600_000,
      liveIdleMs: 120_000, webDir: path.join(__dirname, 'nowhere'), port: 8080, publicUrl: '' },
    log: quiet, now: () => now.t, random: () => (seq++ * 0.37) % 1, storage, leaderboard, rewards,
  });
}

async function play(games, game) {
  let res;
  while (game.status === 'playing') {
    const q = games.question(game.id);
    res = await games.answer(game.id, q.questionId, 'x');
  }
  return res;
}

test('game: the answer that ends the game carries the reward; restored games keep it', async () => {
  const { now, rewards, file, storage } = setup({}, at(12));
  const games = manager({ now, rewards, storage });
  const game = games.create('Ana', 'phone-aaaaaaaaaaaaa');
  assert.equal(games.rewardOf(game), undefined, 'no reward while playing');
  const res = await play(games, game);
  assert.equal(res.state.status, 'won');
  assert.equal(res.reward.tier, 'plushie', 'won in 5 turns');
  assert.equal(res.reward.status, 'reserved');
  assert.deepEqual(games.rewardOf(game), res.reward);

  // Crash before games.json saved the reward: the restored game finds its reservation.
  const saved = games.serialize(game);
  delete saved.reward;
  const restored = manager({ now, rewards: new Rewards({ file, storage, log: quiet, now: () => now.t }), storage });
  await restored.rewards.load();
  restored.restore([saved]);
  assert.deepEqual(restored.rewardOf(restored.get(game.id)), res.reward);
});

test('HTTP: rewards on the game and the board; staff claim with the admin token', async () => {
  const now = { t: at(12) };
  const { rewards, storage } = setup({}, now.t);
  rewards.now = () => now.t;
  const leaderboard = new Leaderboard({ startedAt: 0 });
  const games = manager({ now, rewards, storage, leaderboard });
  const judge = { mode: 'fake', backendHealthy: null, stats: {}, cache: new Map() };
  const config = { ...games.config, adminToken: 's3cret' };
  const server = createApp({ games, judge, questions: games.questions, config, log: quiet, leaderboard, storage, rewards });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return [res.status, await res.json().catch(() => null)];
  };
  const admin = { 'x-admin-token': 's3cret' };
  try {
    let [s, b] = await call('GET', '/api/leaderboard');
    assert.deepEqual(b.rewards.plushie, { left: 10, available: 3, nextUnlockAt: at(12, 24), maxTurns: 7 });
    const v1 = b.version;

    [, b] = await call('POST', '/api/game', { name: 'Ana' });
    const id = b.gameId;
    [, b] = await call('GET', '/api/game/' + id);
    assert.ok(!('reward' in b), 'no reward while playing');
    let last;
    for (let i = 0; i < 5; i++) {
      const [, q] = await call('GET', `/api/game/${id}/question`);
      [, last] = await call('POST', `/api/game/${id}/answer`, { questionId: q.questionId, answer: 'x' });
    }
    assert.equal(last.state.status, 'won');
    assert.equal(last.reward.tier, 'plushie');
    [, b] = await call('GET', '/api/game/' + id);
    assert.deepEqual(b.reward, last.reward);
    assert.ok(!('reward' in b.lastResult), 'reward only once, at the top level');
    [, b] = await call('GET', '/api/leaderboard');
    assert.equal(b.rewards.plushie.left, 9);
    assert.notEqual(b.version, v1);

    [s] = await call('GET', '/api/admin/rewards');
    assert.equal(s, 401);
    [s] = await call('POST', '/api/admin/rewards/claim', { code: last.reward.code });
    assert.equal(s, 401);
    [s, b] = await call('GET', '/api/admin/rewards', null, admin);
    assert.equal(s, 200);
    assert.deepEqual(b.today.plushie, { unlocked: 3, reserved: 1, given: 0 });
    assert.deepEqual(b.claims.map((c) => [c.code, c.name, c.status]), [[last.reward.code, 'Ana', 'reserved']]);
    [s, b] = await call('POST', '/api/admin/rewards/claim', { code: last.reward.code.toLowerCase() }, admin);
    assert.deepEqual([s, b], [200, { code: last.reward.code, tier: 'plushie', name: 'Ana', status: 'given' }]);
    [s, b] = await call('POST', '/api/admin/rewards/claim', { code: last.reward.code }, admin);
    assert.deepEqual([s, b], [409, { error: 'already_given' }]);
    [s, b] = await call('POST', '/api/admin/rewards/claim', { code: 'QQQQ' }, admin);
    assert.deepEqual([s, b], [404, { error: 'code_not_found' }]);
    [s, b] = await call('POST', '/api/admin/rewards/claim', {}, admin);
    assert.deepEqual([s, b], [400, { error: 'code_required' }]);
    [, b] = await call('GET', '/api/game/' + id);
    assert.equal(b.reward.status, 'given');
  } finally {
    server.close();
  }
});
