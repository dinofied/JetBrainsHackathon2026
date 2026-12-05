'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { compact, normalize } = require('./text');

/**
 * Records answers that matched nothing in the list (and weren't rejected), with counts, so the
 * question writers can add valid ones during the event. questions.json hot-reloads, so additions
 * count from the next player on. Persisted to data/unmatched.json; read via GET /api/admin/unmatched.
 */
class UnmatchedLog {
  constructor(file, { log = console, maxEntries = 5_000, maxJsonlBytes = 10 * 1024 * 1024 } = {}) {
    this.maxEntries = maxEntries;
    this.maxJsonlBytes = maxJsonlBytes;
    this.jsonlFull = false;
    this.file = file;
    this.jsonlFile = file ? file.replace(/\.json$/, '') + '.jsonl' : null;
    this.log = log;
    this.entries = new Map();
    try {
      if (file) for (const e of JSON.parse(fs.readFileSync(file, 'utf8'))) this.entries.set(`${e.questionId}|${compact(e.answer)}`, e);
    } catch { /* none yet */ }
  }

  /** Stores only questionId, the normalized answer, a count and timestamps: no names or game ids. */
  record(question, answer, verdict = 'incorrect') {
    const norm = normalize(answer).slice(0, 80);
    if (!norm) return;
    const key = `${question.id}|${compact(norm)}`;
    const now = new Date().toISOString();
    // Bounded memory and disk: new answers are ignored once the caps are reached (existing ones still count).
    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) return;
    const e = this.entries.get(key) || { questionId: question.id, answer: norm, count: 0, firstSeen: now };
    e.count++;
    e.lastSeen = now;
    this.entries.set(key, e);
    this.saveSoon();
    // Append-only event stream for the Thinker's triage script: one JSON object per line.
    if (this.jsonlFile && !this.jsonlFull) {
      try {
        fs.mkdirSync(path.dirname(this.jsonlFile), { recursive: true });
        let size = 0;
        try { size = fs.statSync(this.jsonlFile).size; } catch { /* new file */ }
        if (size >= this.maxJsonlBytes) {
          this.jsonlFull = true;
          this.log.warn?.('[unmatched] unmatched.jsonl reached its size cap; no longer appending');
          return;
        }
        fs.appendFileSync(this.jsonlFile, JSON.stringify({ questionId: question.id, normalized: norm, verdict, ts: now }) + '\n');
      } catch (err) {
        this.log.warn?.(`[unmatched] append failed: ${err.message}`);
      }
    }
  }

  list({ questionId } = {}) {
    return [...this.entries.values()]
      .filter((e) => !questionId || e.questionId === questionId)
      .sort((a, b) => b.count - a.count || a.questionId.localeCompare(b.questionId));
  }

  saveSoon() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.list(), null, 1));
        fs.renameSync(`${this.file}.tmp`, this.file);
      } catch (e) {
        this.log.warn?.(`[unmatched] save failed: ${e.message}`);
      }
    }, 2000);
    this.timer.unref?.();
  }
}

module.exports = { UnmatchedLog };
