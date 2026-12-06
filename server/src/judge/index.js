'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { normalize, compact } = require('../text');
const { allowedByListed } = require('../moderation');
const { matchListed } = require('./match');
const { MellumBackend, MellumChatBackend } = require('./mellum');
const { UnmatchedLog } = require('../unmatched');

/**
 * The one interface the game uses to check answers:
 *   judge.judge(question, answerText) -> Promise<{ verdict, matched, rarity, source, ms, detail }>
 * verdict: 'correct' | 'incorrect' | 'rejected'. rarity is 1–6 for correct answers, else 0.
 * jetbrains: true when the matched listed answer is a JetBrains one (the game then adds one step).
 *
 * Pipeline:
 *   1. Normalize. Exact or alias match against the Thinker's list is fast and certain.
 *   2. Word filter (skipped for exact listed answers) → rejected.
 *   3. Verdict cache per (question, normalized answer) → identical answers always score the same.
 *   4. Backend (Mellum) decides validity and the final rarity. For listed answers its rarity is kept
 *      within ±1 of the reference so one odd completion can't turn "Java" into a 6.
 *   5. If the backend fails or times out: fuzzy match + reference rarity (the fallback).
 */
class AnswerJudge {
  constructor({ backend = null, cacheFile = null, unmatched = null, log = console, maxCache = 20_000 } = {}) {
    this.maxCache = maxCache;
    this.backend = backend;
    this.unmatched = unmatched;
    this.log = log;
    this.cacheFile = cacheFile;
    this.cache = new Map();
    this.inflight = new Map();
    this.stats = { calls: 0, cacheHits: 0, backendOk: 0, backendFail: 0, backendMsTotal: 0, backendMsMax: 0 };
    this.backendHealthy = backend ? null : false;
    this.loadCache();
  }

  get mode() {
    return this.backend ? this.backend.name : 'fallback';
  }

  key(question, input) {
    return `${question.id}#${question.hash}#${compact(input)}`;
  }

  async judge(question, input) {
    const t0 = Date.now();
    const self = this;
    this.stats.calls++;
    const text = String(input ?? '').trim().slice(0, 100);
    if (!normalize(text)) return done({ verdict: 'incorrect', matched: null, rarity: 0, source: 'empty' });

    const match = matchListed(question, text);
    if (match?.how !== 'exact' && !allowedByListed(text, match?.answer)) {
      return done({ verdict: 'rejected', matched: null, rarity: 0, source: 'filter' });
    }

    const key = this.key(question, text);
    const cached = this.cache.get(key);
    if (cached) {
      this.stats.cacheHits++;
      return done({ ...cached, source: `cache:${cached.source}` });
    }
    // Two players typing the same answer at once share one backend call.
    if (this.inflight.has(key)) return done(await this.inflight.get(key));

    const p = this.decide(question, text, match).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    const result = await p;
    if (result.cacheable) {
      delete result.cacheable;
      // Bounded memory: drop the oldest entries beyond the cap (Map keeps insertion order).
      while (this.cache.size >= this.maxCache) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, result);
      this.saveCacheSoon();
    }
    return done(result);

