'use strict';

/**
 * Which player a result belongs to. The board keeps one entry (the best run) per identity.
 * The only place that decides this, so the identity can change (e.g. a phone-generated playerId) in one spot.
 */
function identityOf(result) {
  return String(result.name ?? '').trim().toLowerCase();
}

/**
 * Ranking: winners first (fewer turns first), then everyone else (higher step first); ties go to the earlier finishedAt.
 * Negative when `a` ranks above `b`.
 */
function compareResults(a, b) {
  const aw = a.status === 'won';
  const bw = b.status === 'won';
  if (aw !== bw) return aw ? -1 : 1;
  if (aw && a.turns !== b.turns) return a.turns - b.turns;
  if (!aw && a.step !== b.step) return b.step - a.step;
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

  /** Position (1-based) of this player's best run on the board, or null. */
  rankOf(result) {
    const id = this.identity(result);
    const i = this.ranked().findIndex((r) => this.identity(r) === id);
    return i < 0 ? null : i + 1;
  }
}

module.exports = { Leaderboard, compareResults, identityOf };
