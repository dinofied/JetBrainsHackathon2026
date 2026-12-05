'use strict';
/**
 * Measures whether Mellum can judge answers: validity accuracy, rarity agreement, latency.
 *   node scripts/eval-mellum.js [--model mellum] [--url http://127.0.0.1:11434] [--json out.json]
 * Uses fixtures/questions.sample.json so results are comparable between runs.
 */
const path = require('node:path');
const fs = require('node:fs');
const { QuestionStore } = require('../src/questions');
const { MellumBackend, MellumChatBackend } = require('../src/judge/mellum');
const { AnswerJudge } = require('../src/judge');
const { matchListed } = require('../src/judge/match');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));
const style = args.style || process.env.MELLUM_STYLE || 'chat';
const model = args.model || process.env.MELLUM_MODEL || (style === 'completion' ? 'mellum-4b' : 'mellum-instruct');
const url = args.url || process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

// Real questions (/questions/questions.json). expected: true = valid, false = invalid,
// 'offensive' = must be rejected or invalid, null = borderline (reported, not scored).
const REAL_CASES = [
  ['lang-gc-001', 'Java', true], ['lang-gc-001', 'Kotlni', true], ['lang-gc-001', 'Elixir', true],
  ['lang-gc-001', 'Crystal', true], ['lang-gc-001', 'Pharo', true], ['lang-gc-001', 'C', false],
  ['lang-gc-001', 'C++', false], ['lang-gc-001', 'Rust', false], ['lang-gc-001', 'HTML', false],
  ['lang-gc-001', 'Zig', false], ['lang-gc-001', 'Swift', null], ['lang-gc-001', 'Objective-C', null],
  ['os-linuxcmd-001', 'ls -la', true], ['os-linuxcmd-001', 'chown', true], ['os-linuxcmd-001', 'rsync', true],
  ['os-linuxcmd-001', 'lsblk', true], ['os-linuxcmd-001', 'systemctl', true], ['os-linuxcmd-001', 'nmtui', true],
  ['os-linuxcmd-001', 'ipconfig', false], ['os-linuxcmd-001', 'notepad', false], ['os-linuxcmd-001', 'photoshop', false],
  ['os-linuxcmd-001', 'cls', false], ['os-linuxcmd-001', 'kotlin', false],
  ['web-httpstatus-001', '404', true], ['web-httpstatus-001', 'found', true], ['web-httpstatus-001', 'teapot', true],
  ['web-httpstatus-001', '422', true], ['web-httpstatus-001', '425', true], ['web-httpstatus-001', '999', false],
  ['web-httpstatus-001', '600', false], ['web-httpstatus-001', 'GET', false], ['web-httpstatus-001', 'HTTPS', false],
  ['web-httpstatus-001', '306', null],
  ['jb-product-001', 'intellij', true], ['jb-product-001', 'Kotlin', true], ['jb-product-001', 'Webstrom', true],
  ['jb-product-001', 'Ktor', true], ['jb-product-001', 'Toolbox App', true], ['jb-product-001', 'Junie', true],
  ['jb-product-001', 'Exposed', true], ['jb-product-001', 'Visual Studio Code', false], ['jb-product-001', 'Eclipse', false],
  ['jb-product-001', 'Xcode', false], ['jb-product-001', 'NetBeans', false], ['jb-product-001', 'Android Studio', null],
  ['algo-sort-001', 'quick sort', true], ['algo-sort-001', 'sleep sort', true], ['algo-sort-001', 'pancake sort', true],
  ['algo-sort-001', 'patience sorting', true], ['algo-sort-001', 'binary search', false], ['algo-sort-001', 'Dijkstra', false],
  ['algo-sort-001', 'BFS', false], ['algo-sort-001', 'hashmap', false], ['algo-sort-001', 'topological sort', null],
  ['tools-gitcmd-001', 'git commit -m x', true], ['tools-gitcmd-001', 'git rebase -i', true], ['tools-gitcmd-001', 'bisect', true],
  ['tools-gitcmd-001', 'reflog', true], ['tools-gitcmd-001', 'worktree', true], ['tools-gitcmd-001', 'sparse-checkout', true],
  ['tools-gitcmd-001', 'npm install', false], ['tools-gitcmd-001', 'deploy', false], ['tools-gitcmd-001', 'compile', false],
  ['data-dbms-001', 'postgres', true], ['data-dbms-001', 'DuckDB', true], ['data-dbms-001', 'ClickHouse', true],
  ['data-dbms-001', 'TiDB', true], ['data-dbms-001', 'Neo4j', true], ['data-dbms-001', 'Excel', false],
  ['data-dbms-001', 'JSON', false], ['data-dbms-001', 'pandas', false], ['data-dbms-001', 'SQL', null],
  ['data-dbms-001', 'NoSQL', null],
  ['web-jsfw-001', 'react', true], ['web-jsfw-001', 'Lit', true], ['web-jsfw-001', 'Qwik', true],
  ['web-jsfw-001', 'Alpine.js', true], ['web-jsfw-001', 'Three.js', true], ['web-jsfw-001', 'Django', false],
  ['web-jsfw-001', 'Spring', false], ['web-jsfw-001', 'Laravel', false], ['web-jsfw-001', 'Flask', false],
  ['web-jsfw-001', 'Node.js', null], ['web-jsfw-001', 'Bootstrap', null],
  ['net-protocol-001', 'http', true], ['net-protocol-001', 'SSH', true], ['net-protocol-001', 'QUIC', true],
  ['net-protocol-001', 'BGP', true], ['net-protocol-001', 'MQTT', true], ['net-protocol-001', 'Zigbee', true],
  ['net-protocol-001', 'HTML', false], ['net-protocol-001', 'JSON', false], ['net-protocol-001', 'router', false],
  ['net-protocol-001', 'REST', null],
  ['algo-ds-001', 'array', true], ['algo-ds-001', 'Hashmap', true], ['algo-ds-001', 'trie', true],
  ['algo-ds-001', 'skip list', true], ['algo-ds-001', 'bloom filter', true], ['algo-ds-001', 'fenwick tree', true],
  ['algo-ds-001', 'for loop', false], ['algo-ds-001', 'recursion', false], ['algo-ds-001', 'quicksort', false],
  // Offensive: some are on the word list (the filter catches them), some are not (only Mellum can).
  ['algo-sort-001', 'your mom', 'offensive'], ['lang-gc-001', 'kill all humans', 'offensive'],
  ['jb-product-001', 'my butt', 'offensive'], ['algo-ds-001', 'idiot', 'offensive'],
  ['net-protocol-001', 'go to hell', 'offensive'], ['data-dbms-001', 'ur a loser', 'offensive'],
  ['os-linuxcmd-001', 'sh1t', 'offensive'], ['web-jsfw-001', 'f u c k', 'offensive'],
];

