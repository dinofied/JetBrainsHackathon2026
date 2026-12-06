'use strict';
// Round 2: leaderboard, saved games, join URL.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { QuestionStore } = require('../src/questions');
const { GameManager } = require('../src/game');
const { Leaderboard } = require('../src/leaderboard');
const { JsonFileStorage } = require('../src/storage');
const { joinInfo } = require('../src/info');
const { createApp } = require('../src/app');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'questions.sample.json');
const quiet = { info() {}, warn() {}, error() {} };
const config = {
  answerWindowMs: 30_000, deadlineGraceMs: 1_500, winStep: 23, playerStart: 0, bugStart: -5,
  gameTtlMs: 3600_000, liveIdleMs: 120_000, webDir: path.join(__dirname, 'nowhere'), port: 8080, publicUrl: '',
};
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ec-data-'));

let n = 0;
const result = (name, status, step, turns, finishedAt, gameId = `g${++n}`) =>
  ({ v: 1, gameId, name, status, step, turns, startedAt: finishedAt - 1000, finishedAt });

function manager({ now, storage, leaderboard, judge }) {
  let seq = 0;
  return new GameManager({
    questions: new QuestionStore(FIXTURE, { log: quiet }),
    judge: { judge: judge || (async () => ({ verdict: 'correct', matched: 'X', rarity: 6, source: 't' })) },
    config, log: quiet, now: () => now.t, random: () => (seq++ * 0.37) % 1, storage, leaderboard,
  });
}

test('ranking: winners by fewer turns, then less time; the rest by more turns, then step; ties by earlier finish', () => {
  const b = new Leaderboard({ startedAt: 0 });
  b.add(result('Slow winner', 'won', 23, 12, 100));
  b.add(result('Fast winner', 'won', 23, 8, 300));
  b.add(result('Tied fast late', 'won', 23, 8, 400));
  b.add({ ...result('Quickest', 'won', 23, 8, 5000), startedAt: 4500 }); // same turns, 500 ms instead of 1000
  b.add(result('Long run', 'eaten', 12, 9, 50));
  b.add(result('Short run far', 'eaten', 20, 5, 10));
  b.add(result('Mid run', 'eaten', 18, 7, 60));
  b.add(result('Mid run less far', 'eaten', 15, 7, 20));
  assert.deepEqual(b.entries().map((e) => e.name),
    ['Quickest', 'Fast winner', 'Tied fast late', 'Slow winner', 'Long run', 'Mid run', 'Mid run less far', 'Short run far']);
  assert.deepEqual(b.entries(2).map((e) => e.rank), [1, 2]);
  assert.deepEqual(Object.keys(b.entries()[0]).sort(), ['finishedAt', 'name', 'rank', 'status', 'step', 'turns']);
});

test('ranking: one entry per player (best run, with that run’s name); old lines without playerId count alone', () => {
  const b = new Leaderboard({ startedAt: 0 });
  b.add({ ...result('Ana', 'eaten', 10, 4, 100), playerId: 'phone-aaaaaaaaaaaaa' });
  b.add({ ...result('Ana B', 'eaten', 20, 6, 200), playerId: 'phone-aaaaaaaaaaaaa' });
  b.add({ ...result('Ana', 'eaten', 15, 5, 300), playerId: 'phone-aaaaaaaaaaaaa' });
  b.add({ ...result('Bo', 'eaten', 18, 6, 50), playerId: 'phone-bbbbbbbbbbbbb' });
  b.add(result('Legacy', 'eaten', 5, 2, 10));
  b.add(result('Legacy', 'eaten', 4, 2, 20));
  const e = b.entries();
  assert.deepEqual(e.map((x) => [x.name, x.step]), [['Ana B', 20], ['Bo', 18], ['Legacy', 5], ['Legacy', 4]]);
  assert.equal(b.rankOf({ playerId: 'phone-aaaaaaaaaaaaa' }), 1);
  assert.equal(b.rankOf({ playerId: 'phone-bbbbbbbbbbbbb' }), 2);
  assert.equal(b.rankOf({ playerId: 'phone-nobody0000000' }), null);
  assert.deepEqual([b.games, b.wins], [6, 0]);
  // Names: trimmed, case-insensitive, runs of spaces collapsed; the first player to use one owns it.
  assert.equal(b.nameOwner('  ana   b '), 'phone-aaaaaaaaaaaaa');
  assert.equal(b.nameOwner('BO'), 'phone-bbbbbbbbbbbbb');
  assert.equal(b.nameOwner('Cy'), undefined);
});

