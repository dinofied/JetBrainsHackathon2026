/* Edge Case — thin client for the HTTP API in COORDINATION.md.
 * Real server by default (same origin, base path /api). Add ?mock=1 to the URL to use the
 * in-browser mock (js/mock.js). Opening index.html from file:// also uses the mock.
 * Optional ?api=http://host:port points at a server on another origin (needs CORS there). */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var useMock = params.has('mock') ? params.get('mock') !== '0' : location.protocol === 'file:';
  var base = (params.get('api') || '').replace(/\/$/, '');
  var TIMEOUT_MS = 15000;
  var MAX_BUSY_RETRIES = 3;

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function http(method, path, body) {
    var sent = Date.now();
    return send(method, path, body, 0).then(function (data) {
      var q = data && data.question;
      var serverNow = data && typeof data.serverNow === 'number' ? data.serverNow : q && typeof q.serverNow === 'number' ? q.serverNow : null;
      // The server stamped serverNow somewhere between our send and receive: assume the middle.
      if (serverNow !== null) { clockOffset = serverNow - (sent + Date.now()) / 2; synced = true; }
      return data;
    });
  }

  function send(method, path, body, attempt) {
    if (useMock) return window.EdgeMock.request(method, path, body ? JSON.parse(JSON.stringify(body)) : undefined);
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctrl && setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    return fetch(base + path, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
      cache: 'no-store'
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { /* non-JSON error page */ }
        if ((res.status === 429 || res.status === 503) && attempt < MAX_BUSY_RETRIES) {
          // Rate-limited or busy: honour Retry-After (seconds, default 2, max 10), then retry.
          var ra = parseFloat(res.headers.get('Retry-After'));
          var ms = Math.min(10, isFinite(ra) && ra >= 0 ? ra : 2) * 1000;
          if (window.EdgeApi.onBusy) window.EdgeApi.onBusy();
          return wait(ms).then(function () { return send(method, path, body, attempt + 1); });
        }
        if (!res.ok) {
          var e = new Error((data && (data.error || data.message)) || res.statusText || 'Request failed');
          e.status = res.status; e.data = data; throw e;
        }
        return data;
      });
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  // Server clock offset: deadlines are server epoch ms and phone clocks can be off by many seconds.
  // Set from serverNow on every response that has it (question, GET /api/game/:id question, retry),
  // so it is also right straight after a page refresh. See COORDINATION.md "Server clock".
  var clockOffset = 0; // serverNow - clientNow
  var synced = false;  // true once a response carried serverNow

  window.EdgeApi = {
    isMock: useMock,
    createGame: function (name, playerId) {
      var body = { name: name };
      if (playerId) body.playerId = playerId;
      return http('POST', '/api/game', body);
    },
    getGame: function (id) { return http('GET', '/api/game/' + encodeURIComponent(id)); },
    getQuestion: function (id) { return http('GET', '/api/game/' + encodeURIComponent(id) + '/question'); },
    answer: function (id, questionId, answer) {
      return http('POST', '/api/game/' + encodeURIComponent(id) + '/answer', { questionId: questionId, answer: answer });
    },
    skip: function (id, questionId) {
      return http('POST', '/api/game/' + encodeURIComponent(id) + '/skip', { questionId: questionId });
    },
    abandon: function (id) { return http('POST', '/api/game/' + encodeURIComponent(id) + '/abandon', {}); },
    /** Call with a received question; returns ms left on the client's clock. */
    syncDeadline: function (deadline, fresh) {
      // Fallback for an older server without serverNow: a fresh question should have ~30 s.
      if (fresh && !synced) {
        var leftIfSynced = deadline - Date.now();
        clockOffset = leftIfSynced > 31000 || leftIfSynced < 25000 ? deadline - 30000 - Date.now() : 0;
      }
      return deadline - (Date.now() + clockOffset);
    },
    serverNow: function () { return Date.now() + clockOffset; }
  };
})();
