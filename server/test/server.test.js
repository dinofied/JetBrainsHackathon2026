'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { QuestionStore } = require('../src/questions');
const { AnswerJudge } = require('../src/judge');
const { matchListed } = require('../src/judge/match');
const { parseCompletion } = require('../src/judge/mellum');
const { GameManager, bugSpeed } = require('../src/game');
const { isInappropriate, allowedByListed, checkName } = require('../src/moderation');
const { normalize } = require('../src/text');
const { createApp } = require('../src/app');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'questions.sample.json');
const quiet = { info() {}, warn() {}, error() {} };
const baseConfig = {
  answerWindowMs: 30_000, deadlineGraceMs: 1_500, winStep: 23, playerStart: 0, bugStart: -5,
  gameTtlMs: 3600_000, webDir: path.join(__dirname, 'nowhere'),
};

const store = () => new QuestionStore(FIXTURE, { log: quiet });

test('loads only reviewed questions', () => {
  const s = store();
  assert.equal(s.questions.length, 5);
  assert.ok(!s.get('draft-unreviewed-001'));
});

test('falls back to the next file when the first has no reviewed questions', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const empty = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ec-')), 'q.json');
  fs.writeFileSync(empty, JSON.stringify({ version: 1, questions: [{ id: 'a', text: 't', answers: [{ text: 'x', rarity: 1 }], reviewed: false }] }));
  const s = new QuestionStore([empty, FIXTURE], { log: quiet });
  assert.equal(s.file, FIXTURE);
  assert.equal(s.questions.length, 5);
  // Once the first file gets a reviewed question, it takes over.
  fs.writeFileSync(empty, JSON.stringify({ version: 1, questions: [{ id: 'a', text: 't', answers: [{ text: 'x', rarity: 1 }], reviewed: true }] }));
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(empty, future, future);
  s.refresh(true);
  assert.equal(s.file, empty);
  assert.equal(s.questions.length, 1);
});

test('normalize and match: exact, alias, typo, digits', () => {
  const q = store().get('lang-gc-001');
  assert.equal(normalize('  C#! '), 'c#');
  assert.equal(matchListed(q, 'kotlin').how, 'exact');
  assert.equal(matchListed(q, 'KT').answer.text, 'Kotlin');
  assert.equal(matchListed(q, 'Java Script').answer.text, 'JavaScript');
  const t = matchListed(q, 'Kotiln');
  assert.equal(t.how, 'typo');
  assert.equal(t.answer.text, 'Kotlin');
  assert.equal(matchListed(q, 'Rust'), null, 'a different name 2 edits away (Ruby) does not score');
  // Two typos on answers of 4+ letters: a short start of the answer, or 5+ chars with the first letter right.
  assert.equal(matchListed(q, 'Kotl').answer.text, 'Kotlin');
  assert.equal(matchListed(q, 'Kotlni').answer.text, 'Kotlin');
  assert.equal(matchListed(q, 'Pythn').answer.text, 'Python');
  assert.equal(matchListed(q, 'Ktoiln').answer.text, 'Kotlin');
  assert.equal(matchListed(q, 'Jav').answer.text, 'Java');
  assert.equal(matchListed(q, 'Ja'), null, 'two letters never fuzzy-match');
  assert.equal(matchListed(q, 'Lotlin').answer.text, 'Kotlin', 'one typo may be anywhere');
  assert.equal(matchListed(q, 'Lotlni'), null, 'two typos need the first letter right');
  const http = store().get('http-status-001');
  assert.equal(matchListed(http, '404').answer.text, '404');
  assert.equal(matchListed(http, '405'), null, '405 must not fuzzy-match 404');
});

test('matching rules from the question reviewers (real questions.json)', (t) => {
  const real = path.join(__dirname, '..', '..', 'questions', 'questions.json');
  if (!require('node:fs').existsSync(real)) return t.skip('no questions.json');
  const s = new QuestionStore(real, { log: quiet });
  const m = (qid, input) => {
    const q = s.get(qid);
    if (!q) return 'NOQ';
    return matchListed(q, input)?.answer.text ?? null;
  };
  if (!s.get('os-linuxcmd-001')) return t.skip('expected question ids not present');
  assert.equal(m('os-linuxcmd-001', 'ls -la'), 'ls');
  assert.equal(m('os-linuxcmd-001', 'mkdir()'), 'mkdir');
  assert.equal(m('tools-gitcmd-001', 'git commit -m x'), 'commit');
  assert.equal(m('tools-gitcmd-001', 'git rebase -i'), m('tools-gitcmd-001', 'rebase'));
  if (s.get('web-httpstatus-001')) { // removed from the game on 2026-12-06; the fixture test covers the same rules
    assert.match(m('web-httpstatus-001', 'found'), /302/);
    assert.match(m('web-httpstatus-001', 'not found'), /404/);
    assert.match(m('web-httpstatus-001', '"404."'), /404/);
    assert.equal(m('web-httpstatus-001', 'fount'), null, 'common words never fuzzy-match');
    assert.equal(m('web-httpstatus-001', '405') === m('web-httpstatus-001', '404'), false);
  }
  assert.equal(m('lang-gc-001', 'Kotlni'), 'Kotlin');
});

