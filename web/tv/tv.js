/* Booth TV screen: QR code to join, live Top 10, and an endless demo chase on Kotlin Island.
 * QR address: ?url= override, else GET /api/info → joinUrl (refreshed every 60 s), else location.origin.
 * Board: polls GET /api/leaderboard every 3 s and redraws only when `version` changes; on errors it keeps the last
 * board and shows a small reconnecting dot. ?live=1 shows the "Running now" prototype.
 * ?mock=1 / ?mock=empty / ?mock=flaky fake both endpoints in the page (no server). ?api=http://host:port = other origin. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock'); // null = real server
  var BASE = (params.get('api') || '').replace(/\/$/, '');
  var SHOW_LIVE = params.get('live') === '1';
  var LS_URL = 'edgecase.tv.joinUrl';
  var $ = function (id) { return document.getElementById(id); };

  function store(key, val) {
    try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { /* private mode */ }
    return null;
  }

  function getJSON(path) {
    if (MOCK !== null) return mockGet(path);
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctrl && setTimeout(function () { ctrl.abort(); }, 5000);
    return fetch(BASE + path, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  // ---------- QR + join address ----------
  function drawQR(text) {
    var qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), q = 2; // quiet zone in modules (card padding adds the rest)
    var d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + q) + ',' + (r + q) + 'h1v1h-1z';
    var size = n + q * 2;
    $('qr').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="' + size + '" height="' + size + '" fill="#FFFFFF"/><path d="' + d + '" fill="#120B2E"/></svg>';
  }

  var isLocal = function (u) { return /^(https?:\/\/)?(localhost|127\.|\[::1\])/i.test(u); };
  var join = { list: [], target: '' };

  function showTarget(target) {
    var urlEl = $('url');
    if (target !== join.target) { drawQR(target); join.target = target; }
    urlEl.className = 'tv-url' + (join.list.length > 1 ? ' cycle' : '');
    urlEl.textContent = target.replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (isLocal(target)) {
      urlEl.className += ' warn';
      urlEl.textContent += ' — phones can’t open localhost: open this page via the LAN IP or add ?url=http://<LAN-IP>:8080';
    } else if (join.list.length > 1) {
      var hint = document.createElement('small');
      hint.textContent = 'address ' + (join.list.indexOf(target) + 1) + ' of ' + join.list.length + ' · click to switch';
      urlEl.appendChild(hint);
    }
  }

  function applyInfo(info) {
    var list = [];
    [info.joinUrl].concat(info.candidates || []).forEach(function (u) { if (u && list.indexOf(u) < 0) list.push(u); });
    if (!list.length) return;
    join.list = list;
    var saved = store(LS_URL);
    showTarget(list.indexOf(saved) >= 0 ? saved : list[0]);
  }

  // Every 60 s (the IP can change when Wi-Fi reconnects); every 5 s while /api/info has never answered.
  function refreshInfo() {
    getJSON('/api/info').then(function (info) { applyInfo(info); return 60e3; }, function () {
      if (!join.target) showTarget(location.origin + '/'); // fallback: as before round 2
      return join.list.length ? 60e3 : 5e3;
    }).then(function (wait) { setTimeout(refreshInfo, wait); });
  }

  $('url').addEventListener('click', function () {
    if (join.list.length < 2) return;
    var next = join.list[(join.list.indexOf(join.target) + 1) % join.list.length];
    store(LS_URL, next);
    showTarget(next);
  });

  if (params.get('url')) showTarget(params.get('url'));
  else if (MOCK === null && location.protocol.indexOf('http') !== 0) $('url').textContent = 'Add ?url=http://<server-ip>:8080 to show the QR code';
  else refreshInfo();

  // ---------- Top 10 ----------
  // The server's `version` restarts at 1 when the server restarts, so the key also covers the content.
  var lastKey = null;
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function drawBoard(b) {
    var rows = $('rows'), entries = (b.entries || []).slice(0, 10);
    rows.textContent = '';
    entries.forEach(function (e) {
      var won = e.status === 'won';
      var li = el('li', 'tv-row' + (won ? ' won' : ''));
      li.appendChild(el('b', 'rk', String(e.rank)));
      li.appendChild(el('span', 'nm', e.name)).title = e.name;
      li.appendChild(el('span', 'st', won ? '🏆 ' + plural(e.turns, 'turn', 'turns') : 'step ' + e.step));
      rows.appendChild(li);
    });
    $('empty').hidden = entries.length > 0;
    var t = b.totals || {};
    var foot = $('foot');
    foot.textContent = '';
    if (t.games) {
      foot.appendChild(el('b', '', String(t.games)));
      foot.appendChild(document.createTextNode(' ' + (t.games === 1 ? 'game' : 'games') + ' played · '));
      foot.appendChild(el('b', '', String(t.wins || 0)));
      foot.appendChild(document.createTextNode(' escaped the bug'));
    }
    if (SHOW_LIVE) drawLive(b.live || []);
  }

  function drawLive(live) {
    var ol = $('live-rows');
    ol.textContent = '';
    live.slice(0, 5).forEach(function (g) {
      var gap = g.player - g.bug;
      var li = el('li', gap <= 4 ? 'close' : '');
      li.appendChild(el('span', 'nm', g.name));
      var st = el('span', 'st', 'step ' + g.player + ' · ');
      st.appendChild(el('b', '', 'bug ' + gap + ' behind'));
      li.appendChild(st);
      ol.appendChild(li);
    });
    $('live').hidden = live.length === 0;
    $('steps').hidden = live.length > 0;
  }

  // Prize card from `rewards` (contract "Rewards"). Redrawn on every poll so "next in N min" counts down.
  function drawPrize(rw) {
    var box = $('prize');
    box.textContent = '';
    var rows = [];
    if (rw && rw.open !== false) {
      var p = rw.plushie;
      if (p && p.left > 0) {
        var note = plural(p.left, 'plushie', 'plushies') + ' left today';
        if (p.available > 0) note += ' · one is free now!';
        else if (p.nextUnlockAt) note += ' · next in ' + Math.max(1, Math.ceil((p.nextUnlockAt - Date.now()) / 60e3)) + ' min';
        rows.push({ img: '../assets/kodee/kodee-regular.svg', when: 'Win in ≤' + p.maxTurns + ' questions', what: 'Kodee plushie', note: note });
      }
      if (rw.pin && rw.pin.left > 0) rows.push({ icon: '📌', when: 'Win', what: 'JetBrains pin' });
      rows.push({ icon: '✨', when: 'Everyone', what: 'a sticker' });
    }
    box.hidden = !rows.length || !rw;
    box.parentNode.classList.toggle('has-prize', !box.hidden);
    if (box.hidden) return;
    box.appendChild(el('h3', '', 'Prizes'));
    rows.forEach(function (r) {
      var row = el('div', 'pz');
      var icon = el('span', 'pz-i', r.icon);
      if (r.img) { var img = document.createElement('img'); img.src = r.img; img.alt = ''; icon.appendChild(img); }
      row.appendChild(icon);
      var t = el('span', 'pz-t');
      t.appendChild(el('b', '', r.when));
      t.appendChild(document.createTextNode(' → ' + r.what));
      if (r.note) t.appendChild(el('small', '', r.note));
      row.appendChild(t);
      box.appendChild(row);
    });
  }

  function pollBoard() {
    getJSON('/api/leaderboard?limit=10').then(function (b) {
      $('dot').hidden = true;
      drawPrize(b.rewards);
      var key = b.version + '|' + JSON.stringify([b.entries, b.totals, b.live]);
      if (key !== lastKey) { lastKey = key; drawBoard(b); }
    }, function () {
      $('dot').hidden = false; // keep the last board on screen
    }).then(function () { setTimeout(pollBoard, 3000); });
  }
  drawBoard({ entries: [], totals: {} });
  pollBoard();

  // ---------- endless demo chase ----------
  var scene = new window.EdgeScene.Scene($('scene'), { minVw: 1400 });
  var st = { player: 1, bug: -3 };
  scene.place({ player: st.player, bug: st.bug, status: 'playing' });

  function rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function turn() {
    var tl = gsap.timeline({ delay: 2.6, onComplete: turn });
    if (st.player >= 26) {
      tl.add(scene.celebrate());
      tl.call(function () { st = { player: 1, bug: -3 }; scene.place({ player: 1, bug: -3, status: 'playing' }); }, null, '+=1.2');
      return;
    }
    var gap = st.player - st.bug;
    // Keep it tense but never catch him: leap more when the bug is close.
    var leap = gap <= 3 ? rand(3, 5) : rand(1, 3);
    var crawl = Math.min(rand(2, 3), st.player + leap - st.bug - 2);
    tl.add(scene.runKodee(leap));
    st.player += leap;
    if (crawl > 0) { st.bug += crawl; tl.add(scene.crawlBug(crawl, st.bug), '+=0.2'); }
    tl.add(scene.panTo(0.5));
    tl.call(function () { scene.setNervous(st.player - st.bug <= 4); });
  }
  turn();

  // ---------- fullscreen ----------
  // Browsers allow fullscreen only after a user gesture: the corner button, the F key or a double-click.
  // The button and the cursor hide after 3 s without mouse movement; the button stays hidden in fullscreen.
  var body = document.body;
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function toggleFullscreen() {
    try {
      var d = document.documentElement, p;
      if (fsElement()) p = (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        var req = d.requestFullscreen || d.webkitRequestFullscreen;
        if (!req) return;
        p = req.call(d);
      }
      if (p && p.catch) p.catch(function () { /* refused: stay windowed */ });
    } catch (e) { /* refused: stay windowed */ }
  }
  function syncFs() { body.classList.toggle('fs', !!fsElement()); }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) { document.addEventListener(ev, syncFs); });

  $('fs').addEventListener('click', toggleFullscreen);
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'f' || e.key === 'F') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFullscreen();
  });
  document.addEventListener('dblclick', function (e) {
    if (e.target.closest && e.target.closest('#fs, #url')) return; // the button and the address have their own clicks
    toggleFullscreen();
  });

  var idleTimer = 0;
  function wake() {
    body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { body.classList.add('idle'); }, 3000);
  }
  body.classList.add('idle'); // a TV usually has nobody at the mouse
  document.addEventListener('mousemove', wake);

  // TVs run for hours: reload every 30 minutes to shed any accumulated state. A reload would leave fullscreen,
  // so in fullscreen we skip it and try again later.
  function scheduleReload() {
    setTimeout(function () { if (fsElement()) scheduleReload(); else location.reload(); }, 30 * 60 * 1000);
  }
  scheduleReload();

  // ---------- mock (?mock=1 | empty | flaky): same shapes as the contract ----------
  var mock; // no initializer: mockGet can run before this line
  function mockGet(path) {
    if (!mock) mock = makeMock(MOCK);
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (MOCK === 'flaky' && ++mock.calls % 6 < 3) return reject(new Error('mock offline'));
        if (path.indexOf('/api/info') === 0) return resolve(mock.info);
        resolve(mock.board());
      }, 80);
    });
  }

  function makeMock(kind) {
    var names = ['Ana', 'Marko', 'Jelena', 'Priya', 'Tomasz', 'Maximilian-Alexander von Hohenzollern-Sigmaringen', 'Li Wei',
      'Sofía', 'Kwame', 'Olga', 'Dev', 'Noor', 'Hannes', 'Yuki', 'Bea', 'Ravi'];
    var results = [], live = [], version = 1, t0 = Date.now() - 3600e3, n = 0, nextPlushie = Date.now() + 14 * 60e3;
    function addResult() {
      var won = Math.random() < 0.3;
      results.push({ name: names[n++ % names.length] + (n > names.length ? ' ' + Math.ceil(n / names.length) : ''),
        status: won ? 'won' : 'eaten', step: won ? 30 : rand(3, 28), turns: rand(7, 16), finishedAt: t0 + n * 60e3 });
      version++;
    }
    if (kind !== 'empty') for (var i = 0; i < 12; i++) addResult();
    live = [{ name: 'Marko', player: 18, bug: 16, turn: 7 }, { name: 'Priya', player: 9, bug: 2, turn: 4 }];
    setInterval(function () {
      live.forEach(function (g) { g.turn++; g.player = Math.min(29, g.player + rand(0, 5)); g.bug = Math.min(g.player - 1, g.bug + 3); });
      if (kind !== 'empty' && Math.random() < 0.4) addResult();
      version++;
    }, 7000);
    return {
      calls: 0,
      info: { joinUrl: 'http://192.168.1.23:8080/', candidates: ['http://192.168.1.23:8080/', 'http://172.29.80.1:8080/', 'http://10.0.0.5:8080/'], source: 'lan' },
      board: function () {
        var sorted = results.slice().sort(function (a, b) {
          if ((a.status === 'won') !== (b.status === 'won')) return a.status === 'won' ? -1 : 1;
          if (a.status === 'won' && a.turns !== b.turns) return a.turns - b.turns;
          if (a.step !== b.step) return b.step - a.step;
          return a.finishedAt - b.finishedAt;
        });
        return {
          version: version, boardStartedAt: t0,
          totals: { games: results.length, wins: results.filter(function (r) { return r.status === 'won'; }).length, playing: live.length },
          entries: sorted.slice(0, 10).map(function (r, i) { return { rank: i + 1, name: r.name, status: r.status, step: r.step, turns: r.turns, finishedAt: r.finishedAt }; }),
          live: live.map(function (g) { return { name: g.name, player: g.player, bug: g.bug, turn: g.turn }; }),
          rewards: { open: true, plushie: { left: 7, available: 0, nextUnlockAt: nextPlushie, maxTurns: 7 },
            pin: { left: 81, available: 3, nextUnlockAt: Date.now() + 4 * 60e3 } }
        };
      }
    };
  }
})();
