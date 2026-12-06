/* Edge Case — booth staff page (/staff). Type the code from a player's phone, hand over the pin or plushie, tap
 * "Hand it over". Uses GET /api/admin/rewards and POST /api/admin/rewards/claim with the admin token (contract
 * "Rewards" in COORDINATION.md). ?mock=1 uses the in-browser mock, which shares its codes with the phone's ?mock=1. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var MOCK = params.has('mock') && params.get('mock') !== '0';
  var LS_TOKEN = 'edgecase.staffToken';
  var REFRESH_MS = 10000;
  var TIER = { plushie: 'Kodee plushie', pin: 'JetBrains pin' };

  var $ = function (id) { return document.getElementById(id); };
  var token = '';
  try { token = localStorage.getItem(LS_TOKEN) || ''; } catch (e) { /* no storage: ask every load */ }
  function storeToken(v) {
    token = v;
    try { if (v) localStorage.setItem(LS_TOKEN, v); else localStorage.removeItem(LS_TOKEN); } catch (e) { /* this page load only */ }
  }

  function call(method, path, body) {
    if (MOCK) return window.EdgeMock.request(method, path, body);
    return fetch(path, {
      method: method,
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) {
          var e = new Error((data && data.error) || 'HTTP ' + res.status);
          e.status = res.status; e.data = data; throw e;
        }
        return data;
      });
    });
  }
  function errCode(e) { return (e && e.data && e.data.error) || ''; }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---------- login ----------
  function showLogin(error) {
    $('main').hidden = true;
    $('login').hidden = false;
    $('login-error').hidden = !error;
    $('login-error').textContent = error || '';
    $('token').focus();
  }
  function showMain() {
    $('login').hidden = true;
    $('main').hidden = false;
    refresh();
  }
  $('login').addEventListener('submit', function (ev) {
    ev.preventDefault();
    storeToken($('token').value.trim());
    $('token').value = '';
    showMain();
  });
  $('logout').addEventListener('click', function () { storeToken(''); showLogin(); });

  // A wrong token or switched-off admin tools send the staff back to the login form.
  function authProblem(e) {
    if (e && e.status === 401) { storeToken(''); showLogin('That token didn’t work. Check admin-token.txt.'); return true; }
    if (e && e.status === 404 && errCode(e) === 'not_found') { showLogin('Staff tools are off on this server (no admin token).'); return true; }
    return false;
  }

  // ---------- today ----------
  var refreshTimer = 0;
  function refresh() {
    clearTimeout(refreshTimer);
    call('GET', '/api/admin/rewards').then(function (data) {
      $('dot').hidden = true;
      draw(data);
    }, function (e) {
      if (authProblem(e)) return;
      $('dot').hidden = false; // keep the last list on screen
    }).then(function () {
      if (!$('main').hidden) refreshTimer = setTimeout(refresh, REFRESH_MS);
    });
  }

  function draw(data) {
    var stock = $('stock');
    stock.textContent = '';
    ['plushie', 'pin'].forEach(function (tier) {
      var t = (data.today && data.today[tier]) || {};
      var perDay = data.config && data.config[tier] ? data.config[tier].perDay : 0;
      var tile = el('div', 'st-tile');
      tile.appendChild(el('h3', '', tier === 'plushie' ? 'Plushies' : 'Pins'));
      tile.appendChild(el('span', 'big', (t.given || 0) + ' given'));
      tile.appendChild(el('small', '', (t.reserved || 0) + ' waiting for pickup'));
      tile.appendChild(el('small', '', (t.unlocked || 0) + ' of ' + perDay + ' unlocked'));
      stock.appendChild(tile);
    });

    var ul = $('claims');
    ul.textContent = '';
    var claims = data.claims || [];
    claims.slice(0, 50).forEach(function (c) {
      var li = el('li', c.status);
      li.appendChild(el('span', 'cd', c.code));
      var nm = el('span', 'nm', c.name || '');
      nm.appendChild(el('small', '', (TIER[c.tier] || c.tier) + ' · ' + new Date(c.reservedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
      li.appendChild(nm);
      li.appendChild(el('span', 'ss', c.status === 'reserved' ? 'waiting' : c.status));
      if (c.status === 'reserved') li.addEventListener('click', function () { $('code').value = c.code; $('code').focus(); });
      ul.appendChild(li);
    });
    $('empty').hidden = claims.length > 0;
  }

  // ---------- hand over ----------
  function result(text, ok) {
    var r = $('result');
    r.textContent = text;
    r.className = 'st-result ' + (ok ? 'ok' : 'bad');
    r.hidden = false;
  }

  $('code').addEventListener('input', function () {
    var v = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v !== this.value) this.value = v;
  });

  $('claim').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var code = $('code').value.trim().toUpperCase();
    if (code.length !== 4) { result('Type the 4-character code from the phone.', false); return; }
    $('give').disabled = true;
    call('POST', '/api/admin/rewards/claim', { code: code }).then(function (r) {
      result('✓ Give ' + (r.name || 'them') + ' a ' + (TIER[r.tier] || r.tier) + '!', true);
      $('code').value = '';
    }, function (e) {
      if (authProblem(e)) return;
      var c = errCode(e);
      if (c === 'code_not_found') result('No prize with code ' + code + '. Check the letters (there is no 0, O, 1 or I).', false);
      else if (c === 'already_given') result(code + ' was already handed out.', false);
      else if (c === 'expired') result(code + ' has expired (not picked up in time). They can play again.', false);
      else if (!e || !e.status) result('Can’t reach the server. Check the Wi-Fi and try again.', false);
      else result('Something went wrong (' + (c || e.status) + '). Try again.', false);
    }).then(function () {
      $('give').disabled = false;
      refresh();
    });
  });

  if (MOCK || token) showMain();
  else showLogin();
})();
