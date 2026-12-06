'use strict';
// Security tests: what an anonymous internet visitor can and cannot reach.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { createApp } = require('../src/app');
const { GameManager } = require('../src/game');
const { QuestionStore } = require('../src/questions');
const { AnswerJudge } = require('../src/judge');
const { UnmatchedLog } = require('../src/unmatched');
const { RateLimiter, clientIp, resolveStatic } = require('../src/security');
const { Leaderboard } = require('../src/leaderboard');
const { JsonFileStorage } = require('../src/storage');

const quiet = { info() {}, warn() {}, error() {} };
const FIXTURE = path.join(__dirname, '..', 'fixtures', 'questions.sample.json');
const SECRET = 'TOP-SECRET-CONTENT';

// A temp tree: <tmp>/web is the web root; <tmp>/secret.txt and <tmp>/data/admin-token.txt sit next to it.
function makeTree() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-sec-'));
  const web = path.join(tmp, 'web');
  fs.mkdirSync(path.join(web, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(web, '.git'));
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(web, 'index.html'), '<!DOCTYPE html><title>game</title>');
  fs.writeFileSync(path.join(web, 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(web, 'sub', 'index.html'), 'sub page');
  fs.writeFileSync(path.join(web, '.env'), SECRET);
  fs.writeFileSync(path.join(web, '.git', 'config'), SECRET);
  fs.writeFileSync(path.join(web, 'PROGRESS.md'), SECRET);
  fs.writeFileSync(path.join(web, 'run.ps1'), SECRET);
  fs.writeFileSync(path.join(tmp, 'secret.txt'), SECRET);
  fs.writeFileSync(path.join(tmp, 'data', 'admin-token.txt'), SECRET);
  let symlink = false;
  try {
    fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(web, 'link.txt'));
    fs.symlinkSync(path.join(tmp, 'data'), path.join(web, 'linkdir'), 'junction');
    symlink = true;
  } catch { /* no symlink rights on this OS user: covered by realpath check anyway */ }
  return { tmp, web, symlink };
}

async function startServer(overrides = {}) {
  const tree = makeTree();
  const questions = new QuestionStore(FIXTURE, { log: quiet });
  const unmatched = new UnmatchedLog(null, { log: quiet });
  const judge = new AnswerJudge({ log: quiet, unmatched });
  const config = {
    answerWindowMs: 30_000, deadlineGraceMs: 1_500, winStep: 30, playerStart: 0, bugStart: -5,
    gameTtlMs: 3_600_000, webDir: tree.web, adminToken: 'adm1n', maxActiveGames: 1000, ...overrides,
  };
  const leaderboard = new Leaderboard();
  const storage = new JsonFileStorage(path.join(tree.tmp, 'data'), { log: quiet });
  const games = new GameManager({ questions, judge, config, log: quiet, leaderboard, storage });
  const server = createApp({ games, judge, questions, config, log: quiet, leaderboard, storage });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port, tree, games, config, storage };
}

/** Sends a raw request line so the path reaches the server exactly as written (fetch would normalize "../"). */
function raw(port, requestPath, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    let data = '';
    sock.on('data', (c) => { data += c; });
    sock.on('end', () => {
      const [head, ...rest] = data.split('\r\n\r\n');
      resolve({ status: Number(head.split(' ')[1]), head: head.toLowerCase(), body: rest.join('\r\n\r\n') });
    });
    sock.on('error', reject);
    const { host = 'x', ...rest } = headers;
    const extra = Object.entries(rest).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    sock.write(`${method} ${requestPath} HTTP/1.1\r\nhost: ${host}\r\nconnection: close\r\n${extra}` +
      (body ? `content-length: ${Buffer.byteLength(body)}\r\ncontent-type: application/json\r\n` : '') + `\r\n${body}`);
  });
}

test('static: traversal, dotfiles, non-web files, drive letters, UNC and symlinks are never served', async () => {
  const { server, port, tree } = await startServer();
  try {
    const attacks = [
      '/../secret.txt', '/%2e%2e/secret.txt', '/%2E%2E/%2E%2E/secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt',
      '/%2e%2e%5csecret.txt', '/..\\secret.txt', '/sub/../../secret.txt', '/%252e%252e/secret.txt',
      '/../data/admin-token.txt', '/C:/Windows/win.ini', '/C:%5cWindows%5cwin.ini', '/c:', '//server/share/x.txt',
      '/%5c%5cserver%5cshare%5cx.txt', '/.env', '/.git/config', '/%2egit/config', '/PROGRESS.md', '/run.ps1',
      '/index.html%00.js', '/index.html::$DATA', '/link.txt', '/linkdir/admin-token.txt',
      `/${encodeURIComponent(path.join(tree.tmp, 'secret.txt'))}`,
    ];
    for (const a of attacks) {
      const r = await raw(port, a);
      assert.ok(!r.body.includes(SECRET), `leaked via ${a}`);
      assert.ok([400, 404].includes(r.status) || r.body.includes('<title>game</title>'), `${a} → ${r.status}`);
    }
    // The real files still work.
    assert.equal((await raw(port, '/')).status, 200);
    assert.equal((await raw(port, '/app.js')).status, 200);
    assert.match((await raw(port, '/sub/')).body, /sub page/);
    assert.match((await raw(port, '/some/route')).body, /<title>game<\/title>/, 'SPA fallback');
    assert.equal((await raw(port, '/missing.js')).status, 404);
  } finally {
    server.close();
  }
});