test('moderation', () => {
  for (const bad of ['fuck', 'F.U.C.K', 'f u c k', 'sh1t', '$hit', 'ass', 'big ass', 'a55', 'b1tch', 'n1gga', 'fuckface', 'motherfucker'])
    assert.ok(isInappropriate(bad), bad);
  for (const ok of ['class', 'assert', 'Bash it', 'computation', 'Cocktail shaker sort', 'analysis', 'Ana', 'Scunthorpe',
    'grape', 'trapeze', 'skyscraper', 'Sussex', 'cumulative', 'Hancock', 'pass', 'assembly', 'classic', 'therapist', 'analog'])
    assert.ok(!isInappropriate(ok), ok);
  assert.equal(checkName('  Ana ').name, 'Ana');
  assert.equal(checkName('').ok, false);
  assert.equal(checkName('fuckface').ok, false);
});

test('moderation: innocent words with a banned substring pass, exact spellings and plurals (issue #12)', () => {
  for (const ok of ['smartwatch', 'smartwatches', 'Smart watch', 'wristwatch', 'wristwatches', 'Sweetwater',
    'sextillion', 'sextillions', 'sexdecillion', 'TypeDoc', 'TypeDocs', 'BaseX', 'IANAL', 'pedology', 'pedologist',
    'Golomb Dickman constant', 'Golomb-Dickman', 'Fukuoka', 'Pedersen', 'picket', 'pickup', 'debilitate', 'Crnjanski',
    'kurs', 'kurir', 'govor', 'Jovan', 'Đorđe', 'Ђорђе', 'Miloš', 'Милош', 'šišanje', 'Nightwatch', 'stopwatch',
    'Igor Kurchatov', 'cockpit', 'therapist', 'Essex', 'canal'])
    assert.ok(!isInappropriate(ok), ok);
  // PR #16 review: no typo tolerance in the filter itself, and no sexy/sexp on the allow list.
  for (const bad of ['fuckuoka', 'twat', 'sex', 'dick', 'pedo', 'dickhead', 'sexsex', 'fuk', 'anal', 'anals', 'cockit',
    'ssex', 'bsex', 'herapist', 'sexy', 'SexyBoy', 'sexygirl', 'sexpics', 'sexpert', 'sexplay'])
    assert.ok(isInappropriate(bad), bad);
  // Names show on the TV: strict.
  for (const name of ['SexyBoy', 'anal', 'sexpert', 'Fukoka sex']) assert.equal(checkName(name).ok, false, name);
});

test('moderation: a typo of a listed answer passes only with banned parts the listed answer itself has', () => {
  const ex = { text: 'IndexOutOfBoundsException', aliases: [] };
  assert.ok(allowedByListed('IndexOutOfBoundsExeption', ex), 'typo of a listed answer (#12)');
  assert.ok(allowedByListed('index out of bounds exception', ex));
  assert.ok(allowedByListed('Brainfuk', { text: 'Brainfuck', aliases: ['bf'] }));
  assert.ok(allowedByListed('smartwatches', { text: 'Smartwatch', aliases: [] }));
  assert.ok(!allowedByListed('IndexOutOfBoundsExeption fuck', ex), 'a typo that adds a term is rejected');
  assert.ok(!allowedByListed('anal', { text: 'Canal', aliases: [] }), 'canal does not contain the banned term');
  assert.ok(!allowedByListed('sexpics', null), 'no listed match: strict');
  assert.ok(allowedByListed('Kotlin', null), 'clean text passes');
});

