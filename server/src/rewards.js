'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { writeAtomic } = require('./storage');

/**
 * Physical rewards (contract: "Rewards" in COORDINATION.md). Every finished game gets one, chosen once at game end:
 *   plushie   won in <= plushie.maxTurns turns, one per player per day, released through the day
 *   pin       won, one per player per day, released through the day
 *   sticker2  won, or reached stickerBonusStep
 *   sticker   everyone else
 * Pins and plushies are reserved with a claim code at game end, so two winners can't both get the last one. Staff mark
 * the code given; a reservation not given within claimMinutes expires and goes back to the pool.
 *
 * Config: server/data/rewards.json (created with DEFAULTS when missing, re-read when it changes, last good kept when it
 * doesn't parse). Reservations and hand-overs are appended to rewards-ledger.jsonl via the storage; expiry follows from
 * the time, so it needs no line.
 */
const DEFAULTS = Object.freeze({
  opensAt: '10:00',
  closesAt: '18:00',
  plushie: { perDay: 10, maxTurns: 7 },
  pin: { perDay: 100 },
  stickerBonusStep: 15,
  claimMinutes: 30,
});
const LIMITED = ['plushie', 'pin'];
// No 0/O or 1/I, so a code read off a phone across the booth can't be misread.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CONFIG_CHECK_MS = 2_000;

class Rewards {
  constructor({ file, storage = null, log = console, now = () => Date.now(), random = crypto.randomInt }) {
    this.file = file;
    this.storage = storage;
    this.log = log;
    this.now = now;
    this.randomInt = random;
    this.config = clone(DEFAULTS);
    this.configMtime = null;
    this.configCheckedAt = -Infinity;
    this.claims = new Map(); // code -> { code, day, tier, gameId, playerId, name, reservedAt, expiresAt, givenAt }
    this.byGame = new Map(); // gameId -> claim
  }

  /** Rebuilds claims from the ledger (startup). */
  async load() {
    this.reloadConfig(true);
    const events = this.storage ? await this.storage.loadRewardEvents() : [];
    for (const e of events) this.apply(e);
    return this.claims.size;
  }

  apply(e) {
    if (e?.event === 'reserved' && typeof e.code === 'string' && LIMITED.includes(e.tier) && !this.claims.has(e.code)) {
      const claim = {
        code: e.code, day: e.day, tier: e.tier, gameId: e.gameId, playerId: e.playerId, name: e.name,
        reservedAt: e.at, expiresAt: e.expiresAt, givenAt: null,
      };
      this.claims.set(claim.code, claim);
      if (claim.gameId) this.byGame.set(claim.gameId, claim);
    } else if (e?.event === 'given' && this.claims.has(e.code)) {
      this.claims.get(e.code).givenAt = e.at;
    }
  }

  record(e) {
    this.apply(e);
    if (!this.storage) return;
    const onError = (err) => this.log.error?.(`[rewards] could not save ${e.event} ${e.code}: ${err.stack || err}`);
    try {
      Promise.resolve(this.storage.appendRewardEvent(e)).catch(onError);
    } catch (err) {
      onError(err);
    }
  }

  /** Re-reads rewards.json when it changed (checked at most every 2 s). Missing → written with the defaults. */
  reloadConfig(force = false) {
    const t = this.now();
    if (!this.file || (!force && t - this.configCheckedAt < CONFIG_CHECK_MS)) return this.config;
    this.configCheckedAt = t;
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch {
      try {
        writeAtomic(this.file, JSON.stringify(DEFAULTS, null, 2) + '\n');
        this.log.info?.(`[rewards] created ${path.basename(this.file)} with the defaults`);
      } catch (e) {
        this.log.warn?.(`[rewards] could not create ${path.basename(this.file)}: ${e.code || e.message}`);
      }
      return this.config;
    }
    if (!force && stat.mtimeMs === this.configMtime) return this.config;
    this.configMtime = stat.mtimeMs;
    try {
      this.config = parseConfig(JSON.parse(fs.readFileSync(this.file, 'utf8')));
      this.log.info?.(`[rewards] config: ${this.config.opensAt}–${this.config.closesAt}, ` +
        `${this.config.plushie.perDay} plushies (≤${this.config.plushie.maxTurns} turns), ${this.config.pin.perDay} pins per day`);
    } catch (e) {
      this.log.warn?.(`[rewards] ${path.basename(this.file)} ignored (${e.message}); keeping the last good config`);
    }
    return this.config;
  }