test('resolveStatic never returns a path outside the root', () => {
  const { web } = makeTree();
  for (const p of ['/../secret.txt', '/..', '/a/../../x', '/C:/x', '/\\x', '/.env', '/x\0']) {
    const r = resolveStatic(web, p);
    assert.ok(r === null || r.missing, p);
  }
});

test('security headers on pages and API; no CORS by default', async () => {
  const { server, port } = await startServer();
  try {
    const page = await raw(port, '/');
    assert.match(page.head, /content-security-policy: default-src 'self'; script-src 'self'/);
    assert.match(page.head, /frame-ancestors 'none'/);
    assert.match(page.head, /x-content-type-options: nosniff/);
    assert.match(page.head, /referrer-policy: no-referrer/);
    assert.match(page.head, /x-frame-options: deny/);
    const api = await raw(port, '/api/health');
    assert.match(api.head, /content-security-policy: default-src 'none'/);
    assert.match(api.head, /x-content-type-options: nosniff/);
    assert.ok(!api.head.includes('access-control-allow-origin'), 'no CORS header');
    const notFound = await raw(port, '/nope.js');
    assert.match(notFound.head, /x-content-type-options: nosniff/, 'headers on errors too');
  } finally {
    server.close();
  }
});

test('no paths, usernames or internals in public responses', async () => {
  const { server, port, tree } = await startServer();
  try {
    const home = os.homedir();
    const user = os.userInfo().username;
    for (const p of ['/api/health', '/api/nope', '/api/game/zzz', '/api/admin/health', '/%E0%A4%A']) {
      const r = await raw(port, p);
      for (const needle of [home, tree.tmp, `\\${user}`, `/${user}`, 'node_modules', 'at Object', '.js:']) {
        assert.ok(!r.body.includes(needle), `${p} leaks ${needle}`);
      }
    }
    const h = JSON.parse((await raw(port, '/api/health')).body);
    assert.deepEqual(Object.keys(h).sort(), ['board', 'now', 'ok', 'questions']);
    assert.deepEqual(Object.keys(h.board).sort(), ['boardStartedAt', 'games', 'players', 'playing', 'wins'], 'counts only');
  } finally {
    server.close();
  }
});

test('admin endpoints: header token only, constant-time compare, 401/404', async () => {
  const { server, port, config } = await startServer();
  try {
    assert.equal((await raw(port, '/api/admin/unmatched')).status, 401);
    assert.equal((await raw(port, '/api/admin/unmatched?token=adm1n')).status, 401);
    assert.equal((await raw(port, '/api/admin/unmatched', { headers: { 'x-admin-token': 'adm1' } })).status, 401);
    assert.equal((await raw(port, '/api/admin/unmatched', { headers: { 'x-admin-token': 'adm1n' } })).status, 200);
    assert.equal((await raw(port, '/api/admin/health', { headers: { 'x-admin-token': 'adm1n' } })).status, 200);
    config.adminToken = '';
    assert.equal((await raw(port, '/api/admin/unmatched', { headers: { 'x-admin-token': '' } })).status, 404);
  } finally {
    server.close();
  }
});

test('request limits: big body, bad JSON, long URL, huge headers', async () => {
  const { server, port } = await startServer();
  try {
    const big = JSON.stringify({ name: 'x'.repeat(5000) });
    assert.equal((await raw(port, '/api/game', { method: 'POST', body: big })).status, 413);
    assert.equal((await raw(port, '/api/game', { method: 'POST', body: '{nope' })).status, 400);
    assert.equal((await raw(port, '/' + 'a'.repeat(3000))).status, 414);
    assert.equal((await raw(port, '/', { headers: { 'x-big': 'a'.repeat(20_000) } })).status, 431);
    assert.equal((await raw(port, '/api/game/' + 'a'.repeat(40))).status, 404, 'over-long ids never match a route');
  } finally {
    server.close();
  }
});

let nameSeq = 0;
const create = (port, ip) => raw(port, '/api/game', { method: 'POST', body: JSON.stringify({ name: `P${++nameSeq}` }),
  headers: ip ? { 'cf-connecting-ip': ip } : {} });