test('moderation: Serbian profanity and slurs in Latin, Cyrillic, with and without diacritics', () => {
  for (const bad of ['jebem ti', 'jebote', 'jebiga', 'kurac', 'kurčina', 'kurcina', 'pička', 'picka', 'pizda', 'pizdo',
    'govno', 'sranje', 'kurva', 'drolja', 'šupak', 'supak', 'drkadžija', 'peder', 'pederu', 'šiptar', 'siptar',
    'balija', 'cigani', 'ustaša', 'četnik', 'crnja', 'kreten', 'debil', 'p1zd4', 'k u r a c',
    'јебем', 'Јебем ти', 'курац', 'пичка', 'пизда', 'говно', 'курва', 'педер', 'шиптар', 'усташа', 'четник', 'шупак'])
    assert.ok(isInappropriate(bad), bad);
  assert.equal(checkName('Пичка').ok, false);
  assert.equal(checkName('Marko Kurac').ok, false);
  assert.equal(checkName('Marko Marković').ok, true);
});

test('normalize maps micro sign and Greek mu to u', () => {
  assert.notEqual(normalize('Μ'), 'u', 'capital Greek mu looks like M: not mapped');
  assert.equal(normalize('µm'), 'um');
  assert.equal(normalize('μm'), 'um');
  assert.equal(normalize('µs'), 'us');
});

test('bug speed schedule', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 10, 11, 20].map(bugSpeed), [2, 2, 2, 2, 2, 3, 3, 3, 4, 4]);
});

test('parse Mellum completions', () => {
  assert.deepEqual(parseCompletion(' True, "rarity": 4'), { valid: true, rarity: 4 });
  assert.deepEqual(parseCompletion(' False, "rarity": 0'), { valid: false, rarity: 0 });
  assert.equal(parseCompletion(' maybe'), null);
});

function fakeBackend(fn) {
  return { name: 'fake', assess: async (q, a) => ({ ...fn(q, a), raw: 'x', ms: 1 }) };
}

test('judge: fallback mode uses reference rarity', async () => {
  const j = new AnswerJudge({ log: quiet });
  const q = store().get('lang-gc-001');
  assert.deepEqual(pick(await j.judge(q, 'kotlin')), ['correct', 'Kotlin', 2]);
  assert.deepEqual(pick(await j.judge(q, 'ocalm')), ['correct', 'OCaml', 5]);
  assert.deepEqual(pick(await j.judge(q, 'Rust')), ['incorrect', null, 0]);
  assert.deepEqual(pick(await j.judge(q, 'shit')), ['rejected', null, 0]);
  assert.deepEqual(pick(await j.judge(q, '')), ['incorrect', null, 0]);
});

test('judge: Mellum rarity is used, clamped to ±1 for listed answers; unlisted accepted; cached', async () => {
  let calls = 0;
  const j = new AnswerJudge({
    log: quiet,
    backend: fakeBackend((q, a) => {
      calls++;
      if (/java$/i.test(a)) return { valid: true, rarity: 6 };
      if (/crystal/i.test(a)) return { valid: true, rarity: 5 };
      return { valid: false, rarity: 0 };
    }),
  });
  const q = store().get('lang-gc-001');
  assert.deepEqual(pick(await j.judge(q, 'Java')), ['correct', 'Java', 2]); // ref 1, Mellum 6 → clamp 2
  assert.deepEqual(pick(await j.judge(q, 'crystal')), ['correct', 'crystal', 5]);
  assert.deepEqual(pick(await j.judge(q, 'C')), ['incorrect', null, 0]);
  const before = calls;
  const again = await j.judge(q, 'CRYSTAL ');
  assert.equal(calls, before, 'second identical answer must come from the cache');
  assert.equal(again.rarity, 5);
});

test('unmatched log: records wrong-by-list answers only, normalized, no rejected ones', async () => {
  const { UnmatchedLog } = require('../src/unmatched');
  const unmatched = new UnmatchedLog(null, { log: quiet });
  const j = new AnswerJudge({ log: quiet, unmatched });
  const q = store().get('lang-gc-001');
  await j.judge(q, 'Crystal!');
  await j.judge(q, '  crystal ');
  await j.judge(q, 'Kotlin');
  await j.judge(q, 'sh1t');
  await j.judge(q, '');
  const list = unmatched.list();
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].questionId, list[0].answer, list[0].count], ['lang-gc-001', 'crystal', 2]);
  assert.deepEqual(Object.keys(list[0]).sort(), ['answer', 'count', 'firstSeen', 'lastSeen', 'questionId']);
});

test('judge: backend failure falls back', async () => {
  const j = new AnswerJudge({ log: quiet, backend: { name: 'down', assess: async () => { throw new Error('down'); } } });
  const q = store().get('lang-gc-001');
  assert.deepEqual(pick(await j.judge(q, 'Haskel')), ['correct', 'Haskell', 4]);
  assert.deepEqual(pick(await j.judge(q, 'crystal')), ['incorrect', null, 0]);
});

