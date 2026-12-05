/* Booth TV attract screen: QR code + an endless demo chase on Kotlin Island. No API calls. */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  // Phones must reach the server's LAN address; the QR follows whatever host the TV page was opened on.
  var target = params.get('url') || (location.protocol.indexOf('http') === 0 ? location.origin + '/' : '');

  function drawQR(text) {
    var host = document.getElementById('qr');
    var qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var n = qr.getModuleCount(), q = 2; // quiet zone in modules (card padding adds the rest)
    var d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + q) + ',' + (r + q) + 'h1v1h-1z';
    var size = n + q * 2;
    host.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="' + size + '" height="' + size + '" fill="#FFFFFF"/><path d="' + d + '" fill="#120B2E"/></svg>';
  }

  var urlEl = document.getElementById('url');
  if (target) {
    drawQR(target);
    urlEl.textContent = target.replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (/^(https?:\/\/)?(localhost|127\.|\[::1\])/.test(target)) {
      urlEl.textContent += ' — phones can’t open localhost: open this page via the LAN IP or add ?url=http://<LAN-IP>:8080';
      urlEl.style.color = '#FE2857';
    }
  } else {
    urlEl.textContent = 'Add ?url=http://<server-ip>:8080 to show the QR code';
  }

  // ---------- endless demo chase ----------
  var scene = new window.EdgeScene.Scene(document.getElementById("scene"), { minVw: 1400 });
  var st = { player: 1, bug: -3 };
  scene.place({ player: st.player, bug: st.bug, status: 'playing' });

  function rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function turn() {
    var tl = gsap.timeline({ delay: 2.6, onComplete: turn });
    if (st.player >= window.EdgeScene.GOAL - 4) {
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

  // TVs run for hours: reload every 30 minutes to shed any accumulated state.
  setTimeout(function () { location.reload(); }, 30 * 60 * 1000);
})();
