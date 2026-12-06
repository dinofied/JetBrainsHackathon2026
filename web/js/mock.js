/* Edge Case — in-browser mock of the HTTP API in COORDINATION.md ("HTTP API").
 * Same request/response shapes as the real server, so api.js can swap it in with ?mock=1.
 * Rules mirrored from COORDINATION.md "Turn resolution order". Answer checking is a plain
 * normalized/alias match against a tiny sample question list (the real server uses Mellum). */
(function () {
  'use strict';

  var START_PLAYER = 0, START_BUG = -5, GOAL = 23, ANSWER_MS = 30000;

  var QUESTIONS = [
    { id: 'm-gc', text: 'Name a programming language with garbage collection.', jetbrainsAnswers: ['Kotlin'],
      funFact: 'Kotlin is named after Kotlin Island near St. Petersburg.', answers: [
      ['Java', 1], ['Python', 1], ['JavaScript', 1, 'js'], ['C#', 2, 'csharp', 'c sharp'], ['Go', 2, 'golang'],
      ['Kotlin', 2, 'kt'], ['Ruby', 3], ['Scala', 4], ['Haskell', 4], ['OCaml', 5, 'caml'], ['Erlang', 5], ['Nim', 6]] },
    { id: 'm-http', text: 'Name an HTTP status code.', answers: [
      ['404', 1], ['200', 1], ['500', 1], ['403', 2], ['301', 2], ['401', 2], ['302', 3], ['201', 3],
      ['204', 4], ['418', 5], ['429', 4], ['503', 3], ['451', 6], ['307', 5]] },
    { id: 'm-linux', text: 'Name a Linux command.', answers: [
      ['ls', 1], ['cd', 1], ['grep', 2], ['cat', 2], ['sudo', 2], ['chmod', 3], ['awk', 4], ['sed', 4],
      ['top', 3], ['tee', 5], ['nohup', 5], ['strace', 6], ['xargs', 5]] },
    { id: 'm-ide', text: 'Name a JetBrains IDE.', jetbrains: true,
      funFact: 'Press Shift twice in any JetBrains IDE to open Search Everywhere.', answers: [
      ['IntelliJ IDEA', 1, 'intellij', 'idea'], ['PyCharm', 1], ['WebStorm', 2], ['CLion', 3], ['GoLand', 3],
      ['Rider', 3], ['PhpStorm', 3], ['DataGrip', 4], ['RubyMine', 4], ['RustRover', 5], ['Aqua', 6], ['Fleet', 5]] },
    { id: 'm-sort', text: 'Name a sorting algorithm.', answers: [
      ['Bubble sort', 1, 'bubble'], ['Quicksort', 1, 'quick sort', 'quick'], ['Merge sort', 1, 'merge', 'mergesort'],
      ['Insertion sort', 2, 'insertion'], ['Heap sort', 3, 'heapsort', 'heap'], ['Selection sort', 2, 'selection'],
      ['Radix sort', 4, 'radix'], ['Counting sort', 4, 'counting'], ['Timsort', 5, 'tim sort'], ['Shell sort', 5, 'shellsort'],
      ['Bogosort', 5, 'bogo sort'], ['Smoothsort', 6], ['Bitonic sort', 6, 'bitonic']] },
    { id: 'm-git', text: 'Name a git subcommand.', answers: [
      ['commit', 1], ['push', 1], ['pull', 1], ['clone', 2], ['merge', 2], ['rebase', 3], ['stash', 3],
      ['cherry-pick', 4, 'cherry pick'], ['bisect', 5], ['reflog', 5], ['worktree', 6], ['blame', 4]] },
    { id: 'm-db', text: 'Name a database.', answers: [
      ['MySQL', 1], ['PostgreSQL', 1, 'postgres'], ['MongoDB', 1, 'mongo'], ['SQLite', 2], ['Redis', 2],
      ['Oracle', 2], ['Cassandra', 4], ['Neo4j', 4], ['MariaDB', 3], ['CockroachDB', 5], ['DuckDB', 5], ['FoundationDB', 6]] },
    { id: 'm-port', text: 'Name a well-known network port number.', answers: [
      ['80', 1], ['443', 1], ['22', 2], ['8080', 2], ['21', 3], ['25', 3], ['3306', 4], ['5432', 4],
      ['53', 4], ['6379', 5], ['3389', 5], ['179', 6]] }
  ];
  // Only for local testing: a word that the mock "rejects", so the rejected path can be exercised.
  var BLOCKED = ['badword'];
  // Only for local testing: a name that is always "taken by another player", so name_taken can be exercised.
  var TAKEN = ['alex'];
  var PLAYER_ID = /^[A-Za-z0-9_-]{16,64}$/;

  // Persist across page reloads so the refresh/reconnect path can be tested against the mock.
  var games = {};
  try { games = JSON.parse(localStorage.getItem("edgecase.mockGames") || "{}"); } catch (e) { games = {}; }
  function save() { try { localStorage.setItem("edgecase.mockGames", JSON.stringify(games)); } catch (e) {} }

  // The mock's "server clock". ?skew=30 runs it 30 s ahead of the phone (a phone clock that is behind),
  // so the serverNow sync can be tested without a second machine.
  var SKEW = (parseFloat(new URLSearchParams(location.search).get("skew")) || 0) * 1000;
  function now() { return Date.now() + SKEW; }

  function norm(s) { return String(s || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, ''); }
  function bugStepFor(turn) { return turn <= 5 ? 2 : turn <= 10 ? 3 : 4; } // 2 for turns 1–5, 3 for 6–10, then 4
  function uid() { return Math.random().toString(36).slice(2, 10); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function latency() { return wait(75 + Math.random() * 225); } // each way

  function err(status, code, state, extra) {
    // Same shape as the real server: status + {"error": code, state?, ...extra}
    var e = new Error(code); e.status = status; e.data = { error: code }; if (state) e.data.state = clone(state);
    if (extra) for (var k in extra) e.data[k] = extra[k];
    return e;
  }

  // Board as in COORDINATION.md "Ranking": best finished run per player, winners first (fewer turns, then faster), then the rest (more turns, then higher step).
  function board() {
    var best = {};
    Object.keys(games).forEach(function (id) {
      var g = games[id], s = g.state;
      if (s.status === 'playing') return;
      var r = { playerId: g.playerId || id, won: s.status === 'won', turns: s.turn, step: Math.min(GOAL, s.player), at: g.finishedAt || 0, ms: (g.finishedAt || 0) - (g.createdAt || 0) };
      var b = best[r.playerId];
      if (!b || better(r, b)) best[r.playerId] = r;
    });
    return Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return better(a, b) ? -1 : 1; });
  }
  function better(a, b) {
    if (a.won !== b.won) return a.won;
    if (a.turns !== b.turns) return a.won ? a.turns < b.turns : a.turns > b.turns;
    if (a.won && a.ms !== b.ms) return a.ms < b.ms;
    if (!a.won && a.step !== b.step) return a.step > b.step;
    return a.at < b.at;
  }

  function nextQuestion(g) {
    var pool = QUESTIONS.filter(function (q) { return g.used.indexOf(q.id) < 0; });
    if (!pool.length) { g.used = []; pool = QUESTIONS.slice(); } // mock only: tiny list, so recycle
    var q = pool[Math.floor(Math.random() * pool.length)];
    g.used.push(q.id);
    g.current = { questionId: q.id + '-' + g.state.turn, q: q, deadline: now() + ANSWER_MS };
    return g.current;
  }

  function judge(q, answer) {
    var n = norm(answer);
    if (!n) return { verdict: 'incorrect' };
    if (BLOCKED.some(function (b) { return n.indexOf(b) >= 0; })) return { verdict: 'rejected' };
    for (var i = 0; i < q.answers.length; i++) {
      var a = q.answers[i];
      var names = [a[0]].concat(a.slice(2)).map(norm);
      if (names.indexOf(n) >= 0) {
        var jb = q.jetbrains || (q.jetbrainsAnswers || []).indexOf(a[0]) >= 0;
        return { verdict: 'correct', matched: a[0], rarity: a[1], jetbrainsBonus: jb ? 1 : 0 };
      }
    }
    return { verdict: 'incorrect' };
  }

  var routes = {
    createGame: function (body) {
      var name = String((body && body.name) || '').trim();
      if (!name) throw err(400, 'name_required');
      if (BLOCKED.some(function (b) { return norm(name).indexOf(b) >= 0; })) throw err(400, 'name_rejected');
      var playerId = PLAYER_ID.test(body.playerId || '') ? body.playerId : uid() + uid() + uid();
      var taken = TAKEN.indexOf(norm(name)) >= 0 || Object.keys(games).some(function (k) {
        return norm(games[k].name) === norm(name) && games[k].playerId !== playerId;
      });
      if (taken) throw err(409, 'name_taken', null, { name: name });
      var id = uid();
      games[id] = { name: name, playerId: playerId, used: [], current: null, createdAt: now(),
        state: { player: START_PLAYER, bug: START_BUG, turn: 0, status: 'playing' } };
      return { gameId: id, playerId: playerId, state: clone(games[id].state) };
    },
    getGame: function (id) {
      var g = games[id]; if (!g) throw err(404, 'game_not_found');
      var out = { state: clone(g.state), name: g.name, lastResult: g.lastResult || null };
      if (g.state.status !== 'playing') {
        var pid = g.playerId || id, rank = null;
        board().forEach(function (r, i) { if (r.playerId === pid) rank = i + 1; });
        out.rank = rank;
      }
      if (g.current && g.state.status === "playing") out.question = { questionId: g.current.questionId, text: g.current.q.text, deadline: g.current.deadline, serverNow: now() };
      return out;
    },
    getQuestion: function (id) {
      var g = games[id]; if (!g) throw err(404, 'game_not_found');
      if (g.state.status !== 'playing') throw err(409, 'game_over', g.state);
      var c = g.current || nextQuestion(g); // same question until answered (refresh-safe)
      return { questionId: c.questionId, text: c.q.text, deadline: c.deadline, serverNow: now() };
    },
    abandon: function (id) {
      var g = games[id];
      if (!g || g.state.status !== 'playing') return { abandoned: false };
      delete games[id];
      return { abandoned: true };
    },
    answer: function (id, body, skip) {
      var g = games[id]; if (!g) throw err(404, 'game_not_found');
      if (g.state.status !== 'playing') throw err(409, 'game_over', g.state);
      var c = g.current;
      if (!c || !body || body.questionId !== c.questionId) throw err(409, 'stale_question', g.state);
      var r = now() > c.deadline + 500 /* grace for network */ ? { verdict: 'timeout' } : skip ? { verdict: 'skipped' } : judge(c.q, body.answer);
      var s = g.state;
      if (r.verdict !== 'correct' && r.verdict !== 'timeout' && r.verdict !== 'skipped') {
        // Same rule as the server: before the deadline a wrong answer means "try again"; after it, a timeout.
        if (now() < c.deadline) {
          return { verdict: r.verdict, matched: null, rarity: 0, playerMoved: 0, bugMoved: 0,
            retry: true, deadline: c.deadline, serverNow: now(), state: clone(s) };
        }
        r = { verdict: 'timeout' };
      }
      var bonus = r.verdict === 'correct' ? (r.jetbrainsBonus || 0) : 0;
      var playerMoved = r.verdict === 'correct' ? r.rarity + bonus : 0;
      var bugMoved = 0;
      s.player += playerMoved;
      if (s.player >= GOAL) { s.status = 'won'; }
      else {
        bugMoved = bugStepFor(s.turn + 1); // turn = turns completed (0 at start)
        s.bug += bugMoved;
        if (s.bug >= s.player) s.status = 'eaten';
      }
      s.turn += 1;
      g.current = null;
      if (s.status !== 'playing') g.finishedAt = now();
      g.lastResult = {
        verdict: r.verdict, matched: r.verdict === "correct" ? r.matched : null, rarity: r.verdict === "correct" ? r.rarity : 0,
        jetbrainsBonus: bonus, playerMoved: playerMoved, bugMoved: bugMoved, funFact: c.q.funFact || null, state: clone(s)
      };
      return clone(g.lastResult);
    }
  };

  /** Route a contract call: (method, path, body) -> Promise<json>. */
  function request(method, path, body) {
    var out;
    return latency().then(function () {
      try { out = route(method, path, body); } finally { save(); }
      return latency();
    }).then(function () { return out; });
  }

  function route(method, path, body) {
    {
      var m;
      if (method === 'POST' && path === '/api/game') return routes.createGame(body);
      if (method === 'GET' && (m = path.match(/^\/api\/game\/([^/]+)\/question$/))) return routes.getQuestion(m[1]);
      if (method === 'POST' && (m = path.match(/^\/api\/game\/([^/]+)\/answer$/))) return routes.answer(m[1], body);
      if (method === 'POST' && (m = path.match(/^\/api\/game\/([^/]+)\/skip$/))) return routes.answer(m[1], body, true);
      if (method === 'POST' && (m = path.match(/^\/api\/game\/([^/]+)\/abandon$/))) return routes.abandon(m[1]);
      if (method === 'GET' && (m = path.match(/^\/api\/game\/([^/]+)$/))) return routes.getGame(m[1]);
      throw err(404, 'not found');
    }
  }

  // Console helper: what a server restart does to open turns (COORDINATION.md "Restart rules"): the old
  // deadline stays, or now + 10 s if it already passed.
  function restart() {
    Object.keys(games).forEach(function (k) {
      var c = games[k].current;
      if (c && c.deadline <= now()) c.deadline = now() + 10000;
    });
    save();
  }

  window.EdgeMock = { request: request, restart: restart, _games: games, _questions: QUESTIONS };
})();