function pick(r) {
  return [r.verdict, r.matched, r.rarity];
}

function makeGames(now, judgeFn) {
  const judge = { judge: judgeFn };
  let seq = 0;
  return new GameManager({ questions: store(), judge, config: baseConfig, log: quiet, now: () => now.t, random: () => (seq++ * 0.37) % 1 });
}

test('game: full flow, win at 23, never repeats', async () => {
  const now = { t: 1_000_000 };
  const games = makeGames(now, async () => ({ verdict: 'correct', matched: 'X', rarity: 6, source: 't' }));
  const g = games.create('Ana');
  const seen = new Set();
  let res;
  for (let i = 0; i < 4; i++) {
    const q = games.question(g.id);
    assert.deepEqual(games.question(g.id), q, 'question is stable until answered');
    assert.ok(!seen.has(q.questionId), 'no repeats');
    seen.add(q.questionId);
    assert.equal(q.deadline, now.t + 30_000);
    res = await games.answer(g.id, q.questionId, 'x');
    now.t += 5000;
  }
  // 4 * 6 = 24 ≥ 23 → won on turn 4; bug doesn't move on the winning turn.
  assert.equal(res.state.status, 'won');
  assert.equal(res.state.player, 24);
  assert.equal(res.bugMoved, 0);
  assert.equal(res.state.bug, -5 + 2 + 2 + 2);
  assert.throws(() => games.question(g.id), /game_over/);
});

test('game: wrong answers before the deadline let you try again; only time running out ends the turn', async () => {
  const now = { t: 0 };
  const games = makeGames(now, async () => ({ verdict: 'incorrect', matched: null, rarity: 0, source: 't' }));
  const g = games.create('Bo');
  const q = games.question(g.id);
  const r1 = await games.answer(g.id, q.questionId, 'nope');
  assert.deepEqual(r1, { verdict: 'incorrect', matched: null, rarity: 0, playerMoved: 0, bugMoved: 0,
    retry: true, deadline: q.deadline, serverNow: now.t, state: { player: 0, bug: -5, turn: 0, status: 'playing' } });
  assert.deepEqual(games.question(g.id), q, 'same question stays open');
  now.t += 10_000;
  assert.equal((await games.answer(g.id, q.questionId, 'still nope')).retry, true);
  // The countdown ran out: the frontend POSTs what is typed, inside the grace period → the turn ends as a timeout.
  now.t = q.deadline + 500;
  const r2 = await games.answer(g.id, q.questionId, 'nope again');
  assert.deepEqual(r2, { verdict: 'timeout', matched: null, rarity: 0, jetbrainsBonus: 0, playerMoved: 0, bugMoved: 2, funFact: null,
    state: { player: 0, bug: -3, turn: 1, status: 'playing' } });
  assert.equal(games.get(g.id).lastResult.wrongTries, 2);
});

test('game: rejected answers also get another try', async () => {
  const now = { t: 0 };
  let next = 'rejected';
  const games = makeGames(now, async () => (next === 'rejected'
    ? { verdict: 'rejected', matched: null, rarity: 0, source: 't' }
    : { verdict: 'correct', matched: 'X', rarity: 4, source: 't' }));
  const g = games.create('Ru');
  const q = games.question(g.id);
  const r1 = await games.answer(g.id, q.questionId, 'bad word');
  assert.equal(r1.verdict, 'rejected');
  assert.equal(r1.retry, true);
  next = 'correct';
  const r2 = await games.answer(g.id, q.questionId, 'good');
  assert.equal(r2.verdict, 'correct');
  assert.equal(r2.retry, undefined);
  assert.equal(r2.playerMoved, 4);
});

test('game: the text of rejected answers never reaches the log or the turn history', async () => {
  const now = { t: 0 };
  const lines = [];
  const log = { info: (m) => lines.push(m), warn: (m) => lines.push(m), error: (m) => lines.push(m) };
  const games = new GameManager({ questions: store(), config: baseConfig, log, now: () => now.t,
    judge: { judge: async () => ({ verdict: 'rejected', matched: null, rarity: 0, source: 't' }) } });
  const g = games.create('Lo');
  const q = games.question(g.id);
  assert.equal((await games.answer(g.id, q.questionId, 'offensiveword')).retry, true);
  now.t = q.deadline; // the countdown-end POST of a rejected answer ends the turn as a timeout
  assert.equal((await games.answer(g.id, q.questionId, 'offensiveword')).verdict, 'timeout');
  assert.ok(lines.some((l) => l.includes('timeout')), 'the turn is still logged');
  assert.ok(!lines.some((l) => l.includes('offensiveword')), 'rejected text is not logged');
  assert.ok(!lines.some((l) => l.includes('"Lo"') || l.includes(' Lo ')), 'player names are not logged');
  assert.ok(!JSON.stringify(games.get(g.id).history).includes('offensiveword'), 'nor kept in history');
});

