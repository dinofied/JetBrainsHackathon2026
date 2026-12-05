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

  function http(method, path, body, attempt) {
    attempt = attempt || 0;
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
          // Rate-limited or busy: honour Retry-After (seconds, default 2), then retry.
          var ra = parseFloat(res.headers.get('Retry-After'));
          var ms = Math.min(10, isFinite(ra) && ra >= 0 ? ra : 2) * 1000;
          if (window.EdgeApi.onBusy) window.EdgeApi.onBusy();
          return wait(ms).then(function () { return http(method, path, body, attempt + 1); });
        }
        if (!res.ok) {
          var e = new Error((data && (data.error || data.message)) || res.statusText || 'Request failed');
          e.status = res.status; e.data = data; throw e;
        }
        return data;
      });
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  // Server clock offset: deadlines are server epoch ms; phones' clocks can be off.
  // Estimated from the HTTP Date header would need CORS exposure, so we estimate from the
  // first question: assume the deadline was set ~30s before we received it.
  var clockOffset = 0; // serverNow - clientNow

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
    /** Call with a freshly received question; returns ms left on the client's clock. */
    syncDeadline: function (deadline, fresh) {
      if (fresh) {
        var leftIfSynced = deadline - Date.now();
        // A fresh question should have ~30s. If the phone clock is way off, correct for it.
        if (leftIfSynced > 31000 || leftIfSynced < 25000) clockOffset = deadline - 30000 - Date.now();
        else clockOffset = 0;
      }
      return deadline - (Date.now() + clockOffset);
    },
    serverNow: function () { return Date.now() + clockOffset; }
  };
})();
