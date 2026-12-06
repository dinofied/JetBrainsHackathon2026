/* Edge Case — screen flow: name → question (30 s) → result → … → win / eaten.
 * The server is the source of truth: positions come only from `state`, the countdown only
 * from `deadline`. The scene just animates between server states. */
(function () {
  'use strict';

  var api = window.EdgeApi;
  var GOAL = 30, MIN = -5, NERVOUS_GAP = 4;
  var LS_GAME = 'edgecase.gameId', LS_NAME = 'edgecase.name', LS_PLAYER = 'edgecase.playerId';
  var RARITY = ['', 'Hello World', 'Boilerplate', 'Design Pattern', 'Race Condition', 'Legacy Code', 'EDGE CASE!'];
  var RARITY_COLOR = ['', '#9AA3B8', '#2FCB7E', '#2F7BFF', '#A45BFF', '#FF8A1F', '#FE2857'];
  var VERDICT = { correct: 'Correct!', incorrect: 'Not quite', rejected: 'Rejected', timeout: "Time's up!" };
  // Prizes (contract "Rewards"): the server picks one per finished game.
  var PRIZE = {
    plushie: { name: 'Kodee plushie!', img: 'assets/kodee/kodee-regular.svg' },
    pin: { name: 'JetBrains pin', icon: '📌' },
    sticker2: { name: '2 stickers', icon: '✨' },
    sticker: { name: 'A sticker', icon: '✨' }
  };
  var PRIZE_SHORT = { plushie: 'Kodee plushie', pin: 'JetBrains pin' };
  var REWARD_POLL_MS = 10000;

  var $ = function (id) { return document.getElementById(id); };
  var ui = {
    sName: $('screen-name'), sGame: $('screen-game'), sEnd: $('screen-end'),
    nameForm: $('name-form'), nameInput: $('name-input'), nameErr: $('name-error'), nameGo: $('name-go'),
    hudName: $('hud-name'), hudTurn: $('hud-turn'), hudGap: $('hud-gap'),
    mmKodee: $('mm-kodee'), mmBug: $('mm-bug'), mmDanger: $('mm-danger'),
    sceneHost: $('scene'),
    aForm: $('answer-form'), qText: $('q-text'), aInput: $('answer-input'), aGo: $('answer-go'), aFeedback: $('a-feedback'),
    timer: $('timer'), timerFg: $('timer-fg'), timerText: $('timer-text'),
    result: $('result'), rVerdict: $('r-verdict'), rAnswer: $('r-answer'), rRarity: $('r-rarity'), rPips: $('r-pips'),
    rRarityLabel: $('r-rarity-label'), rKodee: $('r-kodee'), rBug: $('r-bug'), nextGo: $('next-go'),
    panelMsg: $('panel-msg'),
    endImg: $('end-img'), endTitle: $('end-title'), endText: $('end-text'), endRank: $('end-rank'), againGo: $('again-go'), confetti: $('confetti'),
    reward: $('reward'), rewardIcon: $('reward-icon'), rewardName: $('reward-name'), rewardCode: $('reward-code'),
    rewardHow: $('reward-how'), rewardMissed: $('reward-missed'),
    toast: $('toast')
  };

  var game = { id: null, name: '', state: null, question: null, answering: false, timerRaf: 0, timedOut: false, reward: null };
  var scene = null;
  // A player is this phone: the server issues a playerId with the first game and we send it with every new game,
  // so the name stays ours on the board. If storage fails (private mode), it lasts for this page load.
  var playerId = null;
  try { playerId = localStorage.getItem(LS_PLAYER); } catch (e) { /* no storage */ }

  // ---------- helpers ----------
  function show(screen) {
    [ui.sName, ui.sGame, ui.sEnd].forEach(function (s) { s.hidden = s !== screen; });
    if (screen === ui.sGame) {
      if (!scene) scene = new window.EdgeScene.Scene(ui.sceneHost);
      else scene.resize();
    }
  }
  function panel(which) {
    ui.aForm.hidden = which !== 'question';
    ui.result.hidden = which !== 'result';
    ui.panelMsg.hidden = which !== 'msg';
  }
  function msg(text) { ui.panelMsg.textContent = text; panel('msg'); }
  var toastTimer = 0;
  function toast(text, ms) {
    ui.toast.textContent = text; ui.toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { ui.toast.hidden = true; }, ms || 3500);
  }
  function code(e) { return (e && e.data && e.data.error) || (e && e.message) || 'error'; }
  function isNetwork(e) { return !e || !e.status; }

  function updateHud(state, questionOpen) {
    ui.hudTurn.textContent = state.turn + (questionOpen ? 1 : 0) || 1;
    var gap = state.player - state.bug;
    ui.hudGap.textContent = state.status === 'playing' ? 'Bug ' + gap + (gap === 1 ? ' step' : ' steps') + ' behind' : 'Step ' + state.player;
    ui.hudGap.classList.toggle('danger', state.status === 'playing' && gap <= NERVOUS_GAP);
    var pct = function (s) { return (Math.max(MIN, Math.min(GOAL, s)) - MIN) / (GOAL - MIN) * 100; };
    var track = 'calc((100% - 22px) * ';
    ui.mmKodee.style.left = track + pct(state.player) / 100 + ')';
    ui.mmBug.style.left = track + pct(state.bug) / 100 + ')';
    ui.mmDanger.style.width = pct(state.bug) + '%';
  }

  // ---------- name ----------
  function showName(err) {
    stopTimer();
    show(ui.sName);
    ui.nameInput.value = localStorage.getItem(LS_NAME) || ui.nameInput.value || '';
    ui.nameErr.hidden = !err; ui.nameErr.textContent = err || '';
    ui.nameGo.disabled = false;
  }

  ui.nameForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var name = ui.nameInput.value.trim();
    if (!name) { ui.nameInput.focus(); return; }
    ui.nameGo.disabled = true; ui.nameErr.hidden = true;
    api.createGame(name, playerId).then(function (res) {
      if (res.playerId) {
        playerId = res.playerId;
        try { localStorage.setItem(LS_PLAYER, playerId); } catch (e) { /* keep it in memory */ }
      }
      game.id = res.gameId; game.name = name; game.state = res.state;
      localStorage.setItem(LS_GAME, res.gameId);
      localStorage.setItem(LS_NAME, name);
      startGameScreen(res.state);
      loadQuestion(true);
    }).catch(function (e) {
      ui.nameGo.disabled = false;
      var c = code(e);
      ui.nameErr.textContent = c === 'name_taken' ? name + ' is already on the board. Add an initial, like ' + name + ' P.'
        : c === 'name_rejected' ? 'That name isn’t allowed. Please pick another one.'
        : isNetwork(e) ? 'Can’t reach the game server. Check the Wi-Fi and try again.'
        : c === 'no_questions' ? 'No questions are loaded on the server yet. Ask the booth staff.'
        : 'Something went wrong (' + c + '). Try again.';
      ui.nameErr.hidden = false;
      if (c === 'name_taken') ui.nameInput.focus();
    });
  });

  function startGameScreen(state) {
    show(ui.sGame);
    ui.hudName.textContent = game.name || 'Player';
    scene.place(state);
    updateHud(state, false);
  }

  // ---------- question ----------
  function loadQuestion(fresh) {
    msg('Getting your question…');
    api.getQuestion(game.id).then(function (q) { showQuestion(q, fresh); }).catch(handleError(function () { loadQuestion(fresh); }));
  }

  function showQuestion(q, fresh) {
    game.question = q; game.answering = false; game.timedOut = false;
    ui.qText.textContent = q.text;
    ui.aInput.value = ''; ui.aInput.disabled = false; ui.aGo.disabled = false;
    ui.aFeedback.hidden = true; ui.aFeedback.textContent = '';
    panel('question');
    updateHud(game.state, true);
    api.syncDeadline(q.deadline, fresh);
    startTimer();
    // Focus opens the phone keyboard; do it right away so no time is lost.
    setTimeout(function () { ui.aInput.focus({ preventScroll: true }); }, 50);
  }

  var CIRC = 119.4;
  function startTimer() {
    stopTimer();
    var total = 30000;
    var tick = function () {
      var left = game.question.deadline - api.serverNow();
      var secs = Math.max(0, Math.ceil(left / 1000));
      ui.timerText.textContent = secs;
      ui.timerFg.style.strokeDashoffset = (CIRC * (1 - Math.max(0, Math.min(1, left / total)))).toFixed(1);
      ui.timer.classList.toggle('warn', left <= 10000 && left > 5000);
      ui.timer.classList.toggle('crit', left <= 5000);
      if (left <= 0) { game.timerRaf = 0; timeUp(); return; }
      game.timerRaf = requestAnimationFrame(tick);
    };
    tick();
  }
  function stopTimer() { if (game.timerRaf) cancelAnimationFrame(game.timerRaf); game.timerRaf = 0; }

  function timeUp() {
    if (game.answering) return;
    game.timedOut = true;
    submit(); // server answers "timeout" and moves the bug; we animate that
  }

  ui.aForm.addEventListener('submit', function (ev) { ev.preventDefault(); submit(); });

  function submit() {
    if (game.answering || !game.question) return;
    var answer = ui.aInput.value.trim();
    if (!answer && !game.timedOut) { ui.aInput.focus({ preventScroll: true }); return; } // nothing typed yet
    game.answering = true;
    // Keep the input enabled while judging: disabling it would close the phone keyboard before a retry.
    ui.aGo.disabled = true;
    if (game.timedOut) ui.aInput.disabled = true;
    var q = game.question;
    api.answer(game.id, q.questionId, answer).then(function (res) {
      if (res.retry) { tryAgain(q, answer, res); return; }
      ui.aInput.disabled = true;
      ui.aInput.blur();
      stopTimer();
      game.question = null;
      showResult(res);
    }).catch(function (e) {
      var c = code(e);
      if (c === 'already_answering') return; // a duplicate request is in flight; its result will come
      game.answering = false;
      if (isNetwork(e)) {
        toast('Connection hiccup, retrying…');
        setTimeout(function () { if (game.question === q) submit(); }, 1200);
        return;
      }
      handleError(function () { loadQuestion(false); })(e);
    });
  }

  // Wrong or rejected answer before the deadline: the turn stays open, the player types another one.
  function tryAgain(q, answer, res) {
    game.answering = false;
    if (game.question !== q) return;
    if (game.timedOut || api.serverNow() >= q.deadline) {
      // The countdown ended while this answer was being judged: ask the server for the timeout result.
      game.timedOut = true;
      setTimeout(function () { if (game.question === q) submit(); }, 250);
      return;
    }
    ui.aFeedback.textContent = res.verdict === 'rejected'
      ? 'That answer doesn’t count. Try again!'
      : '“' + answer + '” is wrong. Try again!';
    ui.aFeedback.hidden = false;
    if (ui.aInput.value.trim() === answer) ui.aInput.value = '';
    ui.aGo.disabled = false;
    ui.aInput.focus({ preventScroll: true });
    gsap.fromTo(ui.aForm, { x: -8 }, { x: 0, duration: 0.4, ease: 'elastic.out(1,0.3)' });
  }

  // ---------- result ----------
  function showResult(res) {
    var prev = game.state;
    game.state = res.state;
    ui.rVerdict.textContent = VERDICT[res.verdict] || res.verdict;
    ui.rVerdict.className = 'r-verdict ' + res.verdict;
    ui.rAnswer.textContent = res.verdict === 'correct' && res.matched ? '“' + res.matched + '”'
      : res.verdict === 'rejected' ? 'That answer doesn’t count.'
      : res.verdict === 'timeout' ? 'No answer in 30 seconds.' : 'That one doesn’t fit.';
    var r = res.verdict === 'correct' ? res.rarity : 0;
    ui.rRarity.hidden = !r;
    var pips = ui.rPips.children;
    for (var i = 0; i < pips.length; i++) pips[i].style.background = i < r ? RARITY_COLOR[r] : '';
    ui.rRarityLabel.textContent = RARITY[r] || '';
    ui.rRarityLabel.style.color = RARITY_COLOR[r] || '';
    ui.rKodee.textContent = '+' + res.playerMoved;
    ui.rBug.textContent = '+' + res.bugMoved;
    ui.nextGo.disabled = true;
    ui.nextGo.textContent = 'Next question';
    panel('result');
    gsap.fromTo(ui.result, { y: 30, scale: 0.94 }, { y: 0, scale: 1, duration: 0.35, ease: 'back.out(2)' });
    if (r >= 5) gsap.fromTo(ui.rRarity, { scale: 0.6 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1,0.4)' });
    animateTurn(prev, res);
  }

  function animateTurn(prev, res) {
    var s = res.state;
    var tl = gsap.timeline();
    // Keep the scene in sync with the server even if a previous animation was cut short.
    scene.place(prev);
    tl.add(scene.runKodee(res.playerMoved));
    tl.call(function () { updateHud({ player: s.player, bug: prev.bug, turn: s.turn, status: 'playing' }, false); });
    if (res.bugMoved > 0) tl.add(scene.crawlBug(res.bugMoved, s.bug), '+=0.1');
    tl.call(function () { updateHud(s, false); });
    if (s.status === 'playing') tl.add(scene.panTo(0.4));
    if (s.status === 'won') {
      tl.add(scene.celebrate()).call(function () { endScreen(s); }, null, '+=0.2');
    } else if (s.status === 'eaten') {
      tl.add(scene.eat()).call(function () { endScreen(s); }, null, '+=0.3');
    } else {
      tl.call(function () {
        scene.setNervous(s.player - s.bug <= NERVOUS_GAP);
        ui.nextGo.disabled = false;
      });
    }
  }

  ui.nextGo.addEventListener('click', function () {
    ui.nextGo.disabled = true;
    loadQuestion(true);
  });

  // ---------- end ----------
  // The finished game stays in localStorage until "Play again", so a reload brings back a prize code not yet collected.
  function endScreen(state) {
    stopTimer();
    var won = state.status === 'won';
    ui.sEnd.classList.toggle('won', won);
    ui.sEnd.classList.toggle('eaten', !won);
    ui.endImg.src = won ? 'assets/kodee/kodee-jumping.svg' : 'assets/kodee/kodee-broken-hearted.png';
    ui.endImg.alt = won ? 'Kodee jumping for joy' : 'Kodee, heartbroken';
    ui.endTitle.textContent = won ? 'You made it!' : 'Eaten by the bug!';
    ui.endText.textContent = won
      ? 'Kodee reached the lighthouse in ' + state.turn + ' question' + (state.turn === 1 ? '' : 's') + '. Nice edge cases!'
      : 'Kodee got to step ' + state.player + ' of 30 in ' + state.turn + ' question' + (state.turn === 1 ? '' : 's') + '. Rarer answers = bigger leaps.';
    showExtras(game.id);
    show(ui.sEnd);
    gsap.fromTo('.end-card > *', { y: 40, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.08, duration: 0.45, ease: 'back.out(1.8)' });
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (won && !reduced) confetti();
    else if (reduced) { /* static end screen */ } else gsap.fromTo(ui.endImg, { rotation: -6 }, { rotation: 6, duration: 0.12, repeat: 7, yoyo: true, ease: 'sine.inOut', onComplete: function () { gsap.set(ui.endImg, { rotation: 0 }); } });
  }

  // "You're #4 on the board!" and the prize: the server adds `rank` and `reward` to GET /api/game/:id once the game is over.
  var rewardTimer = 0;
  function showExtras(id) {
    ui.endRank.hidden = true;
    clearTimeout(rewardTimer);
    showReward(null);
    if (!id) return;
    api.getGame(id).then(function (res) {
      if (!res || game.id !== id) return;
      if (res.rank) {
        ui.endRank.textContent = 'You’re #' + res.rank + ' on the board!';
        ui.endRank.hidden = false;
        gsap.fromTo(ui.endRank, { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.2)' });
      }
      if (res.reward) {
        showReward(res.reward);
        gsap.fromTo(ui.reward, { y: 30, scale: 0.9, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2)' });
        pollReward(id);
      }
    }).catch(function () { /* no rank, no prize card */ });
  }

  // While a code waits for the staff, refresh it: "Collected" once handed over, minutes left otherwise.
  function pollReward(id) {
    clearTimeout(rewardTimer);
    var r = game.reward;
    if (!r || !r.code || r.status !== 'reserved') return;
    rewardTimer = setTimeout(function () {
      if (game.id !== id || ui.sEnd.hidden) return;
      api.getGame(id).then(function (res) {
        if (game.id !== id) return;
        if (res && res.reward) showReward(res.reward);
        pollReward(id);
      }, function () { pollReward(id); });
    }, REWARD_POLL_MS);
  }

  function showReward(r) {
    game.reward = r;
    ui.sEnd.classList.toggle('has-reward', !!r);
    ui.reward.hidden = !r;
    if (!r) return;
    var prize = PRIZE[r.tier] || { name: r.tier, icon: '🎁' };
    ui.rewardIcon.textContent = '';
    if (prize.img) {
      var img = document.createElement('img');
      img.src = prize.img; img.alt = '';
      ui.rewardIcon.appendChild(img);
    } else ui.rewardIcon.textContent = prize.icon;
    ui.rewardName.textContent = prize.name;
    ui.reward.classList.toggle('given', r.status === 'given');
    ui.reward.classList.toggle('expired', r.status === 'expired');
    ui.rewardCode.hidden = !r.code;
    ui.rewardCode.textContent = r.code || '';
    if (!r.code) ui.rewardHow.textContent = 'Show this screen at the booth to get it.';
    else if (r.status === 'given') ui.rewardHow.textContent = 'Collected. Enjoy!';
    else if (r.status === 'expired') ui.rewardHow.textContent = 'This code has expired. Ask the booth staff.';
    else {
      var min = Math.max(1, Math.ceil((r.expiresAt - api.serverNow()) / 60000));
      ui.rewardHow.textContent = 'Show this code at the booth within ' + min + ' min.';
    }
    var missed = missedText(r.missed);
    ui.rewardMissed.hidden = !missed;
    ui.rewardMissed.textContent = missed;
  }

  function missedText(m) {
    if (!m) return '';
    var name = PRIZE_SHORT[m.tier] || m.tier;
    if (m.reason === 'too_slow') return 'Win in ' + m.maxTurns + ' questions or fewer to get a Kodee plushie!';
    if (m.reason === 'already_got') return 'You already got a ' + name + ' today, so here’s the next prize.';
    if (m.reason === 'stock') {
      if (!m.nextUnlockAt) return 'No ' + name + 's left today, sorry!';
      var min = Math.ceil((m.nextUnlockAt - api.serverNow()) / 60000);
      return min > 0
        ? 'Every ' + name + ' is taken right now. The next one unlocks in ' + min + ' min. Play again!'
        : 'A new ' + name + ' just unlocked. Play again!';
    }
    return '';
  }

  function confetti() {
    ui.confetti.innerHTML = '';
    var colors = ['#FFC93C', '#FE2857', '#2FCB7E', '#18C6B5', '#FFFFFF', '#FF8A1F'];
    var w = ui.sEnd.clientWidth, h = ui.sEnd.clientHeight;
    for (var i = 0; i < 46; i++) {
      var p = document.createElement('i');
      p.style.background = colors[i % colors.length];
      p.style.left = (Math.random() * w) + 'px';
      ui.confetti.appendChild(p);
      gsap.to(p, { y: h + 40, x: '+=' + (Math.random() * 120 - 60), rotation: Math.random() * 720 - 360,
        duration: 1.8 + Math.random() * 1.6, delay: Math.random() * 0.8, ease: 'power1.in' });
    }
  }

  ui.againGo.addEventListener('click', function () {
    try { localStorage.removeItem(LS_GAME); } catch (e) { /* no storage */ }
    clearTimeout(rewardTimer);
    game.id = null; game.state = null; game.reward = null;
    ui.confetti.innerHTML = '';
    showName();
    ui.nameInput.focus();
  });

  // ---------- errors ----------
  function handleError(retry) {
    return function (e) {
      var c = code(e);
      var st = e && e.data && e.data.state;
      if (c === 'game_not_found') { localStorage.removeItem(LS_GAME); showName('That game has expired. Start a new run!'); return; }
      if (c === 'game_over' && st) { game.state = st; scene.place(st); endScreen(st); return; }
      if (c === 'stale_question') { if (st) { game.state = st; scene.place(st); updateHud(st, false); } loadQuestion(false); return; }
      if (c === 'no_questions') { msg('No more questions available right now. Ask the booth staff!'); return; }
      if (isNetwork(e)) { msg('Can’t reach the server. Retrying…'); setTimeout(retry, 2000); return; }
      msg('Something went wrong (' + c + '). Retrying…'); setTimeout(retry, 2500);
    };
  }

  // ---------- boot / reconnect ----------
  function boot() {
    var id = localStorage.getItem(LS_GAME);
    if (!id) { showName(); return; }
    api.getGame(id).then(function (res) {
      var st = res.state;
      game.id = id; game.state = st; game.name = res.name || localStorage.getItem(LS_NAME) || 'Player';
      if (st.status !== 'playing') {
        // A prize code still waiting for the staff comes back after a reload; otherwise start fresh.
        var r = res.reward;
        if (r && r.code && r.status === 'reserved') { endScreen(st); return; }
        localStorage.removeItem(LS_GAME); showName(); return;
      }
      startGameScreen(st);
      if (res.question) showQuestion(res.question, false);
      else if (res.lastResult && st.turn > 0) {
        // Reloaded on the result screen: show it again, already applied.
        showResultStatic(res.lastResult);
      } else loadQuestion(false);
    }).catch(function (e) {
      if (isNetwork(e)) { showName('Can’t reach the game server. Check the Wi-Fi.'); return; }
      localStorage.removeItem(LS_GAME); showName();
    });
  }

  function showResultStatic(res) {
    ui.rVerdict.textContent = VERDICT[res.verdict] || res.verdict;
    ui.rVerdict.className = 'r-verdict ' + res.verdict;
    ui.rAnswer.textContent = res.matched ? '“' + res.matched + '”' : '';
    var r = res.verdict === 'correct' ? res.rarity : 0;
    ui.rRarity.hidden = !r;
    for (var i = 0; i < ui.rPips.children.length; i++) ui.rPips.children[i].style.background = i < r ? RARITY_COLOR[r] : '';
    ui.rRarityLabel.textContent = RARITY[r] || ''; ui.rRarityLabel.style.color = RARITY_COLOR[r] || '';
    ui.rKodee.textContent = '+' + res.playerMoved; ui.rBug.textContent = '+' + res.bugMoved;
    ui.nextGo.disabled = false;
    panel('result');
  }

  // ---------- keyboard-aware layout ----------
  // iOS Safari doesn't shrink the layout viewport when the keyboard opens; Android may or may not.
  // Sizing #app to visualViewport keeps the countdown and answer field above the keyboard everywhere.
  var appEl = document.getElementById('app');
  function fitViewport() {
    var vv = window.visualViewport;
    var h = vv ? vv.height : window.innerHeight;
    appEl.style.height = h + 'px';
    appEl.classList.toggle('compact', h < 560);
    if (vv && (window.scrollY || vv.offsetTop)) window.scrollTo(0, 0);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }
  window.addEventListener('resize', fitViewport);
  fitViewport();

  if (api.isMock) toast('Offline demo mode (mock server)', 2500);
  boot();
})();
