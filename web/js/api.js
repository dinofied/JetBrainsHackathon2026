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
    var t0 = Date.now();
    var timer = ctrl && setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    return fetch(base + path, {
      method: method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined,
      cache: 'no-store'
    }).then(function (res) {
      sampleClock(res.headers.get('Date'), t0, Date.now());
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

  // Server clock offset (serverNow - clientNow). Deadlines are server epoch ms and phone clocks can be off,
  // so we measure the offset from the HTTP Date header of every response (same origin, 1 s resolution): the
  // server's clock read D..D+1000 somewhere between sending (t0) and receiving (t1), so the offset lies in
  // [D - t1, D + 1000 - t0]. Intersecting those bounds over several responses narrows it to well under a second.
  // It is measured, never guessed from "a question has 30 s left", so a reload or a slow or retried request
  // can't hand the player a fresh countdown.
  var clockOffset = 0, lo = -Infinity, hi = Infinity, sampled = false;
  function sampleClock(dateHeader, t0, t1) {
    var d = Date.parse(dateHeader || '');
    if (!isFinite(d)) return;
    var l = d - t1, h = d + 1000 - t0;
    if (l > hi || h < lo) { lo = l; hi = h; } // the phone clock jumped: start over
    else { lo = Math.max(lo, l); hi = Math.min(hi, h); }
    clockOffset = Math.round((lo + hi) / 2);
    sampled = true;
  }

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
    /** Call with a question as received; returns ms left by the server's clock. */
    syncDeadline: function (deadline, fresh) {
      // Only without a Date header (?api= on another origin, which doesn't expose it) fall back to assuming
      // a newly issued question has ~30 s, and only when the phone clock is clearly off.
      if (!sampled && fresh) {
        var leftIfSynced = deadline - Date.now();
        clockOffset = leftIfSynced > 31000 || leftIfSynced < 25000 ? deadline - 30000 - Date.now() : 0;
      }
      return deadline - (Date.now() + clockOffset);
    },
    serverNow: function () { return Date.now() + clockOffset; }
  };
})();