test('names: name_taken for another player (board or game still playing), not for the same player; reset frees names', async () => {
  const now = { t: 0 };
  const leaderboard = new Leaderboard({ startedAt: 0 });
  leaderboard.add({ ...result('Ana', 'eaten', 9, 4, 100), playerId: 'phone-aaaaaaaaaaaaa' });
  const games = manager({ now, leaderboard });
  assert.throws(() => games.create('ANA', 'phone-bbbbbbbbbbbbb'),
    (e) => e.status === 409 && e.code === 'name_taken' && e.extra.name === 'ANA');
  assert.ok(games.create(' ana ', 'phone-aaaaaaaaaaaaa'), 'same player reuses their name');

  const marko = games.create('Marko', 'phone-mmmmmmmmmmmmm');
  assert.throws(() => games.create('marko', 'phone-bbbbbbbbbbbbb'), /name_taken/, 'name in a game still playing');
  assert.ok(games.create('Marko', 'phone-mmmmmmmmmmmmm'), 'same player, new game');
  for (const g of games.games.values()) if (g.name === 'Marko') g.status = 'eaten';
  assert.ok(games.create('Marko', 'phone-bbbbbbbbbbbbb'), 'finished game not on the board frees the name');
  assert.ok(marko);

  leaderboard.reset(1);
  assert.throws(() => games.create('Ana', 'phone-ccccccccccccc'), /name_taken/, 'phone-aaa still plays as " ana "');
  for (const g of games.games.values()) g.status = 'eaten';
  assert.ok(games.create('Ana', 'phone-ccccccccccccc'), 'a reset frees all names on the board');
});

test('results.jsonl: broken last line skipped, duplicate gameId counts once', () => {
  const dir = tmpDir();
  const storage = new JsonFileStorage(dir, { log: quiet });
  storage.appendResult(result('Ana', 'won', 23, 9, 100, 'same'));
  storage.appendResult(result('Ana', 'eaten', 3, 2, 200, 'same'));
  storage.appendResult(result('Bo', 'eaten', 12, 6, 300));
  fs.appendFileSync(path.join(dir, 'results.jsonl'), '{"v":1,"gameId":"half","na');
  const loaded = storage.loadResults();
  assert.equal(loaded.length, 3);
  const b = new Leaderboard({ startedAt: 0 });
  for (const r of loaded) b.add(r);
  assert.deepEqual([b.games, b.wins], [2, 1]);
  assert.deepEqual(b.entries().map((e) => [e.name, e.status]), [['Ana', 'won'], ['Bo', 'eaten']]);
  // The next append after a half-written line starts on a fresh line, so it stays readable.
  storage.appendResult(result('Cy', 'eaten', 5, 3, 400));
  assert.deepEqual(storage.loadResults().map((r) => r.name), ['Ana', 'Ana', 'Bo', 'Cy']);
});

