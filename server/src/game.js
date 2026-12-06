'use strict';
const crypto = require('node:crypto');
const { nameKey } = require('./leaderboard');
const { isInappropriate } = require('./moderation');

const PLAYER_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** The phone's playerId if it is valid, else a new one. */
function playerIdOrNew(playerId) {
  return typeof playerId === 'string' && PLAYER_ID.test(playerId) ? playerId : crypto.randomBytes(16).toString('base64url');
}

class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Bug speed for the given (1-based) turn: 2,2,2,3,3,3,4,4,… */
function bugSpeed(turn) {
  if (turn <= 5) return 2;
  if (turn <= 10) return 3;
  return 4;
}

/**
 * Authoritative game state. All rules live here; HTTP is a thin layer on top.
 *
 * state.turn = number of turns completed (0 before the first answer). The turn being played is turn + 1.
 */
class GameManager {
  constructor({ questions, judge, config, log = console, now = () => Date.now(), random = Math.random,
    storage = null, leaderboard = null }) {
    this.questions = questions;
    this.judge = judge;
    this.config = config;
    this.log = log;
    this.now = now;
    this.random = random;
    this.storage = storage;
    this.leaderboard = leaderboard;
    this.games = new Map();
    this.saveTimer = null;
  }

  /**
   * Restores saved games after a restart. An open question keeps its deadline, but always has at least `restoreMinMs`
   * (10 s) left after the restart, so an answer that failed during the downtime can still be resent in time. Nobody
   * gets a fresh 30 s either.
   */
  restore(saved) {
    const t = this.now();
    for (const s of saved || []) {
      if (!s?.id || this.games.has(s.id)) continue;
      const game = { ...s, playerId: s.playerId || s.id, used: new Set(s.used || []), history: s.history || [] };
      if (game.current) {
        // Not `resolving`: a question that was being judged when the server stopped is open again.
        game.current = {
          questionId: s.current.questionId, text: s.current.text,
          deadline: Math.max(s.current.deadline, t + (this.config.restoreMinMs ?? 10_000)), resolving: false,
          attempts: s.current.attempts || 0,
        };
      }
      this.games.set(game.id, game);
      // A game that ended but whose result line was lost (crash between the two writes) still reaches the board.
      if (game.status !== 'playing' && !game.recorded) this.record(game);
    }
    this.sweep();
    return this.games.size;
  }

  serialize(game) {
    const { current, used, history, lastResult, ...rest } = game;
    // Privacy: what players typed is never written to disk next to their name; only verdicts and moves are kept.
    const noText = (r) => r && (({ answer, ...keep }) => keep)(r);
    return {
      ...rest,
      history: (history || []).map(noText),
      lastResult: noText(lastResult),
      used: [...used],
      current: current && {
        questionId: current.questionId, text: current.text, deadline: current.deadline, attempts: current.attempts || 0,
      },
    };
  }

  /** Something changed: write games.json at most `saveDelayMs` (1 s) later. */
  changed() {
    if (!this.storage || this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flush(), this.config.saveDelayMs ?? 1000);
    this.saveTimer.unref?.();
  }

