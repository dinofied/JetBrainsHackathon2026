'use strict';

/**
 * Which player a result belongs to: the phone's playerId. The board keeps one entry (the best run) per player.
 * Old results without a playerId count as their own player (their gameId). The only place that decides this.
 */
function identityOf(result) {
  return result.playerId || result.gameId;
}

/** Names are compared trimmed, case-insensitive, with runs of spaces collapsed. */
function nameKey(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** How long a run took (ms). Results missing a start time count as slowest. */
function durationOf(r) {
  return Number.isFinite(r.startedAt) && Number.isFinite(r.finishedAt) ? r.finishedAt - r.startedAt : Infinity;
}

/**
 * Ranking: winners first (fewer turns, then less time from start to win), then everyone else (more turns survived,
 * then higher step). Remaining ties go to the earlier finishedAt. Negative when `a` ranks above `b`.
 */
function compareResults(a, b) {
  const aw = a.status === 'won';
  const bw = b.status === 'won';
  if (aw !== bw) return aw ? -1 : 1;
  if (aw) {
    if (a.turns !== b.turns) return a.turns - b.turns;
    const ad = durationOf(a);
    const bd = durationOf(b);
    if (ad !== bd) return ad < bd ? -1 : 1;
  } else {
    if (a.turns !== b.turns) return b.turns - a.turns;
    if (a.step !== b.step) return b.step - a.step;
  }
  return a.finishedAt - b.finishedAt;
}

/** The current board, kept in memory. Rebuilt from storage at startup, updated on every game end. */
class Leaderboard {
  constructor({ startedAt = Date.now(), identity = identityOf } = {}) {
    this.identity = identity;
    this.reset(startedAt);
  }

  reset(startedAt) {
    this.startedAt = startedAt;
    this.gameIds = new Set();
    this.best = new Map(); // identity -> best result
    this.names = new Map(); // nameKey -> identity that used it first on this board
    this.games = 0;
    this.wins = 0;
    this.sorted = null;
  }

  /** Adds a finished game. Returns false (and changes nothing) for a gameId already on the board. */
  add(result) {
    if (!result || this.gameIds.has(result.gameId)) return false;
    this.gameIds.add(result.gameId);
    this.games++;
    if (result.status === 'won') this.wins++;
    const id = this.identity(result);
    const key = nameKey(result.name);
    if (key && !this.names.has(key)) this.names.set(key, id);
    const prev = this.best.get(id);
    if (!prev || compareResults(result, prev) < 0) {
      this.best.set(id, result);
      this.sorted = null;
    }
    return true;
  }

  ranked() {
    if (!this.sorted) this.sorted = [...this.best.values()].sort(compareResults);
    return this.sorted;
  }

  entries(limit = 10) {
    return this.ranked().slice(0, limit).map((r, i) => ({
      rank: i + 1, name: r.name, status: r.status, step: r.step, turns: r.turns, finishedAt: r.finishedAt,
    }));
  }

  /** The player who owns this name on the current board, or undefined. */
  nameOwner(name) {
    return this.names.get(nameKey(name));
  }

  /** Position (1-based) of this player's best run on the board, or null. */
  rankOf(result) {
    const id = this.identity(result);
    const i = this.ranked().findIndex((r) => this.identity(r) === id);
    return i < 0 ? null : i + 1;
  }
}

module.exports = { Leaderboard, compareResults, identityOf, nameKey };