    function done(r) {
      const { cacheable, ...rest } = r;
      // Candidates for the list: wrong-by-list answers and Mellum-accepted unlisted ones. Never rejected ones.
      const unlisted = (r.verdict === 'incorrect' && r.source !== 'empty') || r.detail?.how === 'unlisted';
      if (unlisted && self.unmatched) self.unmatched.record(question, text, r.verdict);
      return { ...rest, ms: Date.now() - t0 };
    }
  }

  async decide(question, text, match) {
    let assessed = null;
    let error = null;
    if (this.backend) {
      try {
        assessed = await this.backend.assess(question, text);
        this.stats.backendOk++;
        this.stats.backendMsTotal += assessed.ms;
        this.stats.backendMsMax = Math.max(this.stats.backendMsMax, assessed.ms);
        this.backendHealthy = true;
      } catch (e) {
        error = e;
        this.stats.backendFail++;
        this.backendHealthy = false;
        this.log.warn?.(`[judge] backend failed for "${text}" on ${question.id}: ${e.message}`);
      }
    }

    // The chat model also flags offensive answers the word list missed.
    if (assessed && assessed.appropriate === false && match?.how !== 'exact') {
      return { verdict: 'rejected', matched: null, rarity: 0, source: 'mellum', cacheable: true, detail: { mellum: assessed.raw } };
    }
    // The chat model may map an unmatched answer onto a listed one ("postgre sql" → PostgreSQL).
    if (!match && assessed?.valid && assessed.matched) {
      const viaModel = matchListed(question, assessed.matched);
      if (viaModel?.how === 'exact') match = { ...viaModel, how: 'model' };
    }

    if (match) {
      const ref = match.answer.rarity;
      let rarity = ref;
      let source = 'fallback';
      if (assessed && assessed.valid && assessed.rarity >= 1) {
        rarity = Math.min(ref + 1, Math.max(ref - 1, assessed.rarity, 1), 6);
        source = 'mellum';
      } else if (assessed) {
        source = 'mellum-disagreed'; // Mellum called a reviewed answer invalid: trust the reviewed list.
      }
      return {
        // A fallback result is only cached when there is no Mellum at all; if Mellum just hiccupped,
        // the next identical answer gets a proper Mellum verdict (which is then cached for good).
        verdict: 'correct', matched: match.answer.text, rarity, jetbrains: match.answer.jetbrains === true, source, cacheable: source !== 'fallback' || !this.backend,
        detail: { how: match.how, reference: ref, mellum: assessed?.raw ?? null },
      };
    }

    if (assessed) {
      if (assessed.valid) {
        const rarity = Math.min(6, Math.max(1, assessed.rarity || 4));
        return {
          verdict: 'correct', matched: cleanDisplay(text), rarity, source: 'mellum', cacheable: true,
          detail: { how: 'unlisted', mellum: assessed.raw },
        };
      }
      return {
        verdict: 'incorrect', matched: null, rarity: 0, source: 'mellum', cacheable: true,
        detail: { mellum: assessed.raw },
      };
    }
    // Fallback with no match: incorrect, but not cached, so Mellum can still accept it later.
    return {
      verdict: 'incorrect', matched: null, rarity: 0, source: 'fallback', cacheable: false,
      detail: { error: error?.message ?? null },
    };
  }

  loadCache() {
    if (!this.cacheFile) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      for (const [k, v] of Object.entries(data)) this.cache.set(k, v);
      this.log.info?.(`[judge] loaded ${this.cache.size} cached verdicts`);
    } catch { /* no cache yet */ }
  }

  saveCacheSoon() {
    if (!this.cacheFile || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
        const tmp = `${this.cacheFile}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.cache), null, 1));
        fs.renameSync(tmp, this.cacheFile);
      } catch (e) {
        this.log.warn?.(`[judge] could not save cache: ${e.message}`);
      }
    }, 2000);
    this.saveTimer.unref?.();
  }
}

/** For unlisted answers we echo what the player typed, tidied up. */
function cleanDisplay(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 40);
}

function createJudge(config, log = console) {
  const Backend = config.mellumStyle === 'completion' ? MellumBackend : MellumChatBackend;
  const backend = config.judge === 'mellum'
    ? new Backend({ url: config.ollamaUrl, model: config.mellumModel, timeoutMs: config.mellumTimeoutMs, log })
    : null;
  const unmatched = new UnmatchedLog(config.unmatchedFile, {
    log, maxEntries: config.maxUnmatchedEntries, maxJsonlBytes: config.maxUnmatchedJsonlBytes,
  });
  return new AnswerJudge({ backend, cacheFile: config.verdictCacheFile, unmatched, log, maxCache: config.maxVerdictCache });
}

module.exports = { AnswerJudge, createJudge };