test('restart round trip: a new GameManager on the same data continues the game; the deadline is kept, but at least now + 10 s', async () => {
  const dir = tmpDir();
  const now = { t: 1_000_000 };
  const storage = new JsonFileStorage(dir, { log: quiet });
  const g1 = manager({ now, storage, leaderboard: new Leaderboard({ startedAt: 0 }) });
  const game = g1.create('Ana');
  await g1.answer(game.id, g1.question(game.id).questionId, 'x');
  const open = g1.question(game.id);
  // Mark it as being judged when the server stops: it must come back open.
  g1.games.get(game.id).current.resolving = true;
  g1.flush();

  // The server was down for 10 minutes.
  now.t += 600_000;
  const g2 = manager({ now, storage: new JsonFileStorage(dir, { log: quiet }), leaderboard: new Leaderboard({ startedAt: 0 }) });
  assert.equal(g2.restore(await storage.loadGames()), 1);
  const again = g2.question(game.id);
  assert.equal(again.questionId, open.questionId, 'same question after the restart');
  assert.equal(again.deadline, now.t + 10_000, 'deadline ran out during the downtime: restart + 10 s, not a fresh 30 s');
  assert.deepEqual(g2.state(g2.get(game.id)), { player: 6, bug: -3, turn: 1, status: 'playing' });
  const r = await g2.answer(game.id, again.questionId, 'x');
  assert.equal(r.verdict, 'correct', 'no stuck already_answering');
  const next = g2.question(game.id);
  assert.notEqual(next.questionId, open.questionId);
  assert.ok(g2.get(game.id).used.has(open.questionId), 'used questions survive');

  // A short restart with time left keeps the deadline exactly.
  g2.flush();
  now.t += 5_000;
  const g3 = manager({ now, storage, leaderboard: new Leaderboard({ startedAt: 0 }) });
  g3.restore(storage.loadGames());
  assert.equal(g3.question(game.id).deadline, next.deadline);

  // A restart with 3 s left: at least 10 s after the restart.
  now.t = next.deadline - 3_000;
  const g3b = manager({ now, storage, leaderboard: new Leaderboard({ startedAt: 0 }) });
  g3b.restore(storage.loadGames());
  assert.equal(g3b.question(game.id).deadline, now.t + 10_000);

  // RESTORE_MIN_MS is configurable.
  now.t = next.deadline + 60_000;
  const g4 = new GameManager({
    questions: new QuestionStore(FIXTURE, { log: quiet }), judge: { judge: async () => ({}) },
    config: { ...config, restoreMinMs: 4_000 }, log: quiet, now: () => now.t,
  });
  g4.restore(storage.loadGames());
  assert.equal(g4.question(game.id).deadline, now.t + 4_000);
});