  /** Writes all games now (also on shutdown). */
  flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.storage) return;
    const onError = (e) => this.log.error?.(`[game] could not save games: ${e.stack || e}`);
    try {
      Promise.resolve(this.storage.saveGames([...this.games.values()].map((g) => this.serialize(g)))).catch(onError);
    } catch (e) {
      onError(e);
    }
  }

  /** Puts a finished game on the board (once per game). */
  record(game) {
    const result = {
      v: 1, gameId: game.id, playerId: game.playerId, name: game.name, status: game.status,
      step: Math.min(game.player, this.config.winStep), turns: game.turn,
      startedAt: game.createdAt, finishedAt: game.updatedAt,
    };
    game.recorded = true;
    if (this.leaderboard && !this.leaderboard.add(result)) return; // already on the board
    if (!this.storage) return;
    const onError = (e) => this.log.error?.(`[game] could not save result of ${game.id}: ${e.stack || e}`);
    try {
      Promise.resolve(this.storage.appendResult(result)).catch(onError);
    } catch (e) {
      onError(e);
    }
  }

  /** Games still playing and active in the last `liveIdleMs` (2 min), most recently active first. */
  live(limit = 5) {
    const since = this.now() - (this.config.liveIdleMs ?? 120_000);
    return [...this.games.values()]
      .filter((g) => g.status === 'playing' && g.updatedAt >= since)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((g) => ({ name: g.name, player: g.player, bug: g.bug, turn: g.turn }));
  }

  /** Position of this game's player on the current board once the game is over, else undefined. */
  rank(game) {
    if (game.status === 'playing' || !this.leaderboard) return undefined;
    return this.leaderboard.rankOf({ gameId: game.id, playerId: game.playerId });
  }

  /** 409 name_taken if another player has this name on the current board or in a game still playing. */
  checkNameFree(name, playerId) {
    const owner = this.leaderboard?.nameOwner(name);
    const key = nameKey(name);
    const playing = [...this.games.values()].some((g) =>
      g.status === 'playing' && g.playerId !== playerId && nameKey(g.name) === key);
    if ((owner !== undefined && owner !== playerId) || playing) throw new HttpError(409, 'name_taken', { name });
  }

  create(name, playerId = playerIdOrNew()) {
    this.checkNameFree(name, playerId);
    this.questions.refresh(true);
    const max = this.config.maxActiveGames || Infinity;
    if (this.games.size >= max) this.sweep();
    if (this.games.size >= max) throw new HttpError(503, 'server_busy');
    const id = crypto.randomBytes(9).toString('base64url');
    const t = this.now();
    const game = {
      id, playerId, name,
      player: this.config.playerStart,
      bug: this.config.bugStart,
      turn: 0,
      status: 'playing',
      used: new Set(),
      current: null, // { questionId, text, deadline, resolving, attempts }
      lastResult: null,
      history: [],
      createdAt: t,
      updatedAt: t,
    };
    this.games.set(id, game);
    this.changed();
    // Player names are never logged.
    this.log.info?.(`[game] ${id} created`);
    return game;
  }

  get(id) {
    const game = this.games.get(id);
    if (!game) throw new HttpError(404, 'game_not_found');
    this.expireIfLate(game);
    return game;
  }

  state(game) {
    return { player: game.player, bug: game.bug, turn: game.turn, status: game.status };
  }

  /** Returns the open question, or issues a new one. Idempotent while a question is open (page refresh). */
  question(id) {
    const game = this.get(id);
    if (game.status !== 'playing') throw new HttpError(409, 'game_over', { state: this.state(game) });
    if (!game.current) game.current = this.issue(game);
    const { questionId, text, deadline } = game.current;
    return { questionId, text, deadline, serverNow: this.now() };
  }

  issue(game) {
    const pool = this.questions.all();
    if (!pool.length) throw new HttpError(503, 'no_questions');
    let fresh = pool.filter((q) => !game.used.has(q.id));
    if (!fresh.length) {
      // Ran out (very long game or tiny question set): allow repeats rather than ending the game,
      // but still never the question just asked.
      this.log.warn?.(`[game] ${game.id} used all ${pool.length} questions; allowing repeats`);
      game.used.clear();
      fresh = pool.filter((q) => q.id !== game.history.at(-1)?.questionId);
      if (!fresh.length) fresh = pool;
    }
    const q = fresh[Math.floor(this.random() * fresh.length)];
    game.used.add(q.id);
    game.updatedAt = this.now();
    this.changed();
    return { questionId: q.id, text: q.text, deadline: this.now() + this.config.answerWindowMs, resolving: false };
  }

  /** If the open question's deadline passed with no answer, resolve it as a timeout. */
  expireIfLate(game) {
    const cur = game.current;
    if (game.status !== 'playing' || !cur || cur.resolving) return;
    if (this.now() > cur.deadline + this.config.deadlineGraceMs) {
      this.resolve(game, { verdict: 'timeout', matched: null, rarity: 0, source: 'deadline' }, '');
    }
  }

  async answer(id, questionId, answerText) {
    const receivedAt = this.now();
    const game = this.games.get(id);
    if (!game) throw new HttpError(404, 'game_not_found');
    if (game.status !== 'playing') throw new HttpError(409, 'game_over', { state: this.state(game) });
    const cur = game.current;
    if (!cur || cur.questionId !== questionId) {
      // Most likely the deadline passed and the turn was already resolved as a timeout.
      const last = game.lastResult;
      if (last && last.questionId === questionId) return publicResult(last, game, this);
      throw new HttpError(409, 'stale_question', { state: this.state(game) });
    }
    if (cur.resolving) throw new HttpError(409, 'already_answering');

    if (receivedAt > cur.deadline + this.config.deadlineGraceMs) {
      return publicResult(
        this.resolve(game, { verdict: 'timeout', matched: null, rarity: 0, source: 'deadline' }, answerText),
        game, this);
    }

    cur.resolving = true;
    let judged;
    try {
      const q = this.questions.get(questionId) || this.findQuestionFallback(questionId);
      judged = q
        ? await this.judge.judge(q, answerText)
        : { verdict: 'incorrect', matched: null, rarity: 0, source: 'question_missing' };
    } catch (e) {
      this.log.error?.(`[game] judge crashed: ${e.stack || e}`);
      judged = { verdict: 'incorrect', matched: null, rarity: 0, source: 'error' };
    } finally {
      cur.resolving = false;
    }
    // Wrong or rejected answers don't end the turn: the player keeps trying until the deadline.
    // Only once the countdown has run out (the frontend POSTs what is typed then) does it count, as a timeout.
    if (judged.verdict !== 'correct') {
      if (receivedAt < cur.deadline && game.current === cur) {
        cur.attempts = (cur.attempts || 0) + 1;
        game.updatedAt = this.now();
        this.changed();
        this.log.info?.(`[game] ${game.id} turn ${game.turn + 1} try ${cur.attempts}: ` +
          `${judged.verdict} (${judged.source}), try again`);
        return {
          verdict: judged.verdict, matched: null, rarity: 0, playerMoved: 0, bugMoved: 0,
          retry: true, deadline: cur.deadline, serverNow: this.now(), state: this.state(game),
        };
      }
      judged = { ...judged, verdict: 'timeout', matched: null, rarity: 0, source: `deadline_${judged.verdict}` };
    }
    // Game could have been cleaned up mid-judge; it's still in memory via `game`, so just resolve it.
    return publicResult(this.resolve(game, judged, answerText), game, this);
  }

  /**
   * The player gives up on the open question. It costs a whole turn: Kodee moves 0 and the bug moves as usual
   * (same as a timeout, but at once and with verdict `skipped`). Idempotent like answer() for a repeated request.
   */
  skip(id, questionId) {
    const game = this.games.get(id);
    if (!game) throw new HttpError(404, 'game_not_found');
    if (game.status !== 'playing') throw new HttpError(409, 'game_over', { state: this.state(game) });
    const cur = game.current;
    if (!cur || cur.questionId !== questionId) {
      const last = game.lastResult;
      if (last && last.questionId === questionId) return publicResult(last, game, this);
      throw new HttpError(409, 'stale_question', { state: this.state(game) });
    }
    if (cur.resolving) throw new HttpError(409, 'already_answering');
    const late = this.now() > cur.deadline + this.config.deadlineGraceMs;
    const judged = late
      ? { verdict: 'timeout', matched: null, rarity: 0, source: 'deadline' }
      : { verdict: 'skipped', matched: null, rarity: 0, source: 'skip' };
    return publicResult(this.resolve(game, judged, ''), game, this);
  }

  /**
   * The player restarts: the game in progress is dropped without a board entry, which also frees the name for the
   * new game. A finished game is left alone (its result is already on the board).
   */
  abandon(id) {
    const game = this.games.get(id);
    if (!game) return { abandoned: false };
    if (game.status !== 'playing') return { abandoned: false, state: this.state(game) };
    this.games.delete(id);
    this.changed();
    this.log.info?.(`[game] ${id} abandoned at turn ${game.turn}`);
    return { abandoned: true };
  }

  findQuestionFallback(id) {
    return this.questions.all().find((q) => q.id === id);
  }

  /** Applies a verdict: move player, check win, move bug, check eaten. */
  resolve(game, judged, answerText) {
    const cur = game.current;
    const turn = game.turn + 1;
    // A JetBrains answer moves one extra step on top of its rarity (so up to 7).
    const jetbrainsBonus = judged.verdict === 'correct' && judged.jetbrains === true ? 1 : 0;
    const playerMoved = judged.verdict === 'correct' ? judged.rarity + jetbrainsBonus : 0;
    game.player += playerMoved;
    let bugMoved = 0;
    if (game.player >= this.config.winStep) {
      game.status = 'won';
    } else {
      bugMoved = bugSpeed(turn);
      game.bug += bugMoved;
      if (game.bug >= game.player) game.status = 'eaten';
    }
    game.turn = turn;
    game.current = null;
    game.updatedAt = this.now();
    const result = {
      questionId: cur.questionId,
      answer: shownAnswer(answerText, judged.source === 'deadline_rejected' ? 'rejected' : judged.verdict),
      verdict: judged.verdict,
      matched: judged.matched ?? null,
      rarity: judged.verdict === 'correct' ? judged.rarity : 0,
      jetbrainsBonus,
      playerMoved,
      bugMoved,
      source: judged.source,
      judgeMs: judged.ms ?? 0,
      wrongTries: cur.attempts || 0,
    };
    game.lastResult = result;
    game.history.push(result);
    if (game.status !== 'playing') this.record(game);
    this.changed();
    // Answer text is never logged (players type free text, which may be personal).
    this.log.info?.(`[game] ${game.id} turn ${turn}: ${result.verdict} r${result.rarity} ` +
      `(${result.source}, ${result.judgeMs}ms) player ${game.player} bug ${game.bug} ${game.status}`);
    return result;
  }

  sweep() {
    // Finished games go after finishedGameTtlMs, idle ones after gameTtlMs. Their result is already on the board
    // (results.jsonl), so rank is unaffected; changed() rewrites games.json without them.
    const now = this.now();
    const cutoff = now - this.config.gameTtlMs;
    const doneCutoff = now - (this.config.finishedGameTtlMs ?? this.config.gameTtlMs);
    let removed = 0;
    for (const [id, g] of this.games) {
      if (g.updatedAt < cutoff || (g.status !== 'playing' && g.updatedAt < doneCutoff)) {
        this.games.delete(id);
        removed++;
      }
    }
    if (removed) this.changed();
  }
}

/**
 * Answer text for logs and history (also saved in games.json): capped at 100 characters, but never the text of a
 * rejected (inappropriate) answer. Late answers are never judged, so they go through the word filter here.
 */
function shownAnswer(text, verdict) {
  if (verdict === 'rejected' || isInappropriate(String(text ?? ''))) return '[rejected answer hidden]';
  return String(text ?? '').slice(0, 100);
}

function publicResult(r, game, mgr) {
  return {
    verdict: r.verdict,
    matched: r.matched,
    rarity: r.rarity,
    jetbrainsBonus: r.jetbrainsBonus || 0,
    playerMoved: r.playerMoved,
    bugMoved: r.bugMoved,
    // Shown after every finished turn, whatever the verdict. null when the question has none.
    funFact: mgr.questions.get(r.questionId)?.funFact ?? null,
    state: mgr.state(game),
  };
}

module.exports = { GameManager, HttpError, bugSpeed, publicResult, playerIdOrNew };
