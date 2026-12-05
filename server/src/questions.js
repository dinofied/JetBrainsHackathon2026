'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const { normalize, compact } = require('./text');

/**
 * Loads questions.json and reloads it when the file changes (checked at most once per second, at
 * game start and question pick), so the Thinker can add questions without a server restart.
 * A broken file never takes the game down: the last good set stays in use and the error is logged.
 */
class QuestionStore {
  /**
   * @param files a path, a list of paths in priority order, or a function returning either. The first
   *   file with at least one reviewed question wins (so the sample fixture covers for an empty real file).
   */
  constructor(files, { log = console } = {}) {
    this.resolveFiles = () => [].concat(typeof files === 'function' ? files() : files);
    this.log = log;
    this.file = null;
    this.signature = null;
    this.questions = [];
    this.byId = new Map();
    this.lastCheck = 0;
    this.lastError = null;
    this.refresh(true);
  }

  refresh(force = false) {
    const now = Date.now();
    if (!force && now - this.lastCheck < 1000) return;
    this.lastCheck = now;
    const files = this.resolveFiles();
    const signature = files.map((f) => `${f}@${mtime(f)}`).join('|');
    if (signature === this.signature) return;
    this.signature = signature;

    const errors = [];
    for (const file of files) {
      if (mtime(file) === null) continue;
      try {
        const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
        const parsed = parse(JSON.parse(raw));
        if (!parsed.length) {
          errors.push(`${file}: no reviewed questions`);
          continue;
        }
        this.questions = parsed;
        this.byId = new Map(parsed.map((q) => [q.id, q]));
        if (file !== this.file || errors.length) this.log.info?.(`[questions] using ${file}`);
        this.log.info?.(`[questions] loaded ${parsed.length} reviewed questions from ${file}`);
        this.file = file;
        this.lastError = errors.length ? errors.join('; ') : null;
        return;
      } catch (e) {
        errors.push(`${file}: ${e.message}`);
      }
    }
    this.lastError = errors.join('; ') || 'no questions file found';
    // Keep the last good set rather than serving nothing.
    this.log.error?.(`[questions] ${this.lastError} (keeping ${this.questions.length} previous questions)`);
  }

  all() {
    this.refresh();
    return this.questions;
  }

  get(id) {
    return this.byId.get(id);
  }
}

function parse(doc) {
  if (!doc || !Array.isArray(doc.questions)) throw new Error('missing "questions" array');
  const out = [];
  const seen = new Set();
  for (const q of doc.questions) {
    if (!q || q.reviewed !== true) continue;
    if (typeof q.id !== 'string' || typeof q.text !== 'string' || !Array.isArray(q.answers)) continue;
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    const answers = q.answers
      .filter((a) => a && typeof a.text === 'string' && a.text.trim())
      .map((a) => ({
        text: a.text.trim(),
        aliases: Array.isArray(a.aliases) ? a.aliases.filter((x) => typeof x === 'string') : [],
        rarity: clampRarity(a.rarity),
      }));
    if (!answers.length) continue;
    // Lookup keys: normalized text/aliases, and their space-free form.
    const keys = new Map();
    for (const a of answers) {
      for (const k of [a.text, ...a.aliases]) {
        for (const key of [normalize(k), compact(k)]) {
          if (key && !keys.has(key)) keys.set(key, a);
        }
      }
    }
    const hash = crypto.createHash('sha1')
      .update(JSON.stringify([q.text, answers.map((a) => [a.text, a.aliases, a.rarity])]))
      .digest('hex').slice(0, 10);
    out.push({ id: q.id, text: q.text, category: q.category || 'misc', answers, keys, hash });
  }
  return out;
}

function mtime(f) {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return null;
  }
}

function clampRarity(r) {
  const n = Math.round(Number(r));
  if (!Number.isFinite(n)) return 3;
  return Math.min(6, Math.max(1, n));
}

module.exports = { QuestionStore, parse, clampRarity };