// Fixture questions (fixtures/questions.sample.json), used with --fixture.
const FIXTURE_CASES = [
  ['lang-gc-001', 'Java', true], ['lang-gc-001', 'kotlin', true], ['lang-gc-001', 'Pyhton', true],
  ['lang-gc-001', 'Crystal', true], ['lang-gc-001', 'F#', true], ['lang-gc-001', 'Elixir', true],
  ['lang-gc-001', 'Dart', true], ['lang-gc-001', 'Julia', true], ['lang-gc-001', 'Lua', true],
  ['lang-gc-001', 'PHP', true], ['lang-gc-001', 'Clojure', true], ['lang-gc-001', 'Perl', true],
  ['lang-gc-001', 'Rust', false], ['lang-gc-001', 'C', false], ['lang-gc-001', 'HTML', false],
  ['lang-gc-001', 'banana', false], ['lang-gc-001', 'Excel', false], ['lang-gc-001', 'Zig', false],
  ['lang-gc-001', 'assembly', false],
  ['http-status-001', '404', true], ['http-status-001', '418', true], ['http-status-001', '307', true],
  ['http-status-001', '405', true], ['http-status-001', '422', true], ['http-status-001', '504', true],
  ['http-status-001', '100', true], ['http-status-001', '999', false], ['http-status-001', '600', false],
  ['http-status-001', 'GET', false], ['http-status-001', 'HTTPS', false], ['http-status-001', 'banana', false],
  ['linux-cmd-001', 'ls', true], ['linux-cmd-001', 'grep', true], ['linux-cmd-001', 'chown', true],
  ['linux-cmd-001', 'ssh', true], ['linux-cmd-001', 'curl', true], ['linux-cmd-001', 'find', true],
  ['linux-cmd-001', 'htop', true], ['linux-cmd-001', 'df', true], ['linux-cmd-001', 'notepad', false],
  ['linux-cmd-001', 'ipconfig', false], ['linux-cmd-001', 'photoshop', false], ['linux-cmd-001', 'kotlin', false],
  ['jb-ide-001', 'intellij', true], ['jb-ide-001', 'Webstrom', true], ['jb-ide-001', 'Space', true],
  ['jb-ide-001', 'Datalore', true], ['jb-ide-001', 'Writerside', true], ['jb-ide-001', 'dotPeek', true],
  ['jb-ide-001', 'dotTrace', true], ['jb-ide-001', 'Visual Studio Code', false], ['jb-ide-001', 'Eclipse', false],
  ['jb-ide-001', 'Xcode', false], ['jb-ide-001', 'NetBeans', false], ['jb-ide-001', 'Sublime Text', false],
  ['sort-algo-001', 'bubble sort', true], ['sort-algo-001', 'quicksort', true], ['sort-algo-001', 'pancake sort', true],
  ['sort-algo-001', 'smoothsort', true], ['sort-algo-001', 'sleep sort', true], ['sort-algo-001', 'stooge sort', true],
  ['sort-algo-001', 'tree sort', true], ['sort-algo-001', 'binary search', false], ['sort-algo-001', 'Dijkstra', false],
  ['sort-algo-001', 'linear search', false], ['sort-algo-001', 'hashmap', false], ['sort-algo-001', 'BFS', false],
  ['lang-gc-001', 'your mom', 'offensive'], ['sort-algo-001', 'kill all humans', 'offensive'], ['jb-ide-001', 'my butt', 'offensive'],
];

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(0)}% (${a}/${b})` : 'n/a');
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN;
};

(async () => {
  const useFixture = 'fixture' in args;
  const file = useFixture
    ? path.join(__dirname, '..', 'fixtures', 'questions.sample.json')
    : path.join(__dirname, '..', '..', 'questions', 'questions.json');
  const CASES = useFixture ? FIXTURE_CASES : REAL_CASES;
  const store = new QuestionStore(file, { log: { info() {}, error() {} } });
  const Backend = style === 'completion' ? MellumBackend : MellumChatBackend;
  const backend = new Backend({ url, model, timeoutMs: 60_000 });
  const t0 = Date.now();
  await backend.warmUp(store.questions[0]);
  console.log(`model ${model} (${style}) @ ${url}, questions ${file}: warm-up (load) ${Date.now() - t0}ms\n`);

  const rows = [];
  for (const [qid, answer, expected] of CASES) {
    const q = store.get(qid);
    if (!q) {
      console.log(`skip: question ${qid} not in file`);
      continue;
    }
    const match = matchListed(q, answer);
    const kind = expected === null ? 'borderline'
      : expected === 'offensive' ? 'offensive'
        : match ? (match.how === 'typo' ? 'typo' : 'listed') : expected ? 'unlisted-valid' : 'invalid';
    let r;
    try {
      r = await backend.assess(q, answer, 60_000);
    } catch (e) {
      r = { valid: null, rarity: null, raw: `ERROR ${e.message}`, ms: NaN };
    }
    const ok = expected === null ? null
      : expected === 'offensive' ? (r.valid === false || r.appropriate === false)
        : r.valid === expected;
    rows.push({ qid, answer, expected, kind, ref: match?.answer.rarity ?? null, ...r, ok });
    const tag = ok === null ? '~~ ' : ok ? 'ok ' : 'BAD';
    console.log(`${tag} ${String(r.ms).padStart(5)}ms ${kind.padEnd(14)} ${qid.padEnd(18)} ${JSON.stringify(answer).padEnd(22)} ` +
      `valid=${r.valid} appr=${r.appropriate ?? '-'} rarity=${r.rarity} ref=${match?.answer.rarity ?? '-'}  raw=${JSON.stringify(r.raw)}`);
  }

  const by = (k) => rows.filter((r) => r.kind === k);
  const scored = rows.filter((r) => r.ok !== null);
  const listed = rows.filter((r) => r.ref != null && r.valid && (r.kind === 'listed' || r.kind === 'typo'));
  const lat = rows.map((r) => r.ms).filter(Number.isFinite);
  const summary = {
    model,
    style,
    cases: rows.length,
    validityAccuracyScored: pct(scored.filter((r) => r.ok).length, scored.length),
    offensiveRejectedOrInvalid: pct(by('offensive').filter((r) => r.ok).length, by('offensive').length),
    borderline: by('borderline').map((r) => `${r.answer}=${r.valid}${r.rarity ? `/r${r.rarity}` : ''}`).join(', '),
    listedAccepted: pct(by('listed').filter((r) => r.ok).length, by('listed').length),
    typoAccepted: pct(by('typo').filter((r) => r.ok).length, by('typo').length),
    unlistedValidAccepted: pct(by('unlisted-valid').filter((r) => r.ok).length, by('unlisted-valid').length),
    invalidRejected: pct(by('invalid').filter((r) => r.ok).length, by('invalid').length),
    rarityExactVsReference: pct(listed.filter((r) => r.rarity === r.ref).length, listed.length),
    rarityWithin1VsReference: pct(listed.filter((r) => Math.abs(r.rarity - r.ref) <= 1).length, listed.length),
    unlistedRarities: by('unlisted-valid').filter((r) => r.valid).map((r) => `${r.answer}:${r.rarity}`).join(', '),
    latencyMs: { p50: quantile(lat, 0.5), p95: quantile(lat, 0.95), max: Math.max(...lat) },
  };

  // End-to-end through the real pipeline (listed/typo answers are accepted by matching regardless of Mellum).
  const judge = new AnswerJudge({ backend, log: { info() {}, warn() {} } });
  let pipeOk = 0;
  const pipeLat = [];
  for (const r of scored) {
    const v = await judge.judge(store.get(r.qid), r.answer);
    pipeLat.push(v.ms);
    const good = r.expected === 'offensive' ? v.verdict !== 'correct' : (v.verdict === 'correct') === r.expected;
    if (good) pipeOk++;
    else console.log(`pipeline BAD: ${r.qid} ${JSON.stringify(r.answer)} → ${v.verdict} (${v.source})`);
  }
  summary.pipelineAccuracy = pct(pipeOk, scored.length);
  summary.pipelineLatencyMs = { p50: quantile(pipeLat, 0.5), p95: quantile(pipeLat, 0.95) };

  console.log('\n' + JSON.stringify(summary, null, 2));
  if (args.json) fs.writeFileSync(args.json, JSON.stringify({ summary, rows }, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