test('game: timeouts get you eaten, bug schedule applied', async () => {
  const now = { t: 0 };
  const games = makeGames(now, async () => ({ verdict: 'incorrect', matched: null, rarity: 0, source: 't' }));
  const g = games.create('Bo');
  let r;
  for (let i = 0; i < 3; i++) {
    const q = games.question(g.id);
    now.t = q.deadline;
    r = await games.answer(g.id, q.questionId, 'nope');
    assert.equal(r.verdict, 'timeout');
  }
  assert.equal(r.state.bug, 1);
  assert.equal(r.state.status, 'eaten');
});

test('game: late answer is a timeout; unanswered question expires on next poll', async () => {
  const now = { t: 0 };
  const games = makeGames(now, async () => ({ verdict: 'correct', matched: 'X', rarity: 3, source: 't' }));
  const g = games.create('Cy');
  const q = games.question(g.id);
  now.t += 30_000 + 1_000; // within grace → still accepted
  assert.equal((await games.answer(g.id, q.questionId, 'x')).verdict, 'correct');

  const q2 = games.question(g.id);
  now.t += 32_000; // past grace
  const late = await games.answer(g.id, q2.questionId, 'x');
  assert.equal(late.verdict, 'timeout');
  assert.equal(late.playerMoved, 0);

  const q3 = games.question(g.id);
  now.t += 60_000;
  const q4 = games.question(g.id); // auto-resolves q3 as timeout and issues a new one
  assert.notEqual(q4.questionId, q3.questionId);
  assert.equal(games.get(g.id).lastResult.verdict, 'timeout');
  // A late POST for the expired question returns that timeout instead of an error.
  assert.equal((await games.answer(g.id, q3.questionId, 'x')).verdict, 'timeout');
});

test('empty answer: incorrect (try again) before the deadline, timeout after it (never a 400)', async () => {
  const now = { t: 0 };
  const realJudge = new AnswerJudge({ log: quiet });
  const games = makeGames(now, (q, a) => realJudge.judge(q, a));
  const g = games.create('Di');
  const q1 = games.question(g.id);
  const r1 = await games.answer(g.id, q1.questionId, '');
  assert.equal(r1.verdict, 'incorrect');
  assert.equal(r1.retry, true);
  now.t += 31_600;
  assert.equal((await games.answer(g.id, q1.questionId, '')).verdict, 'timeout');
});

test('admin token: env wins, then file, else generated and written (path logged, value not)', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { ensureAdminToken } = require('../src/admin-token');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ec-tok-'));
  const file = path.join(dir, 'data', 'admin-token.txt');
  const lines = [];
  const log = { info: (m) => lines.push(m), warn: (m) => lines.push(m) };
  assert.equal(ensureAdminToken(file, { envToken: 'fromenv', log }), 'fromenv');
  assert.ok(!fs.existsSync(file), 'env token does not create a file');
  const generated = ensureAdminToken(file, { envToken: '', log });
  assert.ok(generated.length >= 20);
  assert.equal(fs.readFileSync(file, 'utf8').trim(), generated);
  assert.ok(lines.some((l) => l.includes('admin-token.txt')), 'file name is logged');
  assert.ok(!lines.some((l) => l.includes(dir)), 'but not the full path (home folder)');
  assert.ok(!lines.some((l) => l.includes(generated)), 'value is never logged');
  assert.equal(ensureAdminToken(file, { envToken: '', log }), generated, 'existing file is reused');
});