test('venue crowd: 20 players starting at once through the tunnel (one shared IP) all get in, with default limits', async () => {
  const config = require('../src/config');
  const { server, port } = await startServer({ limits: config.limits });
  try {
    const results = await Promise.all(Array.from({ length: 20 }, () => create(port, '203.0.113.50')));
    assert.deepEqual(results.map((r) => r.status), Array(20).fill(201));
  } finally {
    server.close();
  }
});

test('rate limits: creation per IP; answers per GAME (spam capped per game, other games unaffected)', async () => {
  const { server, port } = await startServer({ limits: {
    create: { rate: 0.01, burst: 3 }, api: { rate: 1000, burst: 1000 }, answer: { rate: 1000, burst: 1000 },
    answerPerGame: { rate: 0.01, burst: 2 }, static: { rate: 100, burst: 200 } } });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await create(port, '203.0.113.1')).status, 201);
    const limited = await create(port, '203.0.113.1');
    assert.equal(limited.status, 429);
    assert.match(limited.head, /retry-after: \d+/);
    assert.equal((await create(port, '203.0.113.2')).status, 201, 'another client is not affected');

    // Two games from the SAME venue IP: one spamming doesn't block the other.
    const ip = '203.0.113.3';
    const g1 = JSON.parse((await create(port, ip)).body);
    const g2 = JSON.parse((await create(port, ip)).body);
    const answer = async (g) => {
      const q = JSON.parse((await raw(port, `/api/game/${g.gameId}/question`)).body);
      return raw(port, `/api/game/${g.gameId}/answer`, { method: 'POST', headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify({ questionId: q.questionId, answer: 'zzz' }) });
    };
    assert.equal((await answer(g1)).status, 200);
    assert.equal((await answer(g1)).status, 200);
    assert.equal((await answer(g1)).status, 429, 'answer spam is capped per game');
    assert.equal((await answer(g2)).status, 200, 'another game behind the same IP still answers');
  } finally {
    server.close();
  }
  // The header is ignored when the connection isn't from localhost (e.g. a phone on the LAN spoofing it).
  assert.equal(clientIp({ socket: { remoteAddress: '192.0.2.7' }, headers: { 'cf-connecting-ip': '1.2.3.4' } }), '192.0.2.7');
  assert.equal(clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '1.2.3.4' } }), '1.2.3.4');
  assert.equal(clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '<script>' } }), '127.0.0.1');
});

test('round 2 routes: /api/info hides LAN addresses from the internet; leaderboard exposes no ids; reset needs the header token', async () => {
  const { server, port, config } = await startServer();
  try {
    const lanish = /(^|\/\/)(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;
    // Through the tunnel (loopback + CF-Connecting-IP): only the public https address.
    let r = await raw(port, '/api/info', { headers: { 'cf-connecting-ip': '203.0.113.9', host: 'game.example.com' } });
    let info = JSON.parse(r.body);
    assert.equal(info.joinUrl, 'https://game.example.com/');
    assert.deepEqual(info.candidates, ['https://game.example.com/']);
    assert.ok(!info.candidates.some((u) => lanish.test(u)), 'no LAN address via the tunnel');
    // PUBLIC_URL set: only that, even for local requests.
    config.publicUrl = 'https://edge.example.org';
    info = JSON.parse((await raw(port, '/api/info')).body);
    assert.deepEqual([info.joinUrl, info.candidates, info.source], ['https://edge.example.org/', ['https://edge.example.org/'], 'public_url']);
    config.publicUrl = '';

    // A finished game on the board: the public board shows names and scores only.
    const g = JSON.parse((await create(port, '203.0.113.10')).body);
    for (let i = 0; i < 4; i++) {
      const q = JSON.parse((await raw(port, `/api/game/${g.gameId}/question`)).body);
      if (!q.questionId) break;
      await raw(port, `/api/game/${g.gameId}/answer`, { method: 'POST', body: JSON.stringify({ questionId: q.questionId, answer: 'zzz' }) });
      await raw(port, `/api/game/${g.gameId}/answer`, { method: 'POST', body: JSON.stringify({ questionId: q.questionId, answer: 'zzz' }) });
    }
    const board = (await raw(port, '/api/leaderboard?limit=50')).body;
    for (const secret of [g.gameId, g.playerId, '203.0.113.10']) assert.ok(!board.includes(secret), `board leaks ${secret}`);
    assert.ok((await raw(port, '/api/leaderboard?limit=-5&x=' + 'y'.repeat(100))).status === 200, 'bad limit is clamped');

    assert.equal((await raw(port, '/api/admin/leaderboard/reset', { method: 'POST' })).status, 401);
    assert.equal((await raw(port, '/api/admin/leaderboard/reset?token=adm1n', { method: 'POST' })).status, 401);
    const ok = await raw(port, '/api/admin/leaderboard/reset', { method: 'POST', headers: { 'x-admin-token': 'adm1n' } });
    assert.equal(ok.status, 200);
    assert.match(JSON.parse(ok.body).archived, /^archive\//, 'relative path only');
  } finally {
    server.close();
  }
});

test('saved games (games.json) hold no answer text; swept finished games leave the file but keep their board rank', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-save-'));
  const storage = new JsonFileStorage(dir, { log: quiet });
  const leaderboard = new Leaderboard();
  const now = { t: 1_000_000 };
  const questions = new QuestionStore(FIXTURE, { log: quiet });
  const games = new GameManager({ questions, leaderboard, storage, log: quiet, now: () => now.t,
    judge: { judge: async () => ({ verdict: 'incorrect', matched: null, rarity: 0, source: 't' }) },
    config: { answerWindowMs: 30_000, deadlineGraceMs: 0, winStep: 30, playerStart: 0, bugStart: -5,
      gameTtlMs: 7_200_000, finishedGameTtlMs: 900_000, saveDelayMs: 0 } });
  const g = games.create('Secretive Sam');
  while (games.get(g.id).status === 'playing') {
    const q = games.question(g.id);
    await games.answer(g.id, q.questionId, 'my-private-typing');
    now.t = q.deadline + 1;
    await games.answer(g.id, q.questionId, 'my-private-typing');
  }
  games.flush();
  await new Promise((r) => setTimeout(r, 50));
  const saved = fs.readFileSync(path.join(dir, 'games.json'), 'utf8');
  assert.ok(saved.includes(g.id), 'the game is saved');
  assert.ok(!saved.includes('my-private-typing'), 'typed answers are not written to disk');
  const rank = games.rank(games.get(g.id));
  now.t += 900_001;
  games.sweep();
  games.flush();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!fs.readFileSync(path.join(dir, 'games.json'), 'utf8').includes(g.id), 'swept game left games.json');
  assert.equal(leaderboard.rankOf({ gameId: g.id, playerId: g.playerId }), rank, 'its board rank is unchanged');
});