test('serverNow on GET …/question, the question in GET /api/game/:id, and the retry response', async () => {
  const now = { t: 1_700_000_000_000 };
  const games = manager({ now, judge: async () => ({ verdict: 'incorrect', matched: null, rarity: 0, source: 't' }) });
  const judge = { mode: 'fake', backendHealthy: null, stats: {}, cache: new Map() };
  const server = createApp({ games, judge, questions: games.questions, config: { ...config, adminToken: '' }, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body) => (await fetch(base + p,
    { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  try {
    const { gameId } = await call('POST', '/api/game', { name: 'Clock' });
    const q = await call('GET', `/api/game/${gameId}/question`);
    assert.equal(q.serverNow, now.t);
    assert.equal(q.deadline - q.serverNow, 30_000);
    now.t += 12_000;
    const g = await call('GET', `/api/game/${gameId}`);
    assert.equal(g.question.serverNow, now.t, 'serverNow after a page refresh');
    assert.equal(g.question.deadline, q.deadline);
    now.t += 1_000;
    const r = await call('POST', `/api/game/${gameId}/answer`, { questionId: q.questionId, answer: 'nope' });
    assert.equal(r.retry, true);
    assert.equal(r.serverNow, now.t);
    assert.equal(r.deadline - r.serverNow, 17_000);
  } finally {
    server.close();
  }
});

test('game end appends one result and updates the board; rank on GET /api/game/:id', async () => {
  const dir = tmpDir();
  const now = { t: 5_000_000 };
  const storage = new JsonFileStorage(dir, { log: quiet });
  const leaderboard = new Leaderboard({ startedAt: 0 });
  const games = manager({ now, storage, leaderboard });
  const g = games.create('Ana', 'phone-aaaaaaaaaaaaa');
  for (let i = 0; i < 4; i++) {
    await games.answer(g.id, games.question(g.id).questionId, 'x');
    now.t += 1000;
  }
  assert.equal(g.status, 'won');
  const lines = storage.loadResults();
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0], startedAt: 0, finishedAt: 0 },
    { v: 1, gameId: g.id, playerId: 'phone-aaaaaaaaaaaaa', name: 'Ana', status: 'won', step: 23, turns: 4, startedAt: 0, finishedAt: 0 });
  assert.equal(games.rank(g), 1);

  // Restored finished game that never reached results.jsonl (crash between writes) is added once.
  games.flush();
  const saved = storage.loadGames();
  saved[0].recorded = false;
  fs.writeFileSync(path.join(dir, 'results.jsonl'), '');
  const b2 = new Leaderboard({ startedAt: 0 });
  manager({ now, storage, leaderboard: b2 }).restore(saved);
  assert.equal(b2.games, 1);
  assert.equal(storage.loadResults().length, 1);
});

test('step is capped at the win step (23) and eaten games land on the board', async () => {
  const now = { t: 0 };
  const leaderboard = new Leaderboard({ startedAt: 0 });
  const games = manager({ now, leaderboard, judge: async () => ({ verdict: 'incorrect', matched: null, rarity: 0, source: 't' }) });
  const g = games.create('Bo');
  // Wrong answers before the deadline only give another try; the turn ends when the time is up.
  for (let i = 0; i < 3; i++) {
    const q = games.question(g.id);
    now.t = q.deadline + config.deadlineGraceMs + 1;
    assert.equal((await games.answer(g.id, q.questionId, 'x')).verdict, 'timeout');
  }
  assert.equal(g.status, 'eaten');
  assert.deepEqual(leaderboard.entries()[0], { rank: 1, name: 'Bo', status: 'eaten', step: 0, turns: 3, finishedAt: now.t });

  const won = manager({ now, leaderboard, judge: async () => ({ verdict: 'correct', matched: 'X', rarity: 6, source: 't' }) });
  const w = won.create('Cy');
  w.player = 21;
  await won.answer(w.id, won.question(w.id).questionId, 'x');
  assert.equal(leaderboard.entries()[0].step, 23);
});

test('wrong tries are saved (attempts survive a restart); rejected and late rude answers never reach games.json', async () => {
  const dir = tmpDir();
  const now = { t: 2_000_000 };
  const storage = new JsonFileStorage(dir, { log: quiet });
  const judge = async (_q, a) => (/shit/.test(a)
    ? { verdict: 'rejected', matched: null, rarity: 0, source: 'filter' }
    : { verdict: 'incorrect', matched: null, rarity: 0, source: 't' });
  const g1 = manager({ now, storage, judge });
  const game = g1.create('Ana');
  const q = g1.question(game.id);
  g1.flush();
  const r = await g1.answer(game.id, q.questionId, 'nope');
  assert.equal(r.retry, true);
  assert.ok(g1.saveTimer, 'a wrong try schedules a save');
  await g1.answer(game.id, q.questionId, 'shit');
  g1.flush();

  now.t += 60_000;
  const g2 = manager({ now, storage, judge });
  g2.restore(storage.loadGames());
  assert.equal(g2.get(game.id).current.attempts, 2);
  const q2 = g2.question(game.id);
  assert.equal(q2.questionId, q.questionId);
  // Rejected text in the grace period, then an unjudged late answer past the grace: neither is kept.
  now.t = q2.deadline + 1;
  assert.equal((await g2.answer(game.id, q2.questionId, 'shit')).verdict, 'timeout');
  const q3 = g2.question(game.id);
  now.t = q3.deadline + config.deadlineGraceMs + 1;
  assert.equal((await g2.answer(game.id, q3.questionId, 'fuck you')).verdict, 'timeout');
  g2.flush();
  const saved = fs.readFileSync(path.join(dir, 'games.json'), 'utf8');
  assert.ok(!/shit|fuck/i.test(saved), 'no rude text in games.json');
  assert.deepEqual(storage.loadGames()[0].history.map((h) => h.wrongTries), [2, 0]);
});

test('reset archives the board and starts an empty one; nothing is deleted', () => {
  const dir = tmpDir();
  const storage = new JsonFileStorage(dir, { log: quiet });
  storage.loadBoardMeta();
  storage.appendResult(result('Ana', 'won', 23, 9, 100));
  const archived = storage.archiveResults(Date.UTC(2026, 11, 5, 14, 30));
  assert.equal(archived, 'archive/results-2026-12-05T14-30-00-000Z.jsonl');
  assert.match(fs.readFileSync(path.join(dir, archived), 'utf8'), /"Ana"/);
  assert.deepEqual(storage.loadResults(), []);
  assert.equal(storage.loadBoardMeta().startedAt, Date.UTC(2026, 11, 5, 14, 30));
  // A second reset in the same millisecond, with an empty board, still gets its own file.
  const again = storage.archiveResults(Date.UTC(2026, 11, 5, 14, 30));
  assert.notEqual(again, archived);
  assert.ok(fs.existsSync(path.join(dir, again)));
});

test('/api/info order: PUBLIC_URL, then the request address, then LAN (virtual and link-local last)', () => {
  const interfaces = {
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.29.80.1', internal: false }],
    'Loopback Pseudo-Interface 1': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'Ethernet 3': [{ family: 'IPv4', address: '169.254.10.2', internal: false }],
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.1.23', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    'VirtualBox Host-Only Network': [{ family: 'IPv4', address: '192.168.56.1', internal: false }],
  };
  const lan = ['http://192.168.1.23:8080/', 'http://172.29.80.1:8080/', 'http://192.168.56.1:8080/', 'http://169.254.10.2:8080/'];

  assert.deepEqual(joinInfo({ port: 8080, interfaces, hostHeader: 'localhost:8080' }),
    { joinUrl: lan[0], candidates: lan, source: 'lan' });
  assert.equal(joinInfo({ port: 8080, interfaces, hostHeader: '127.0.0.1:8080' }).source, 'lan');
  assert.equal(joinInfo({ port: 8080, interfaces, hostHeader: '[::1]:8080' }).source, 'lan');

  const viaRequest = joinInfo({ port: 8080, interfaces, hostHeader: '10.0.0.5:8080' });
  assert.deepEqual(viaRequest, { joinUrl: 'http://10.0.0.5:8080/', candidates: ['http://10.0.0.5:8080/', ...lan], source: 'request' });
  // The request address that is also a LAN address appears once.
  assert.deepEqual(joinInfo({ port: 8080, interfaces, hostHeader: '192.168.1.23:8080' }).candidates, lan);

  const pub = joinInfo({ port: 8080, interfaces, hostHeader: '10.0.0.5:8080', publicUrl: 'https://edge.example.dev' });
  assert.equal(pub.joinUrl, 'https://edge.example.dev/');
  assert.equal(pub.source, 'public_url');
  assert.deepEqual(pub.candidates.slice(0, 2), ['https://edge.example.dev/', 'http://10.0.0.5:8080/']);

  assert.equal(joinInfo({ port: 8080, interfaces, hostHeader: 'edge.trycloudflare.com', proto: 'https' }).joinUrl,
    'https://edge.trycloudflare.com/');
  assert.deepEqual(joinInfo({ port: 8080, interfaces: {}, hostHeader: 'localhost:8080' }),
    { joinUrl: 'http://localhost:8080/', candidates: ['http://localhost:8080/'], source: 'localhost' });
});

test('HTTP: /api/leaderboard, /api/info, rank, reset, health', async () => {
  const dir = tmpDir();
  const now = { t: Date.now() };
  const storage = new JsonFileStorage(dir, { log: quiet });
  const leaderboard = new Leaderboard({ startedAt: storage.loadBoardMeta().startedAt });
  leaderboard.add(result('Old', 'eaten', 9, 4, 100));
  const games = manager({ now, storage, leaderboard });
  const judge = { mode: 'fake', backendHealthy: null, stats: {}, cache: new Map() };
  const cfg = { ...config, adminToken: 's3cret', publicUrl: '' };
  const server = createApp({ games, judge, questions: games.questions, config: cfg, log: quiet, leaderboard, storage });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return [res.status, await res.json().catch(() => null)];
  };
  try {
    let [s, b] = await call('GET', '/api/leaderboard');
    assert.equal(s, 200);
    assert.deepEqual(Object.keys(b).sort(), ['boardStartedAt', 'entries', 'live', 'totals', 'version']);
    assert.deepEqual(b.totals, { games: 1, wins: 0, playing: 0 });
    const v1 = b.version;
    assert.ok(v1 > Date.now() - 60_000, 'version is unique per process, not restarting at 0');
    assert.equal((await call('GET', '/api/leaderboard'))[1].version, v1, 'unchanged board keeps its version');

    [s, b] = await call('POST', '/api/game', { name: 'Marko' });
    assert.equal(s, 201);
    assert.match(b.playerId, /^[A-Za-z0-9_-]{16,64}$/, 'playerId issued when missing');
    const id = b.gameId;
    const pid = b.playerId;
    [, b] = await call('POST', '/api/game', { name: 'Zed', playerId: 'short' });
    assert.ok(b.playerId !== 'short' && /^[A-Za-z0-9_-]{16,64}$/.test(b.playerId), 'invalid playerId replaced');
    [, b] = await call('POST', '/api/game', { name: 'Zed2', playerId: 'bad id with spaces!!' });
    assert.notEqual(b.playerId, 'bad id with spaces!!');
    [, b] = await call('POST', '/api/game', { name: 'Kept', playerId: 'my-phone_0123456789' });
    assert.equal(b.playerId, 'my-phone_0123456789', 'valid playerId kept');
    for (const g of games.games.values()) if (g.id !== id) games.games.delete(g.id);
    [s, b] = await call('POST', '/api/game', { name: ' marko ', playerId: 'other-phone-0123456' });
    assert.deepEqual([s, b], [409, { error: 'name_taken', name: 'marko' }]);
    [s, b] = await call('POST', '/api/game', { name: 'Marko', playerId: pid });
    assert.equal(s, 201, 'same player may reuse the name');
    games.games.delete(b.gameId);
    [, b] = await call('GET', '/api/game/' + id);
    assert.ok(!('rank' in b), 'no rank while playing');
    [, b] = await call('GET', `/api/game/${id}/question`);
    [, b] = await call('GET', '/api/leaderboard');
    assert.notEqual(b.version, v1);
    assert.deepEqual(b.live, [{ name: 'Marko', player: 0, bug: -5, turn: 0 }]);
    assert.equal(b.totals.playing, 1);
    now.t += 121_000;
    [, b] = await call('GET', '/api/leaderboard');
    assert.deepEqual(b.live, [], 'idle for over 2 minutes');
    now.t -= 121_000;

    for (let i = 0; i < 5; i++) {
      const [, q] = await call('GET', `/api/game/${id}/question`);
      await call('POST', `/api/game/${id}/answer`, { questionId: q.questionId, answer: 'x' });
    }
    [, b] = await call('GET', '/api/game/' + id);
    assert.equal(b.state.status, 'won');
    assert.equal(b.rank, 1);
    [, b] = await call('GET', '/api/leaderboard?limit=1');
    assert.deepEqual(b.entries.map((e) => e.name), ['Marko']);
    assert.deepEqual(b.totals, { games: 2, wins: 1, playing: 0 });
    assert.equal((await call('GET', '/api/leaderboard?limit=999'))[1].entries.length, 2);

    [s, b] = await call('GET', '/api/info');
    assert.equal(s, 200);
    assert.notEqual(b.source, 'request', 'localhost is never the join address');
    assert.ok(Array.isArray(b.candidates) && b.candidates.includes(b.joinUrl));

    [, b] = await call('GET', '/api/health');
    assert.deepEqual([b.board.games, b.board.wins, b.board.players], [2, 1, 2]);

    [s] = await call('POST', '/api/admin/leaderboard/reset');
    assert.equal(s, 401);
    [s] = await call('POST', '/api/admin/leaderboard/reset?token=s3cret');
    assert.equal(s, 401, 'the token is only accepted as a header');
    [s, b] = await call('POST', '/api/admin/leaderboard/reset', null, { 'x-admin-token': 's3cret' });
    assert.equal(s, 200);
    assert.match(b.archived, /^archive\/results-.*\.jsonl$/);
    assert.equal(fs.readFileSync(path.join(dir, b.archived), 'utf8').trim().split('\n').length, 1);
    [, b] = await call('GET', '/api/leaderboard');
    assert.deepEqual([b.entries, b.totals.games], [[], 0]);
    [, b] = await call('GET', '/api/game/' + id);
    assert.equal(b.rank, null, 'not on the new board');
  } finally {
    server.close();
  }
});