  /** Opening and closing time (epoch ms) of the day `t` falls in, server local time. */
  hours(t) {
    const c = this.config;
    return { open: atTime(t, c.opensAt), close: atTime(t, c.closesAt) };
  }

  /**
   * Release schedule: the first item unlocks at opening, then one more every (closing − opening) / perDay; everything
   * is unlocked from closing on. Returns { unlocked, nextUnlockAt } (nextUnlockAt null once all are unlocked).
   */
  schedule(tier, t = this.now()) {
    const perDay = this.config[tier].perDay;
    const { open, close } = this.hours(t);
    if (perDay <= 0) return { unlocked: 0, nextUnlockAt: null };
    if (t < open) return { unlocked: 0, nextUnlockAt: open };
    if (t >= close) return { unlocked: perDay, nextUnlockAt: null };
    const span = close - open;
    const unlocked = Math.min(perDay, Math.floor(perDay * (t - open) / span) + 1);
    return { unlocked, nextUnlockAt: unlocked < perDay ? open + Math.ceil(unlocked * span / perDay) : null };
  }

  /** Claims of one tier today that still hold stock (reserved and not expired, or given). */
  holding(tier, day, t) {
    let reserved = 0;
    let given = 0;
    for (const c of this.claims.values()) {
      if (c.day !== day || c.tier !== tier) continue;
      if (c.givenAt) given++;
      else if (t <= c.expiresAt) reserved++;
    }
    return { reserved, given };
  }

  stock(tier, t = this.now()) {
    const day = dayKey(t);
    const { unlocked, nextUnlockAt } = this.schedule(tier, t);
    const { reserved, given } = this.holding(tier, day, t);
    const perDay = this.config[tier].perDay;
    return {
      unlocked, reserved, given,
      left: Math.max(0, perDay - reserved - given),
      available: Math.max(0, unlocked - reserved - given),
      nextUnlockAt,
    };
  }

  /** True if this player already holds (reserved or given) one of this tier today. */
  hasToday(tier, playerId, t) {
    const day = dayKey(t);
    for (const c of this.claims.values()) {
      if (c.day === day && c.tier === tier && c.playerId === playerId && (c.givenAt || t <= c.expiresAt)) return true;
    }
    return false;
  }

  /**
   * Picks the reward for a finished game (once per game: a second call returns the first answer). Returns the stored
   * form, kept on the game: { tier, code, missed }.
   */
  award({ gameId, playerId, name, status, step, turns }) {
    const existing = this.byGame.get(gameId);
    if (existing) return { tier: existing.tier, code: existing.code, missed: null };
    const c = this.reloadConfig();
    const t = this.now();
    const won = status === 'won';
    const stickers = won || step >= c.stickerBonusStep ? 'sticker2' : 'sticker';
    if (!won) return { tier: stickers, code: null, missed: null };

    let missed = null;
    for (const tier of LIMITED) {
      if (tier === 'plushie' && turns > c.plushie.maxTurns) {
        missed = { tier, reason: 'too_slow', maxTurns: c.plushie.maxTurns };
        continue;
      }
      if (this.hasToday(tier, playerId, t)) {
        missed ??= { tier, reason: 'already_got' };
        continue;
      }
      const s = this.stock(tier, t);
      if (s.available <= 0) {
        missed ??= { tier, reason: 'stock', nextUnlockAt: s.left > 0 ? s.nextUnlockAt : null };
        continue;
      }
      const code = this.newCode();
      this.record({
        v: 1, event: 'reserved', code, day: dayKey(t), tier, gameId, playerId, name,
        at: t, expiresAt: t + c.claimMinutes * 60_000,
      });
      this.log.info?.(`[rewards] ${gameId}: ${tier} reserved (${code})`);
      return { tier, code, missed };
    }
    return { tier: stickers, code: null, missed };
  }

  newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[this.randomInt(CODE_ALPHABET.length)];
      if (!this.claims.has(code)) return code;
    }
  }

  status(claim, t = this.now()) {
    if (claim.givenAt) return 'given';
    return t > claim.expiresAt ? 'expired' : 'reserved';
  }

  /** The reward as the phone sees it (status is live: reserved → given or expired). */
  view(stored) {
    if (!stored) return null;
    const claim = stored.code ? this.claims.get(stored.code) : null;
    return {
      tier: stored.tier,
      code: claim ? claim.code : null,
      status: claim ? this.status(claim) : null,
      expiresAt: claim ? claim.expiresAt : null,
      missed: stored.missed ?? null,
    };
  }

  /** A pin or plushie reserved for this game (used when a restored game has no reward saved yet). */
  forGame(gameId) {
    const claim = this.byGame.get(gameId);
    return claim ? { tier: claim.tier, code: claim.code, missed: null } : null;
  }

  /** For GET /api/leaderboard (public: counts only). */
  summary() {
    const c = this.reloadConfig();
    const t = this.now();
    const { open, close } = this.hours(t);
    const pick = (tier) => {
      const s = this.stock(tier, t);
      return { left: s.left, available: s.available, nextUnlockAt: s.left > 0 ? s.nextUnlockAt : null };
    };
    return {
      open: t >= open && t < close,
      plushie: { ...pick('plushie'), maxTurns: c.plushie.maxTurns },
      pin: pick('pin'),
    };
  }

  /** For GET /api/admin/rewards. */
  admin() {
    const config = this.reloadConfig();
    const t = this.now();
    const day = dayKey(t);
    const today = {};
    for (const tier of LIMITED) {
      const { unlocked, reserved, given } = this.stock(tier, t);
      today[tier] = { unlocked, reserved, given };
    }
    const claims = [...this.claims.values()]
      .filter((c) => c.day === day)
      .sort((a, b) => b.reservedAt - a.reservedAt)
      .map((c) => ({ code: c.code, tier: c.tier, name: c.name, status: this.status(c, t), reservedAt: c.reservedAt }));
    return { config, today, claims };
  }

  /** Staff hand an item over. Errors: code_not_found, already_given, expired (thrown as { status, code }). */
  claim(rawCode) {
    const code = String(rawCode ?? '').trim().toUpperCase();
    const claim = this.claims.get(code);
    if (!claim) throw Object.assign(new Error('code_not_found'), { status: 404, code: 'code_not_found' });
    const t = this.now();
    const status = this.status(claim, t);
    if (status === 'given') throw Object.assign(new Error('already_given'), { status: 409, code: 'already_given' });
    if (status === 'expired') throw Object.assign(new Error('expired'), { status: 410, code: 'expired' });
    this.record({ v: 1, event: 'given', code, at: t });
    this.log.info?.(`[rewards] ${claim.tier} ${code} given`);
    return { code, tier: claim.tier, name: claim.name, status: 'given' };
  }
}

/** Validates rewards.json, filling anything missing from DEFAULTS. Throws with a short reason. */
function parseConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not an object');
  const c = {
    ...clone(DEFAULTS), ...raw,
    plushie: { ...DEFAULTS.plushie, ...(raw.plushie || {}) },
    pin: { ...DEFAULTS.pin, ...(raw.pin || {}) },
  };
  const hhmm = (v, k) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v));
    if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`${k} must be "HH:MM"`);
    return +m[1] * 60 + +m[2];
  };
  if (hhmm(c.closesAt, 'closesAt') <= hhmm(c.opensAt, 'opensAt')) throw new Error('closesAt must be after opensAt');
  const int = (v, k, min, max) => {
    if (!Number.isInteger(v) || v < min || v > max) throw new Error(`${k} must be a whole number ${min}–${max}`);
  };
  int(c.plushie.perDay, 'plushie.perDay', 0, 100_000);
  int(c.plushie.maxTurns, 'plushie.maxTurns', 1, 1000);
  int(c.pin.perDay, 'pin.perDay', 0, 100_000);
  int(c.stickerBonusStep, 'stickerBonusStep', 0, 1000);
  int(c.claimMinutes, 'claimMinutes', 1, 24 * 60);
  return c;
}

/** Epoch ms of "HH:MM" on the (server local) day of `t`. */
function atTime(t, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(t);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/** Server local date, e.g. "2026-12-06". */
function dayKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

module.exports = { Rewards, DEFAULTS, parseConfig, dayKey, CODE_ALPHABET };
