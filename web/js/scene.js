/* Edge Case — the track scene: Kotlin Island at dusk, Kodee, and the bug.
 *
 * Rendering: one inline SVG. Animation: GSAP tweens plain numeric "rig" objects
 * (positions, limb angles, camera) and a single gsap.ticker callback writes them into SVG
 * transform attributes. That keeps every pivot explicit (no SVG transform-origin quirks) and
 * costs ~15 setAttribute calls per frame, which mid-range phones handle easily.
 *
 * Kodee is the official JetBrains artwork (assets/kodee/kodee-regular.svg, from
 * kotlin_mascot_2.zip). Its paths are copied verbatim below; we only wrap each existing part
 * (arms, legs, body, face) in its own <g> so it can be rotated. Nothing is redrawn.
 * Sweat drops are separate effect shapes, not part of the mascot.
 */
(function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var H = 420;            // world height (view units)
  var GROUND = 334;       // y of the running surface
  var STEP = 80;          // view units per step
  var MIN_STEP = -5, GOAL = 23;
  var BUG_REACH = 72;     // how far behind Kodee the bug stops before the bite
  var X0 = 150;           // x of step MIN_STEP
  var WORLD_W = X0 + (GOAL - MIN_STEP) * STEP + 360;
  var KODEE_H = 104;      // drawn height of Kodee (rig is 150 units, feet at y=139)
  var KS = KODEE_H / 150;
  // Rig mode. "limbs" (default): official parts rotate (run cycle). "whole" (?rig=whole): the official SVG moves
  // only as one piece (bounce, lean, squash, hop) — fallback in case the mascot guidelines forbid posing limbs.
  var LIMBS = new URLSearchParams(location.search).get("rig") !== "whole";
  // prefers-reduced-motion: no trembling, no ambient sky motion; gameplay moves stay (they carry information).
  var REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function sx(step) { return X0 + (step - MIN_STEP) * STEP; }

  // ---------- palette (flat, saturated; no fading gradients) ----------
  var C = {
    sky0: '#170F3D', sky1: '#24186A', sky2: '#3A2396', sky3: '#5B2FB8', glow: '#FF6F59', glow2: '#FF9F43',
    sun: '#FFC93C', sunRing: '#FFB020', star: '#FFF4D6',
    seaFar: '#1A2B78', seaMid: '#1F3A9C', seaLine: '#3D63D9', seaNear: '#132062',
    hill: '#2C1F7A', hill2: '#3A2A92',
    grass: '#2FCB7E', grassDark: '#1C9A5C', grassDeep: '#137046',
    wall: '#3B2A8C', wallLine: '#2B1E6E', wallTop: '#4D38B0',
    path: '#FFE9C2', path2: '#F6D9A6', pathEdge: '#D9B27A', corrupt: '#FF3D6E', corrupt2: '#C8215A',
    purple: '#7F52FF', pink: '#FE2857', orange: '#FF8A1F', yellow: '#FFC93C', white: '#FFFFFF', ink: '#120B2E',
    cream: '#F7EEDC', gold: '#FFC23D', gold2: '#E89A10', teal: '#18C6B5', blue: '#2F7BFF',
    bug: '#2A0F3F', bugShell: '#E6264B', bugShell2: '#B3123A', bugSpot: '#2A0F3F', bugGlow: '#B7FF3C', bugShine: '#FF6A86'
  };

  // Deterministic pseudo-random so the island looks the same on every phone.
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  // ---------- Kodee rig (official paths, grouped) ----------
  var KODEE_RIG =
    '<g class="k-armR"><path fill="#7F52FF" d="M108.4,70.2c-2.1,0-4-1.4-4.5-3.6c-0.6-2.5,1-5,3.4-5.5c0.3-0.1,16-3.9,24.3-12.6c8.1-8.6,8.2-22.2,8.2-22.3c0-2.5,2.1-4.6,4.6-4.6c0,0,0,0,0,0c2.5,0,4.6,2,4.6,4.6c0,0.7,0,17.4-10.8,28.7c-10.2,10.7-28.1,15-28.8,15.2C109.1,70.2,108.7,70.2,108.4,70.2z"/></g>' +
    '<g class="k-armL"><path fill="#7F52FF" d="M5.6,110.4c-0.3,0-0.5,0-0.8-0.1c-2.5-0.4-4.2-2.8-3.8-5.3c0.1-0.4,1.9-11,9.6-22.3c8.4-12.3,20-20.9,20.5-21.3c2.1-1.5,4.9-1.1,6.4,1c1.5,2.1,1.1,4.9-1,6.4c-0.1,0.1-10.9,8-18.3,19c-6.5,9.6-8.1,18.6-8.1,18.7C9.7,108.8,7.8,110.4,5.6,110.4z"/></g>' +
    '<g class="k-legL"><path fill="#7F52FF" d="M52.5,139.1h-8.7c-2.5,0-4.6-2.1-4.6-4.6s2.1-4.6,4.6-4.6h5.1l11.5-45.6c0.6-2.5,3.1-4,5.6-3.3c2.5,0.6,4,3.1,3.3,5.6L57,135.6C56.5,137.6,54.6,139.1,52.5,139.1z"/></g>' +
    '<g class="k-legR"><path fill="#7F52FF" d="M97.2,139.1h-8.7c-2.1,0-4-1.4-4.5-3.5L71.7,86.5c-0.6-2.5,0.9-5,3.3-5.6c2.5-0.6,5,0.9,5.6,3.3l11.5,45.6h5.1c2.5,0,4.6,2.1,4.6,4.6S99.8,139.1,97.2,139.1z"/></g>' +
    '<g class="k-body"><path fill="#7F52FF" d="M39,89.8l68.2-4.8c5.3-0.4,9.3-5,9-10.3l-3.8-54c-0.6-8.6-10.8-12.9-17.4-7.2L71.7,33.9c-1.3,1.1-3.2,1.3-4.7,0.3l-25.9-17c-7.3-4.7-16.8,0.9-16.2,9.6l3.8,53.9C29.1,86.1,33.7,90.1,39,89.8z"/>' +
      '<path fill="#000000" d="M105.6,80.3l-65.7,4.6c-3.3,0.2-6.2-2.3-6.5-5.6l-2.1-30.7c-0.2-3.3,2.3-6.2,5.6-6.5l65.7-4.6c3.3-0.2,6.2,2.3,6.5,5.6l2.1,30.7C111.5,77.1,109,80,105.6,80.3z"/>' +
      '<g class="k-face">' +
        '<path fill="#FFFFFF" d="M55.4,51.9c4.5,0,8.2,3.5,8.5,8c0.2,2.3-0.6,4.5-2.1,6.2s-3.6,2.8-5.9,2.9c-0.2,0-0.4,0-0.6,0c-4.5,0-8.2-3.5-8.5-8c-0.2-2.3,0.6-4.5,2.1-6.2c1.5-1.7,3.6-2.8,5.9-2.9C55,51.9,55.2,51.9,55.4,51.9 M55.4,47.1c-0.3,0-0.6,0-0.9,0c-7.4,0.5-13,6.9-12.4,14.3c0.5,7.1,6.4,12.5,13.4,12.5c0.3,0,0.6,0,0.9,0c7.4-0.5,13-6.9,12.4-14.3C68.3,52.5,62.4,47.1,55.4,47.1L55.4,47.1z"/>' +
        '<path fill="#FFFFFF" d="M86.9,49.8c4.5,0,8.2,3.5,8.5,8c0.2,2.3-0.6,4.5-2.1,6.2s-3.6,2.8-5.9,2.9c-0.2,0-0.4,0-0.6,0c-4.5,0-8.2-3.5-8.5-8c-0.2-2.3,0.6-4.5,2.1-6.2c1.5-1.7,3.6-2.8,5.9-2.9C86.5,49.8,86.7,49.8,86.9,49.8 M86.9,44.9c-0.3,0-0.6,0-0.9,0c-7.4,0.5-13,6.9-12.4,14.3c0.5,7.1,6.4,12.5,13.4,12.5c0.3,0,0.6,0,0.9,0c7.4-0.5,13-6.9,12.4-14.3C99.8,50.4,93.9,44.9,86.9,44.9L86.9,44.9z"/>' +
        '<path class="k-smile" fill="#FFFFFF" d="M66.4,74.9c1.9,0.7,4,0.9,5.9,0.7c2-0.2,4-0.7,5.8-1.7c1.1-0.7,0.1-2.4-1-1.7c-2.9,1.8-7.1,2.1-10.2,0.8c-0.5-0.2-1.1,0.2-1.2,0.7C65.5,74.2,65.9,74.7,66.4,74.9L66.4,74.9z"/>' +
      '</g>' +
    '</g>' +
    // Effect shapes (not mascot art): sweat drops, shown only when nervous.
    '<g class="k-sweat" opacity="0">' +
      '<path class="k-drop" fill="#7FE3FF" stroke="#120B2E" stroke-width="2" d="M118,22c4,7,7,11,7,15a7,7 0 0 1-14,0c0-4,3-8,7-15z"/>' +
      '<path class="k-drop" fill="#7FE3FF" stroke="#120B2E" stroke-width="2" d="M24,32c3,5,5,8,5,11a5,5 0 0 1-10,0c0-3,2-6,5-11z"/>' +
    '</g>';

  // ---------- Bug (original art for this game) ----------
  // Local coords: ground at y=0, CENTRED on x=0 (like Kodee), so the bug stands on the tile of its step.
  // Faces right. One dome shell + one round head: a clear silhouette at phone size.
  // Animated parts keep their classes: b-body, b-head, b-mandU/D, b-antL/R, b-leg (first path starts at the hip), b-pupil.
  function bugSVG() {
    var legX = [-38, -10, 18], legs = '', legsF = '', i;
    for (i = 0; i < 3; i++) {
      legs += '<g class="b-leg b-legB' + i + '"><path d="M' + legX[i] + ',-30 l-12,18 l-6,12" fill="none" stroke="' + C.ink + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></g>';
      legsF += '<g class="b-leg b-legF' + i + '"><path d="M' + (legX[i] + 6) + ',-28 l12,16 l4,12" fill="none" stroke="' + C.bug + '" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></g>';
    }
    return '' +
      '<ellipse cx="4" cy="2" rx="64" ry="7" fill="' + C.ink + '" opacity="0.35"/>' +
      legs +
      '<g class="b-body">' +
        // dark underside, then the red dome shell
        '<path d="M-64,-34 C-64,-98 30,-106 34,-40 L34,-26 C10,-14 -50,-14 -64,-34z" fill="' + C.bug + '"/>' +
        '<path d="M-58,-40 C-56,-94 24,-100 28,-44 C0,-34 -36,-32 -58,-40z" fill="' + C.bugShell + '"/>' +
        '<path d="M-44,-62 C-40,-80 -26,-88 -12,-89" stroke="' + C.bugShine + '" stroke-width="6" fill="none" stroke-linecap="round"/>' +
        '<path d="M-14,-95 C-12,-74 -12,-56 -14,-37" stroke="' + C.bugShell2 + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
        '<circle cx="-36" cy="-58" r="8" fill="' + C.bugSpot + '"/><circle cx="8" cy="-74" r="7" fill="' + C.bugSpot + '"/>' +
        '<circle cx="12" cy="-52" r="5" fill="' + C.bugSpot + '"/>' +
        // glitch pixels: it is a software bug
        '<rect x="-30" y="-84" width="7" height="7" fill="' + C.bugGlow + '"/><rect x="-23" y="-77" width="5" height="5" fill="' + C.bugGlow + '"/>' +
        '<rect x="-4" y="-60" width="6" height="6" fill="' + C.bugGlow + '"/>' +
        // head
        '<g class="b-head">' +
          '<g class="b-antL"><path d="M44,-64 C50,-84 60,-92 70,-96" stroke="' + C.ink + '" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="70" cy="-96" r="6" fill="' + C.bugGlow + '"/></g>' +
          '<g class="b-antR"><path d="M32,-68 C28,-88 36,-102 46,-108" stroke="' + C.ink + '" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="46" cy="-108" r="6" fill="' + C.bugGlow + '"/></g>' +
          '<g class="b-mandU"><path d="M58,-50 C70,-54 78,-46 76,-35 C71,-41 65,-43 56,-43z" fill="' + C.ink + '"/></g>' +
          '<g class="b-mandD"><path d="M56,-36 C68,-34 75,-26 71,-17 C67,-25 61,-28 53,-29z" fill="' + C.ink + '"/></g>' +
          '<circle cx="42" cy="-46" r="25" fill="' + C.bug + '"/>' +
          '<circle cx="38" cy="-53" r="10" fill="' + C.white + '"/><circle cx="55" cy="-54" r="8" fill="' + C.white + '"/>' +
          '<circle class="b-pupil" cx="42" cy="-52" r="5" fill="' + C.ink + '"/><circle class="b-pupil" cx="58" cy="-53" r="4" fill="' + C.ink + '"/>' +
          '<path d="M27,-68 L46,-62" stroke="' + C.ink + '" stroke-width="5" stroke-linecap="round"/><path d="M50,-67 L63,-62" stroke="' + C.ink + '" stroke-width="4" stroke-linecap="round"/>' +
        '</g>' +
      '</g>' +
      legsF;
  }

  // ---------- step bubbles (speech-bubble tag above each character, arrow points down at it) ----------
  // Anchor offsets from the character's ground point. Bug values depend on the bug drawing: adjust with it.
  var KODEE_TAG_Y = -100, BUG_TAG_X = -72, BUG_TAG_Y = -140;
  function stepTag(cls, fill, ink) {
    return '<g class="' + cls + '"><g transform="scale(1.25)">' +
      '<path d="M-28,-44 h56 a8,8 0 0 1 8,8 v20 a8,8 0 0 1 -8,8 h-18 l-10,12 l-10,-12 h-18 a8,8 0 0 1 -8,-8 v-20 a8,8 0 0 1 8,-8z" fill="' + fill + '" stroke="' + C.ink + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<text x="0" y="-17" text-anchor="middle" font-size="24" font-weight="900" fill="' + ink + '" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif"></text></g></g>';
  }

  // ---------- world art ----------
  function skySVG() {
    // Stepped bands (flat), not a gradient.
    var s = '<rect x="0" y="-1600" width="100%" height="' + (H + 1600) + '" fill="' + C.sky0 + '"/>';
    return s;
  }

  function farLayer(width) {
    // Parallax layer (moves at 0.3x). Sky bands, sun, stars, distant forts & ships on the sea.
    var s = '';
    var bands = [[0, C.sky0], [80, C.sky1], [140, C.sky2], [190, C.sky3], [228, C.glow], [246, C.glow2]];
    for (var i = 0; i < bands.length; i++) {
      s += '<rect x="-50" y="' + bands[i][0] + '" width="' + (width + 100) + '" height="' + (262 - bands[i][0]) + '" fill="' + bands[i][1] + '"/>';
    }
    for (i = 0; i < 150; i++) {
      var x = rnd() * width, y = -420 + rnd() * 590, r = rnd() < 0.15 ? 2.2 : 1.2;
      s += '<circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="' + r + '" fill="' + C.star + '"/>';
    }
    var sunX = width * 0.62;
    s += '<circle cx="' + sunX + '" cy="236" r="70" fill="' + C.sunRing + '"/><circle cx="' + sunX + '" cy="236" r="54" fill="' + C.sun + '"/>';
    // clouds: flat pill shapes
    for (i = 0; i < 16; i++) {
      var cx = rnd() * width, cy = -260 + rnd() * 440, w = 60 + rnd() * 90;
      s += '<g fill="' + (cy > 140 ? C.sky1 : C.sky2) + '"><rect x="' + cx + '" y="' + cy + '" width="' + w + '" height="16" rx="8"/>' +
        '<rect x="' + (cx + w * 0.2) + '" y="' + (cy - 10) + '" width="' + (w * 0.5) + '" height="16" rx="8"/></g>';
    }
    // far sea
    s += '<rect x="-50" y="262" width="' + (width + 100) + '" height="80" fill="' + C.seaFar + '"/>';
    s += '<rect x="' + (sunX - 60) + '" y="266" width="120" height="5" rx="2.5" fill="' + C.sun + '"/>' +
         '<rect x="' + (sunX - 38) + '" y="276" width="76" height="4" rx="2" fill="' + C.glow2 + '"/>' +
         '<rect x="' + (sunX - 20) + '" y="285" width="40" height="3" rx="1.5" fill="' + C.glow + '"/>';
    // distant shore across the gulf
    s += '<path d="M-50,262 L' + (width * 0.08) + ',246 L' + (width * 0.16) + ',254 L' + (width * 0.26) + ',240 L' + (width * 0.34) + ',256 L' + (width * 0.42) + ',262z" fill="' + C.hill + '"/>';
    s += '<path d="M' + (width * 0.7) + ',262 L' + (width * 0.78) + ',250 L' + (width * 0.88) + ',244 L' + (width * 0.98) + ',254 L' + (width + 50) + ',262z" fill="' + C.hill + '"/>';
    // Sea forts of the Gulf of Finland: round island fortresses
    var forts = [0.12, 0.37, 0.55, 0.81, 0.95];
    for (i = 0; i < forts.length; i++) s += seaFort(width * forts[i], 290 + (i % 2) * 14, 0.7 + (i % 3) * 0.15);
    // seagulls
    for (i = 0; i < 9; i++) {
      s += '<g transform="translate(' + (rnd() * width).toFixed(0) + ',' + (-200 + rnd() * 330).toFixed(0) + ') scale(' + (0.7 + rnd() * 0.6).toFixed(2) + ')"><g class="gull-w"><path d="M-14,0 Q-7,-9 0,0 Q7,-9 14,0" stroke="' + C.cream + '" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></g>';
    }
    // ships
    s += ship(width * 0.24, 300, 0.8) + ship(width * 0.68, 296, 0.6);
    // waves
    for (i = 0; i < 40; i++) {
      var wx = rnd() * width, wy = 272 + rnd() * 60;
      s += '<rect x="' + wx.toFixed(0) + '" y="' + wy.toFixed(0) + '" width="' + (14 + rnd() * 30).toFixed(0) + '" height="3" rx="1.5" fill="' + C.seaLine + '"/>';
    }
    return s;
  }

  function seaFort(x, y, k) {
    return '<g transform="translate(' + x.toFixed(0) + ',' + y + ') scale(' + k + ')">' +
      '<ellipse cx="0" cy="6" rx="62" ry="10" fill="' + C.seaMid + '"/>' +
      '<path d="M-52,4 L-48,-22 L48,-22 L52,4z" fill="' + C.hill2 + '"/>' +
      '<rect x="-48" y="-26" width="96" height="6" fill="' + C.wallTop + '"/>' +
      '<rect x="-36" y="-14" width="8" height="6" fill="' + C.ink + '"/><rect x="-14" y="-14" width="8" height="6" fill="' + C.ink + '"/>' +
      '<rect x="8" y="-14" width="8" height="6" fill="' + C.ink + '"/><rect x="30" y="-14" width="8" height="6" fill="' + C.ink + '"/>' +
      '<rect x="-6" y="-44" width="12" height="20" fill="' + C.hill2 + '"/><rect x="-2" y="-60" width="3" height="18" fill="' + C.ink + '"/>' +
      '<path d="M1,-60 L18,-55 L1,-50z" fill="' + C.purple + '"/></g>';
  }

  function ship(x, y, k) {
    return '<g transform="translate(' + x.toFixed(0) + ',' + y + ') scale(' + k + ')">' +
      '<path d="M-60,0 L60,0 L48,16 L-50,16z" fill="' + C.ink + '"/>' +
      '<rect x="-30" y="-16" width="50" height="16" fill="' + C.cream + '"/><rect x="-20" y="-28" width="26" height="12" fill="' + C.cream + '"/>' +
      '<rect x="-8" y="-46" width="10" height="18" fill="' + C.pink + '"/>' +
      '<rect x="-24" y="-11" width="6" height="5" fill="' + C.ink + '"/><rect x="-12" y="-11" width="6" height="5" fill="' + C.ink + '"/><rect x="0" y="-11" width="6" height="5" fill="' + C.ink + '"/></g>';
  }

  function tree(x, y, k, kind) {
    if (kind === 0) { // flat pine
      return '<g transform="translate(' + x.toFixed(0) + ',' + y + ') scale(' + k.toFixed(2) + ')">' +
        '<rect x="-4" y="-16" width="8" height="18" fill="' + C.ink + '"/>' +
        '<path d="M0,-96 L26,-46 L14,-46 L32,-14 L-32,-14 L-14,-46 L-26,-46z" fill="' + C.grassDark + '"/>' +
        '<path d="M0,-96 L26,-46 L14,-46 L32,-14 L0,-14z" fill="' + C.grassDeep + '"/></g>';
    }
    return '<g transform="translate(' + x.toFixed(0) + ',' + y + ') scale(' + k.toFixed(2) + ')">' + // round birch-ish
      '<rect x="-4" y="-40" width="8" height="42" fill="' + C.cream + '"/><rect x="-4" y="-26" width="8" height="4" fill="' + C.ink + '"/>' +
      '<circle cx="0" cy="-62" r="30" fill="' + C.grass + '"/><path d="M0,-92 A30,30 0 0 1 0,-32z" fill="' + C.grassDark + '"/></g>';
  }

  function house(x, y, w, h, wall, roof) {
    var s = '<g transform="translate(' + x.toFixed(0) + ',' + y + ')">' +
      '<rect x="0" y="' + (-h) + '" width="' + w + '" height="' + h + '" fill="' + wall + '"/>' +
      '<path d="M-6,' + (-h) + ' L' + (w / 2) + ',' + (-h - w * 0.45) + ' L' + (w + 6) + ',' + (-h) + 'z" fill="' + roof + '"/>';
    for (var wx = 10; wx < w - 14; wx += 20) {
      s += '<rect x="' + wx + '" y="' + (-h + 12) + '" width="10" height="12" fill="' + C.yellow + '"/>';
    }
    return s + '</g>';
  }

  function signPost(step, text, color) {
    var x = sx(step);
    return '<g transform="translate(' + x + ',' + GROUND + ')">' +
      '<rect x="-3" y="-64" width="6" height="64" fill="' + C.ink + '"/>' +
      '<rect x="-30" y="-92" width="60" height="32" rx="6" fill="' + (color || C.purple) + '" stroke="' + C.ink + '" stroke-width="4"/>' +
      '<text x="0" y="-70" text-anchor="middle" font-size="18" font-weight="900" fill="' + C.white + '" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">' + text + '</text></g>';
  }

  // Landmarks at milestones along Kotlin Island (the island the language is named after).
  function landmarks() {
    var s = '';
    var G = GROUND - 2;

    // -5: the Bug Burrow — a cracked crater leaking glitch pixels
    var bx = sx(-5) - 40;
    s += '<g transform="translate(' + bx + ',' + G + ')">' +
      '<path d="M-130,0 C-120,-70 -40,-96 10,-84 C60,-74 90,-40 100,0z" fill="' + C.hill + '"/>' +
      '<path d="M-70,0 C-66,-40 -30,-56 0,-52 C34,-48 46,-24 48,0z" fill="' + C.ink + '"/>' +
      '<path d="M-60,-60 L-48,-74 L-40,-62 L-28,-80" stroke="' + C.ink + '" stroke-width="5" fill="none" stroke-linejoin="round"/>' +
      '<rect x="-38" y="-30" width="9" height="9" fill="' + C.bugGlow + '"/><rect x="-22" y="-40" width="7" height="7" fill="' + C.bugGlow + '"/>' +
      '<rect x="6" y="-26" width="8" height="8" fill="' + C.bugGlow + '"/><rect x="18" y="-14" width="6" height="6" fill="' + C.bugGlow + '"/>' +
      '<text x="-8" y="-8" text-anchor="middle" font-size="16" font-weight="900" fill="' + C.bugGlow + '" font-family="ui-monospace,Menlo,Consolas,monospace">0xDEAD</text>' +
      '</g>';
    s += '<g transform="translate(' + (sx(-3) + 10) + ',' + G + ')">' + // warning sign
      '<rect x="-3" y="-60" width="6" height="60" fill="' + C.ink + '"/>' +
      '<path d="M0,-108 L30,-58 L-30,-58z" fill="' + C.yellow + '" stroke="' + C.ink + '" stroke-width="4" stroke-linejoin="round"/>' +
      '<text x="0" y="-66" text-anchor="middle" font-size="26" font-weight="900" fill="' + C.ink + '" font-family="system-ui,sans-serif">!</text></g>';

    // 0: start gate on the pier
    var g0 = sx(0);
    s += '<g transform="translate(' + g0 + ',' + G + ')">' +
      '<rect x="-56" y="-150" width="12" height="150" fill="' + C.ink + '"/><rect x="44" y="-150" width="12" height="150" fill="' + C.ink + '"/>' +
      '<rect x="-66" y="-170" width="132" height="40" rx="8" fill="' + C.purple + '" stroke="' + C.ink + '" stroke-width="5"/>' +
      '<text x="0" y="-142" text-anchor="middle" font-size="24" font-weight="900" fill="' + C.white + '" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">START</text>' +
      '<path d="M-50,-170 L-50,-196 L-26,-188 L-50,-180" fill="' + C.pink + '"/><path d="M50,-170 L50,-196 L74,-188 L50,-180" fill="' + C.orange + '"/></g>';

    // 2–4: harbour houses
    s += house(sx(2) - 30, G, 70, 70, C.teal, C.pink) + house(sx(3) + 10, G, 56, 92, C.orange, C.ink) + house(sx(4) + 20, G, 64, 60, C.cream, C.purple);

    // 5: old sea-fort cannon battery
    var c5 = sx(5);
    s += '<g transform="translate(' + c5 + ',' + G + ')">' +
      '<path d="M-70,0 L-62,-56 L62,-56 L70,0z" fill="' + C.wall + '"/><rect x="-66" y="-66" width="132" height="12" fill="' + C.wallTop + '"/>' +
      '<rect x="-60" y="-80" width="20" height="16" fill="' + C.wallTop + '"/><rect x="-10" y="-80" width="20" height="16" fill="' + C.wallTop + '"/><rect x="40" y="-80" width="20" height="16" fill="' + C.wallTop + '"/>' +
      '<rect x="-46" y="-40" width="34" height="12" rx="6" fill="' + C.ink + '"/><rect x="12" y="-40" width="34" height="12" rx="6" fill="' + C.ink + '"/>' +
      '</g>';

    // 8–11: harbour: crane + containers
    var c10 = sx(10);
    s += '<g transform="translate(' + c10 + ',' + G + ')">' +
      '<rect x="-80" y="-36" width="54" height="36" fill="' + C.pink + '"/><rect x="-80" y="-72" width="54" height="36" fill="' + C.blue + '"/>' +
      '<rect x="-24" y="-36" width="54" height="36" fill="' + C.teal + '"/><rect x="-52" y="-108" width="54" height="36" fill="' + C.orange + '"/>' +
      '<path d="M-80,-36 h54 M-80,-72 h54 M-24,-36 h54 M-52,-108 h54" stroke="' + C.ink + '" stroke-width="3"/>' +
      '<g fill="' + C.ink + '"><rect x="-70" y="-30" width="4" height="24"/><rect x="-58" y="-30" width="4" height="24"/><rect x="-46" y="-30" width="4" height="24"/>' +
      '<rect x="-14" y="-30" width="4" height="24"/><rect x="-2" y="-30" width="4" height="24"/><rect x="10" y="-30" width="4" height="24"/></g>' +
      '<rect x="50" y="-230" width="14" height="230" fill="' + C.yellow + '"/><rect x="-60" y="-236" width="170" height="14" fill="' + C.yellow + '"/>' +
      '<path d="M50,-222 L-60,-222 M64,-222 L110,-222" stroke="' + C.ink + '" stroke-width="3"/>' +
      '<path d="M57,-236 L57,-262 L110,-236" fill="none" stroke="' + C.ink + '" stroke-width="4"/>' +
      '<rect x="42" y="-200" width="30" height="24" fill="' + C.ink + '"/><rect x="48" y="-194" width="18" height="10" fill="' + C.teal + '"/>' +
      '<rect x="-34" y="-222" width="3" height="90" fill="' + C.ink + '"/><rect x="-44" y="-134" width="22" height="12" fill="' + C.ink + '"/>' +
      '</g>';
    s += signPost(10, '10', C.pink);

    // 15: Naval Cathedral (golden dome) — halfway
    var c15 = sx(15) + 30;
    s += '<g transform="translate(' + c15 + ',' + G + ')">' +
      '<rect x="-90" y="-110" width="180" height="110" fill="' + C.cream + '"/>' +
      '<rect x="-100" y="-120" width="200" height="14" fill="' + C.pathEdge + '"/>' +
      '<rect x="-60" y="-160" width="120" height="44" fill="' + C.cream + '"/>' +
      '<path d="M-64,-160 A64,64 0 0 1 64,-160z" fill="' + C.gold + '"/>' +
      '<path d="M0,-224 A64,64 0 0 1 64,-160 L0,-160z" fill="' + C.gold2 + '"/>' +
      '<rect x="-6" y="-252" width="12" height="32" fill="' + C.gold2 + '"/><circle cx="0" cy="-258" r="9" fill="' + C.gold + '"/>' +
      '<path d="M-24,-160 v-58 M24,-160 v-58" stroke="' + C.gold2 + '" stroke-width="5"/>' +
      '<g fill="' + C.ink + '"><path d="M-70,0 v-60 a14,14 0 0 1 28,0 v60z"/><path d="M-14,0 v-74 a14,14 0 0 1 28,0 v74z"/><path d="M42,0 v-60 a14,14 0 0 1 28,0 v60z"/></g>' +
      '<g fill="' + C.purple + '"><rect x="-44" y="-150" width="12" height="22" rx="6"/><rect x="-6" y="-150" width="12" height="22" rx="6"/><rect x="32" y="-150" width="12" height="22" rx="6"/></g>' +
      '</g>';
    s += signPost(15, '15', C.purple);

    // 20: Anchor Square — giant anchor monument
    var c20 = sx(20);
    s += '<g transform="translate(' + c20 + ',' + G + ')">' +
      '<rect x="-60" y="-34" width="120" height="34" fill="' + C.wall + '"/><rect x="-70" y="-44" width="140" height="12" fill="' + C.wallTop + '"/>' +
      '<g fill="none" stroke="' + C.ink + '" stroke-width="14" stroke-linecap="round">' +
        '<path d="M0,-170 V-54"/><path d="M-34,-150 H34"/><path d="M-50,-90 C-46,-56 -22,-52 0,-54 C22,-52 46,-56 50,-90"/></g>' +
      '<circle cx="0" cy="-184" r="14" fill="none" stroke="' + C.ink + '" stroke-width="10"/>' +
      '<path d="M-58,-82 L-50,-100 L-40,-84z M58,-82 L50,-100 L40,-84z" fill="' + C.ink + '"/>' +
      '</g>';
    s += signPost(20, '20', C.orange);

    // 21–22: promenade lamps before the finish
    for (var l = 21; l < GOAL; l++) {
      var lx = sx(l) + 40;
      s += '<g transform="translate(' + lx + ',' + G + ')"><rect x="-3" y="-120" width="6" height="120" fill="' + C.ink + '"/>' +
        '<circle cx="0" cy="-128" r="20" fill="' + C.yellow + '" opacity="0.25"/><circle cx="0" cy="-128" r="10" fill="' + C.yellow + '"/>' +
        '<rect x="-10" y="-142" width="20" height="6" rx="3" fill="' + C.ink + '"/></g>';
    }

    // GOAL: Tolbukhin-style lighthouse at the island's tip — the finish
    var c30 = sx(GOAL) + 90;
    s += '<g transform="translate(' + c30 + ',' + G + ')">' +
      '<path class="beam" d="M0,-262 L-420,-330 L-420,-230z" fill="' + C.yellow + '" opacity="0.28"/>' +
      '<path d="M-46,0 L-30,-230 L30,-230 L46,0z" fill="' + C.white + '"/>' +
      '<path d="M-42.5,-50 L-39,-100 L39,-100 L42.5,-50z M-36,-150 L-33,-196 L33,-196 L36,-150z" fill="' + C.pink + '"/>' +
      '<rect x="-40" y="-240" width="80" height="12" fill="' + C.ink + '"/>' +
      '<rect x="-24" y="-276" width="48" height="36" fill="' + C.yellow + '"/><path d="M-24,-276 h48 M-8,-276 v36 M8,-276 v36" stroke="' + C.ink + '" stroke-width="4"/>' +
      '<path d="M-30,-276 L0,-300 L30,-276z" fill="' + C.pink + '"/><rect x="-6" y="-30" width="12" height="30" rx="6" fill="' + C.ink + '"/>' +
      '</g>';
    // finish flag + checkered line
    var f = sx(GOAL);
    s += '<g transform="translate(' + f + ',' + G + ')"><rect x="-3" y="-120" width="6" height="120" fill="' + C.ink + '"/>' +
      '<g class="flag"><rect x="3" y="-120" width="56" height="36" fill="' + C.white + '" stroke="' + C.ink + '" stroke-width="3"/>' +
      '<g fill="' + C.ink + '"><rect x="3" y="-120" width="14" height="12"/><rect x="31" y="-120" width="14" height="12"/><rect x="17" y="-108" width="14" height="12"/><rect x="45" y="-108" width="14" height="12"/><rect x="3" y="-96" width="14" height="12"/><rect x="31" y="-96" width="14" height="12"/></g></g>' +
      '<text x="31" y="-128" text-anchor="middle" font-size="16" font-weight="900" fill="' + C.white + '" font-family="system-ui,sans-serif">FINISH</text></g>';
    return s;
  }

  function scenery() {
    // Trees and shrubs between landmarks (behind the path).
    var s = '';
    var avoid = [[-6, -2], [-0.8, 0.8], [1.5, 5.8], [8.5, 11.5], [13.5, 17], [19, GOAL + 3]];
    for (var st = -6; st <= GOAL + 3; st += 0.9) {
      var bad = avoid.some(function (r) { return st >= r[0] && st <= r[1]; });
      var r = rnd();
      if (bad || r < 0.25) continue;
      s += tree(sx(st) + rnd() * 30, GROUND - 2, 0.7 + rnd() * 0.6, r < 0.6 ? 0 : 1);
    }
    return s;
  }

  function groundSVG() {
    var s = '';
    // grass strip behind the path
    s += '<rect x="0" y="' + (GROUND - 14) + '" width="' + WORLD_W + '" height="16" fill="' + C.grass + '"/>';
    for (var gx = 0; gx < WORLD_W; gx += 26) {
      s += '<path d="M' + gx + ',' + (GROUND - 13) + ' l6,-10 l6,10z" fill="' + C.grass + '"/>';
    }
    // the path: one tile per step, numbered
    s += '<rect x="0" y="' + GROUND + '" width="' + WORLD_W + '" height="26" fill="' + C.pathEdge + '"/>';
    for (var st = MIN_STEP; st <= GOAL; st++) {
      var x = sx(st) - STEP / 2;
      s += '<rect class="tile" data-step="' + st + '" x="' + (x + 2) + '" y="' + GROUND + '" width="' + (STEP - 4) + '" height="20" rx="4" fill="' + (st % 2 ? C.path : C.path2) + '"/>';
      s += '<text x="' + sx(st) + '" y="' + (GROUND + 16) + '" text-anchor="middle" font-size="13" font-weight="800" fill="' + C.pathEdge + '" font-family="system-ui,sans-serif">' + st + '</text>';
    }
    // sea wall below
    s += '<rect x="0" y="' + (GROUND + 26) + '" width="' + WORLD_W + '" height="' + (H - GROUND - 26) + '" fill="' + C.wall + '"/>';
    for (var by = GROUND + 26, row = 0; by < H; by += 18, row++) {
      s += '<rect x="0" y="' + by + '" width="' + WORLD_W + '" height="3" fill="' + C.wallLine + '"/>';
      for (var bx = (row % 2) * 30; bx < WORLD_W; bx += 60) s += '<rect x="' + bx + '" y="' + by + '" width="3" height="18" fill="' + C.wallLine + '"/>';
    }
    // water lapping at the wall
    s += '<rect x="0" y="' + (H - 18) + '" width="' + WORLD_W + '" height="18" fill="' + C.seaNear + '"/>';
    for (var wx = 0; wx < WORLD_W; wx += 70) s += '<rect x="' + (wx + 10) + '" y="' + (H - 13) + '" width="34" height="4" rx="2" fill="' + C.seaLine + '"/>';
    // bollards every 5 steps
    for (st = -5; st <= GOAL; st += 5) {
      s += '<rect x="' + (sx(st) + STEP / 2 - 6) + '" y="' + (GROUND + 30) + '" width="12" height="16" rx="3" fill="' + C.ink + '"/>';
    }
    return s;
  }

  // ---------- Scene object ----------
  function Scene(host, opts) {
    this.host = host;
    this.minVw = (opts && opts.minVw) || 620; // min world units across (bigger = smaller characters)
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'scene-svg');
    svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Track on Kotlin Island: Kodee runs from the bug toward the lighthouse');
    this.svg = svg;

    var farW = WORLD_W * 0.35 + 900;
    svg.innerHTML =
      skySVG() +
      '<g class="moon"><circle r="34" fill="' + C.cream + '"/><circle cx="-10" cy="-8" r="7" fill="#E9DCC2"/><circle cx="12" cy="10" r="5" fill="#E9DCC2"/><circle cx="8" cy="-16" r="3.5" fill="#E9DCC2"/><path d="M-34,0 A34,34 0 0 0 34,0 A40,40 0 0 1 -34,0z" fill="#E9DCC2"/></g>' +
      '<g class="far">' + farLayer(farW) + '</g>' +
      '<g class="world">' +
        '<g class="mid">' + scenery() + landmarks() + '</g>' +
        '<g class="ground">' + groundSVG() + '</g>' +
        '<g class="bug">' + bugSVG() + '</g>' +
        '<g class="kodee"><g class="k-rig">' + KODEE_RIG + '</g></g>' +
        stepTag('tag-bug', C.pink, C.white) + stepTag('tag-k', C.white, C.ink) +
      '</g>';
    host.appendChild(svg);

    var q = function (sel) { return svg.querySelector(sel); };
    this.el = {
      far: q('.far'), moon: q(".moon"), gulls: svg.querySelectorAll(".gull-w"), world: q('.world'), kodee: q('.kodee'), rig: q('.k-rig'),
      armL: q('.k-armL'), armR: q('.k-armR'), legL: q('.k-legL'), legR: q('.k-legR'), body: q('.k-body'), face: q('.k-face'),
      sweat: q('.k-sweat'), drops: svg.querySelectorAll('.k-drop'),
      bug: q('.bug'), bugBody: q('.b-body'), bugHead: q('.b-head'), mandU: q('.b-mandU'), mandD: q('.b-mandD'),
      antL: q('.b-antL'), antR: q('.b-antR'), bugLegs: svg.querySelectorAll('.b-leg'), pupils: svg.querySelectorAll('.b-pupil'),
      tagK: q(".tag-k"), tagB: q(".tag-bug"), tagKText: q(".tag-k text"), tagBText: q(".tag-bug text"),
      tiles: svg.querySelectorAll('.tile'), flag: q('.flag'), beam: q('.beam')
    };

    // Animated state (all numbers). The ticker renders these.
    this.k = { step: 0, x: sx(0), y: 0, bob: 0, lean: 0, flip: 1, shake: 0, look: 0,
      legL: 0, legR: 0, armL: 0, armR: 0, squash: 1, scale: 1, visible: 1 };
    this.b = { step: MIN_STEP, x: sx(MIN_STEP), legPhase: 0, bob: 0, mouth: 0, head: 0, ant: 0, scale: 1, lunge: 0 };
    this.cam = { x: 0 };
    this.vw = 500;
    this.nervous = false;
    this.busy = false;

    this._resize = this.resize.bind(this);
    window.addEventListener("resize", this._resize);
    if (window.ResizeObserver) { this._ro = new ResizeObserver(this._resize); this._ro.observe(host); }
    this.resize();
    this._render = this.render.bind(this);
    gsap.ticker.add(this._render);
    this.startIdle();
    this.paintTiles();
  }

  Scene.prototype.resize = function () {
    var r = this.host.getBoundingClientRect();
    var w = Math.max(1, r.width), h = Math.max(1, r.height);
    // Show at least MIN_VW world units across (~7.5 steps) so the bug stays in frame on tall portrait
    // scenes; extra height becomes sky above the world (bottom-anchored).
    this.vw = Math.max(this.minVw, Math.min(1100, H * w / h));
    var vh = Math.max(H, this.vw * h / w);
    this.svg.setAttribute("viewBox", "0 " + (H - vh).toFixed(1) + " " + this.vw.toFixed(1) + " " + vh.toFixed(1));
    // Moon is screen-fixed: top-right of whatever sky is visible.
    this.el.moon.setAttribute("transform", "translate(" + (this.vw * 0.78).toFixed(1) + "," + (H - vh + Math.min(90, (vh - 260) * 0.25 + 40)).toFixed(1) + ")");
    if (!this.moving) this.cam.x = this.camTarget();
  };

  // x of the bug's centre on a step; if it has reached Kodee it waits just behind him (eat() lunges the rest).
  Scene.prototype.bugX = function (step) {
    var x = sx(Math.max(MIN_STEP, Math.min(step, GOAL)));
    return step >= this.k.step ? Math.min(x, this.k.x - BUG_REACH) : x;
  };

  Scene.prototype.camTarget = function () {
    // Keep Kodee ~60% across; pull back to show the bug when it's close.
    // Frame both Kodee and the bug when they fit; otherwise follow Kodee.
    var left = this.b.x - 75, right = this.k.x + 85;
    var anchor = right - left <= this.vw ? (left + right) / 2 - this.vw / 2 : this.k.x - this.vw * 0.62;
    return Math.max(0, Math.min(WORLD_W - this.vw, anchor));
  };

  Scene.prototype.render = function () {
    var k = this.k, b = this.b, e = this.el;
    e.world.setAttribute('transform', 'translate(' + (-this.cam.x).toFixed(2) + ',0)');
    e.far.setAttribute('transform', 'translate(' + (-this.cam.x * 0.3).toFixed(2) + ',0)');

    var s = KS * k.scale;
    e.kodee.setAttribute('transform', 'translate(' + (k.x + k.shake).toFixed(2) + ',' + (GROUND + 2 + k.y).toFixed(2) + ') scale(' +
      (s * k.flip / Math.sqrt(k.squash)).toFixed(4) + ',' + (s * k.squash).toFixed(4) + ')');
    e.kodee.setAttribute('opacity', k.visible);
    // Step bubbles follow the characters; the number counts as they pass each tile.
    var kStep = Math.round((k.x - X0) / STEP + MIN_STEP), bStep = Math.max(MIN_STEP, Math.round((b.x - X0) / STEP + MIN_STEP));
    e.tagK.setAttribute("transform", "translate(" + (k.x + k.shake).toFixed(1) + "," + (GROUND + KODEE_TAG_Y + k.y) .toFixed(1) + ")");
    e.tagK.setAttribute("opacity", k.visible);
    e.tagB.setAttribute("transform", "translate(" + (b.x + b.lunge + BUG_TAG_X).toFixed(1) + "," + (GROUND + BUG_TAG_Y) + ")");
    if (kStep !== this._kStep) { this._kStep = kStep; e.tagKText.textContent = kStep; }
    if (bStep !== this._bStep) { this._bStep = bStep; e.tagBText.textContent = bStep; }
    e.rig.setAttribute('transform', 'translate(-75,' + (-139 + k.bob).toFixed(2) + ') rotate(' + k.lean.toFixed(2) + ' 75 139)');
    if (LIMBS) {
    e.legL.setAttribute('transform', 'rotate(' + k.legL.toFixed(2) + ' 64 84)');
    e.legR.setAttribute('transform', 'rotate(' + k.legR.toFixed(2) + ' 76 84)');
    e.armL.setAttribute('transform', 'rotate(' + k.armL.toFixed(2) + ' 35 65)');
    e.armR.setAttribute('transform', 'rotate(' + k.armR.toFixed(2) + ' 107 66)');
    }
    e.face.setAttribute('transform', 'translate(' + k.look.toFixed(2) + ',0)');

    e.bug.setAttribute('transform', 'translate(' + (b.x + b.lunge).toFixed(2) + ',' + (GROUND + 2) + ') scale(' + (0.9 * b.scale).toFixed(3) + ')');
    e.bugBody.setAttribute('transform', 'translate(0,' + b.bob.toFixed(2) + ')');
    e.bugHead.setAttribute('transform', 'rotate(' + b.head.toFixed(2) + ' 28 -40)');
    e.mandU.setAttribute('transform', 'rotate(' + (-b.mouth * 28).toFixed(2) + ' 58 -46)');
    e.mandD.setAttribute('transform', 'rotate(' + (b.mouth * 28).toFixed(2) + ' 55 -32)');
    e.antL.setAttribute('transform', 'rotate(' + (b.ant * 8).toFixed(2) + ' 44 -64)');
    e.antR.setAttribute('transform', 'rotate(' + (-b.ant * 10).toFixed(2) + ' 32 -68)');
    // tripod gait: legs alternate by index parity
    for (var i = 0; i < e.bugLegs.length; i++) {
      var ph = b.legPhase + (i % 2 ? Math.PI : 0) + (i >= 3 ? Math.PI : 0);
      var hip = e.bugLegs[i].firstChild.getAttribute('d').match(/M(-?[\d.]+),(-?[\d.]+)/);
      e.bugLegs[i].setAttribute('transform', 'rotate(' + (Math.sin(ph) * 22).toFixed(2) + ' ' + hip[1] + ' ' + hip[2] + ')');
    }
  };

  // ---------- idle loops ----------
  Scene.prototype.startIdle = function () {
    var k = this.k, b = this.b;
    this.idleTl && this.idleTl.kill();
    var tl = gsap.timeline({ repeat: -1, yoyo: true });
    tl.to(k, { bob: -3, armL: -6, armR: 8, duration: 0.9, ease: 'sine.inOut' }, 0);
    this.idleTl = tl;

    this.bugIdle && this.bugIdle.kill();
    var bt = gsap.timeline({ repeat: -1 });
    bt.to(b, { bob: -4, ant: 1, duration: 0.6, ease: 'sine.inOut' })
      .to(b, { mouth: 1, duration: 0.12, ease: 'power2.out' })
      .to(b, { mouth: 0, duration: 0.18, ease: 'power2.in' })
      .to(b, { mouth: 1, duration: 0.12, ease: 'power2.out' })
      .to(b, { mouth: 0, duration: 0.18, ease: 'power2.in' })
      .to(b, { bob: 0, ant: -1, duration: 0.6, ease: 'sine.inOut' })
      .to(b, { legPhase: '+=1.2', duration: 0.5, ease: 'sine.inOut' }, 0.2);
    this.bugIdle = bt;

    if (this._ambient || REDUCED) return;
    this._ambient = true;
    var gulls = this.el.gulls;
    for (var gi = 0; gi < gulls.length; gi++) {
      gsap.fromTo(gulls[gi], { scaleY: 1 }, { scaleY: -0.4, transformOrigin: "50% 100%", duration: 0.35 + (gi % 3) * 0.08, repeat: -1, yoyo: true, ease: "sine.inOut", delay: gi * 0.13 });
      gsap.to(gulls[gi].parentNode, { x: "+=" + (30 + gi * 7), y: "+=" + (gi % 2 ? 8 : -8), duration: 6 + gi, repeat: -1, yoyo: true, ease: "sine.inOut" });
    }
    if (this.el.flag) gsap.to(this.el.flag, { skewY: 6, duration: 0.5, repeat: -1, yoyo: true, ease: 'sine.inOut', svgOrigin: '0 -120' });
    if (this.el.beam) gsap.to(this.el.beam, { opacity: 0.12, duration: 1.4, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  };

  // Nervous: shaking, sweat, glancing back over the shoulder at the bug.
  Scene.prototype.setNervous = function (on) {
    if (on === this.nervous) return;
    this.nervous = on;
    var k = this.k, e = this.el;
    if (this.nervTl) { this.nervTl.kill(); this.nervTl = null; }
    if (this.sweatTl) { this.sweatTl.kill(); this.sweatTl = null; }
    if (!on) {
      gsap.to(k, { shake: 0, look: 0, flip: 1, lean: 0, duration: 0.25 });
      gsap.to(e.sweat, { opacity: 0, duration: 0.2 });
      return;
    }
    var tl = gsap.timeline({ repeat: -1, repeatDelay: 0.6 });
    tl.to(k, { shake: REDUCED ? 0 : 1.6, duration: 0.05, repeat: 15, yoyo: true, ease: 'none' })      // tremble
      .to(k, { look: -6, duration: 0.15 })                                              // eyes dart back
      .to(k, { flip: -1, duration: 0.18, ease: 'power2.inOut' })                         // turn to look at the bug
      .to(k, { shake: REDUCED ? 0 : 1.2, duration: 0.05, repeat: 9, yoyo: true, ease: 'none' })
      .to(k, { flip: 1, look: 0, duration: 0.18, ease: 'power2.inOut' })
      .to(k, { lean: 4, duration: 0.25, yoyo: true, repeat: 1 });
    this.nervTl = tl;
    gsap.to(e.sweat, { opacity: 1, duration: 0.2 });
    var st = gsap.timeline({ repeat: -1 });
    st.fromTo(e.drops[0], { y: 0, opacity: 1 }, { y: 26, opacity: 0, duration: 0.9, ease: 'power1.in' }, 0)
      .fromTo(e.drops[1], { y: 0, opacity: 1 }, { y: 22, opacity: 0, duration: 0.8, ease: 'power1.in' }, 0.45);
    this.sweatTl = st;
  };

  /** Snap to a state without animation (initial load / reconnect). */
  Scene.prototype.place = function (state) {
    this.k.step = state.player; this.k.x = sx(Math.min(state.player, GOAL));
    this.b.step = state.bug; this.b.x = this.bugX(state.bug);
    gsap.killTweensOf([this.k, this.b, this.cam]);
    var k = this.k, b = this.b;
    k.visible = 1; k.scale = 1; k.squash = 1; k.flip = 1; k.look = 0; k.shake = 0; k.y = 0; k.lean = 0;
    k.legL = k.legR = k.armL = k.armR = k.bob = 0;
    b.lunge = 0; b.scale = 1; b.mouth = 0; b.head = 0; b.bob = 0;
    this.nervous = false;
    if (this.nervTl) { this.nervTl.kill(); this.nervTl = null; }
    if (this.sweatTl) { this.sweatTl.kill(); this.sweatTl = null; }
    gsap.set(this.el.sweat, { opacity: 0 });
    this.startIdle();
    this.cam.x = this.camTarget();
    this.paintTiles();
    this.setNervous(state.status === 'playing' && state.player - state.bug <= 4);
  };

  // Tiles the bug has crawled over turn "corrupted".
  Scene.prototype.paintTiles = function () {
    var bug = this.b.step;
    for (var i = 0; i < this.el.tiles.length; i++) {
      var t = this.el.tiles[i], st = +t.getAttribute('data-step');
      t.setAttribute('fill', st <= bug ? (st % 2 ? C.corrupt : C.corrupt2) : (st % 2 ? C.path : C.path2));
    }
  };

  Scene.prototype.panTo = function (duration) {
    var self = this; // function value: evaluated when the tween starts, not when the timeline is built
    return gsap.to(this.cam, { x: function () { return self.camTarget(); }, duration: duration || 0.6, ease: 'power2.inOut' });
  };

  /** Kodee runs n steps. Returns a timeline. */
  Scene.prototype.runKodee = function (n) {
    var k = this.k, self = this;
    var tl = gsap.timeline({ onStart: function () { self.moving = true; }, onComplete: function () { self.moving = false; } });
    if (n <= 0) { // shrug-ish stumble in place
      tl.to(k, { squash: 0.9, duration: 0.12, yoyo: true, repeat: 1 });
      return tl;
    }
    var to = Math.min(k.step + n, GOAL);
    var dur = Math.max(0.5, 0.32 * (to - k.step));
    var cycles = Math.max(2, Math.round(dur / 0.28));
    var wasNervous = this.nervous;
    tl.call(function () { self.idleTl.pause(); self.setNervous(false); })
      .to(k, { lean: 10, armR: 95, duration: 0.15 })
      .addLabel('run')
      .to(k, { x: sx(to), duration: dur, ease: 'power1.inOut',
        onUpdate: function () { self.cam.x += (self.camTarget() - self.cam.x) * 0.25; } }, 'run')
      .to(k, { keyframes: { legL: [0, 32, 0, -32, 0], legR: [0, -32, 0, 32, 0], armL: [0, -30, 0, 30, 0], armR: [95, 120, 95, 70, 95], bob: LIMBS ? [0, -7, 0, -7, 0] : [0, -16, 0, -16, 0], squash: LIMBS ? [1, 1, 1, 1, 1] : [1, 1.06, 0.9, 1.06, 1] },
        duration: dur / cycles, repeat: cycles - 1, ease: 'none' }, 'run')
      .to(k, { lean: 0, legL: 0, legR: 0, armL: 0, armR: 0, bob: 0, duration: 0.2 })
      .call(function () { k.step = to; self.idleTl.restart(); if (wasNervous) self.nervous = false; });
    return tl;
  };

  /** The bug crawls m steps toward (or onto) Kodee. */
  Scene.prototype.crawlBug = function (m, targetStep) {
    var b = this.b, self = this;
    var tl = gsap.timeline({ onStart: function () { self.moving = true; }, onComplete: function () { self.moving = false; } });
    if (m <= 0) return tl;
    var to = targetStep;
    var dur = 0.45 + 0.28 * m;
    tl.call(function () { self.bugIdle.pause(); })
      .to(b, { head: -6, mouth: 1, duration: 0.15 })
      .addLabel('crawl')
      .to(b, { x: function () { return self.bugX(to); }, duration: dur, ease: 'power2.inOut',
        onUpdate: function () { self.cam.x += (self.camTarget() - self.cam.x) * 0.2; } }, 'crawl')
      .to(b, { legPhase: '+=' + (m * 3.2), duration: dur, ease: 'none' }, 'crawl')
      .to(b, { keyframes: { bob: [0, -6, 0, -6, 0] }, duration: dur, ease: 'none' }, 'crawl')
      .to(b, { mouth: 0, head: 0, duration: 0.2 })
      .call(function () { b.step = to; self.paintTiles(); self.bugIdle.restart(); });
    return tl;
  };

  Scene.prototype.eat = function () {
    var k = this.k, b = this.b, self = this;
    var tl = gsap.timeline();
    tl.call(function () { self.setNervous(false); self.idleTl.pause(); self.bugIdle.pause(); })
      .to(k, { flip: -1, look: -6, duration: 0.15 })
      .to(k, { shake: REDUCED ? 0 : 2.5, duration: 0.04, repeat: 9, yoyo: true })
      .to(b, { lunge: -30, mouth: 1, head: -10, duration: 0.25, ease: 'power2.in' })
      .to(b, { lunge: BUG_REACH, head: 8, duration: 0.18, ease: 'power3.out' })
      .to(k, { squash: 0.3, y: 0, scale: 0.6, duration: 0.18, ease: 'power2.in' }, '<')
      .to(k, { visible: 0, duration: 0.08 })
      .to(b, { keyframes: { mouth: [0, 1, 0, 1, 0] }, duration: 0.6 })
      .to(b, { scale: 1.08, duration: 0.15, yoyo: true, repeat: 1 })
      .call(function () { b.x += b.lunge; b.lunge = 0; }); // stays on Kodee's tile
    return tl;
  };

  Scene.prototype.celebrate = function () {
    var k = this.k, self = this;
    var tl = gsap.timeline();
    tl.call(function () { self.setNervous(false); self.idleTl.pause(); })
      .to(k, { armL: -60, armR: -20, duration: 0.2 })
      .to(k, { y: -60, duration: 0.3, ease: 'power2.out', repeat: 3, yoyo: true })
      .to(k, { armL: 0, armR: 0, duration: 0.2 });
    return tl;
  };

  Scene.prototype.destroy = function () {
    gsap.ticker.remove(this._render);
    window.removeEventListener("resize", this._resize);
    if (this._ro) this._ro.disconnect();
    [this.idleTl, this.bugIdle, this.nervTl, this.sweatTl].forEach(function (t) { t && t.kill(); });
    gsap.killTweensOf([this.k, this.b, this.cam]);
    this.svg.remove();
  };

  window.EdgeScene = { Scene: Scene, MIN_STEP: MIN_STEP, GOAL: GOAL };
})();