test('RateLimiter refills over time and bounds its memory', () => {
  const now = { t: 0 };
  const rl = new RateLimiter({ rate: 1, burst: 2, maxKeys: 10, now: () => now.t });
  assert.equal(rl.take('a'), 0);
  assert.equal(rl.take('a'), 0);
  assert.ok(rl.take('a') > 0);
  now.t += 1000;
  assert.equal(rl.take('a'), 0);
  for (let i = 0; i < 100; i++) rl.take(`k${i}`);
  assert.ok(rl.buckets.size <= 10);
});

test('caps: active games, verdict cache, unmatched log', async () => {
  const questions = new QuestionStore(FIXTURE, { log: quiet });
  const games = new GameManager({ questions, judge: {}, log: quiet,
    config: { answerWindowMs: 30_000, deadlineGraceMs: 0, winStep: 30, playerStart: 0, bugStart: -5, gameTtlMs: 3_600_000, maxActiveGames: 3 } });
  for (let i = 0; i < 3; i++) games.create(`p${i}`);
  assert.throws(() => games.create('p9'), /server_busy/);

  const unmatched = new UnmatchedLog(null, { log: quiet, maxEntries: 3 });
  const judge = new AnswerJudge({ log: quiet, unmatched, maxCache: 5 });
  const q = questions.get('lang-gc-001');
  for (let i = 0; i < 20; i++) await judge.judge(q, `zzunknown${i}`);
  for (let i = 0; i < 20; i++) unmatched.record(q, `other${i}`);
  assert.ok(unmatched.entries.size <= 3);
  // Fallback results for unlisted answers aren't cached; fill the cache with listed answers instead.
  for (const a of ['Java', 'Python', 'Go', 'Kotlin', 'Ruby', 'Scala', 'Haskell', 'Lisp']) await judge.judge(q, a);
  assert.ok(judge.cache.size <= 5);
});

test('unmatched log never contains names or IPs', async () => {
  const { server, port, games } = await startServer();
  try {
    const g = JSON.parse((await raw(port, '/api/game', { method: 'POST', body: '{"name":"Zelda Secretname"}', headers: { 'cf-connecting-ip': '198.51.100.9' } })).body);
    const q = JSON.parse((await raw(port, `/api/game/${g.gameId}/question`)).body);
    await raw(port, `/api/game/${g.gameId}/answer`, { method: 'POST', body: JSON.stringify({ questionId: q.questionId, answer: 'notarealanswer' }) });
    const dump = JSON.stringify([...games.judge.unmatched.entries.values()]);
    assert.ok(dump.includes('notarealanswer'));
    for (const bad of ['Zelda', 'Secretname', '198.51.100.9', '127.0.0.1', g.gameId]) assert.ok(!dump.includes(bad), bad);
  } finally {
    server.close();
  }
});