test('HTTP API end to end', async () => {
  const now = { t: Date.now() };
  const games = makeGames(now, async () => ({ verdict: 'correct', matched: 'Kotlin', rarity: 2, source: 't' }));
  const { UnmatchedLog } = require('../src/unmatched');
  const judge = { mode: 'fake', backendHealthy: null, stats: {}, cache: new Map(), unmatched: new UnmatchedLog(null, { log: quiet }) };
  const config = { ...baseConfig, adminToken: 's3cret' };
  const server = createApp({ games, judge, questions: games.questions, config, log: quiet });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return [res.status, await res.json().catch(() => null), res.headers];
  };
  try {
    let [s, b] = await call('POST', '/api/game', { name: 'Ana' });
    assert.equal(s, 201);
    assert.deepEqual(b.state, { player: 0, bug: -5, turn: 0, status: 'playing' });
    const id = b.gameId;
    [s, b] = await call('GET', `/api/game/${id}/question`);
    assert.equal(s, 200);
    assert.ok(b.questionId && b.text && b.deadline);
    [s, b] = await call('POST', `/api/game/${id}/answer`, { questionId: b.questionId, answer: 'kotlin' });
    assert.equal(s, 200);
    assert.deepEqual(b, { verdict: 'correct', matched: 'Kotlin', rarity: 2, jetbrainsBonus: 0, playerMoved: 2, bugMoved: 2, funFact: null,
      state: { player: 2, bug: -3, turn: 1, status: 'playing' } });
    [s, b] = await call('GET', `/api/game/${id}`);
    assert.deepEqual(b.state, { player: 2, bug: -3, turn: 1, status: 'playing' });
    [s, b] = await call('GET', `/api/game/${id}/question`);
    [s, b] = await call('POST', `/api/game/${id}/answer`, { questionId: b.questionId, answer: '' });
    assert.equal(s, 200, 'empty answer is not a 400');
    [s, b] = await call('POST', '/api/game', { name: 'shithead' });
    assert.equal(s, 400);
    assert.equal(b.error, 'name_rejected');
    [s] = await call('GET', '/api/game/nope');
    assert.equal(s, 404);
    [s, b] = await call('GET', '/');
    assert.equal(s, 200, 'placeholder page when no web build exists');
    [s] = await call('GET', '/api/admin/unmatched');
    assert.equal(s, 401);
    [s] = await call('GET', '/api/admin/unmatched', null, { 'x-admin-token': 'wrong' });
    assert.equal(s, 401);
    [s] = await call('GET', '/api/admin/unmatched?token=s3cret');
    assert.equal(s, 401, 'token in the query string is no longer accepted');
    [s, b] = await call('GET', '/api/admin/unmatched', null, { 'x-admin-token': 's3cret' });
    assert.equal(s, 200);
    assert.deepEqual(b, { count: 0, entries: [] });
    config.adminToken = '';
    [s] = await call('GET', '/api/admin/unmatched', null, { 'x-admin-token': 's3cret' });
    assert.equal(s, 404, 'disabled without ADMIN_TOKEN');
  } finally {
    server.close();
  }
});

test('JetBrains answers move one extra step (up to 7) and every finished turn carries the fun fact', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ec-')), 'q.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, questions: [{
    id: 'jb-q', text: 'Name a code editor or IDE.', category: 'tools', reviewed: true,
    funFact: 'IntelliJ IDEA came out in January 2001.',
    answers: [
      { text: 'IntelliJ IDEA', aliases: ['intellij'], rarity: 3, jetbrains: true },
      { text: 'AppCode', aliases: [], rarity: 6, jetbrains: true },
      { text: 'Vim', aliases: [], rarity: 2 },
    ],
  }] }));
  const qs = new QuestionStore(file, { log: quiet });
  const judge = new AnswerJudge({ log: quiet });
  const q = qs.get('jb-q');
  assert.equal(q.funFact, 'IntelliJ IDEA came out in January 2001.');
  assert.equal((await judge.judge(q, 'intellij')).jetbrains, true);
  assert.equal((await judge.judge(q, 'vim')).jetbrains, false);

  const play = async (answer) => {
    const now = { t: 1_000_000 };
    const games = new GameManager({ questions: qs, judge, config: baseConfig, log: quiet, now: () => now.t });
    const g = games.create('Ana');
    const cur = games.question(g.id);
    return games.answer(g.id, cur.questionId, answer);
  };
  let res = await play('IntelliJ');
  assert.equal(res.rarity, 3);
  assert.equal(res.jetbrainsBonus, 1);
  assert.equal(res.playerMoved, 4);
  assert.equal(res.funFact, 'IntelliJ IDEA came out in January 2001.');
  res = await play('AppCode');
  assert.equal(res.playerMoved, 7, 'rarity 6 + 1 is not capped');
  res = await play('vim');
  assert.equal(res.jetbrainsBonus, 0);
  assert.equal(res.playerMoved, 2);
  assert.equal(res.funFact, 'IntelliJ IDEA came out in January 2001.');
});
