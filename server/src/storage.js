'use strict';
const fs = require('node:fs');
const path = require('node:path');

/**
 * Persistent storage for the board and the games in progress. Game code only uses this interface, so a hosted
 * database (e.g. Redis) can replace the JSON files later. Every method may return a promise; callers await them.
 *
 *   loadResults()          -> result lines on the current board, in file order (broken lines skipped)
 *   appendResult(result)   -> append one finished game
 *   loadBoardMeta()        -> { startedAt } of the current board (created on first use)
 *   archiveResults(now)    -> moves the board away, starts an empty one; returns the archive's path relative to the data dir
 *   loadGames()            -> saved games (plain objects, see GameManager.serialize)
 *   saveGames(games)       -> replace all saved games
 *   loadRewardEvents()     -> reward ledger events, in file order (broken lines skipped)
 *   appendRewardEvent(e)   -> append one reward event (reserved / given)
 *
 * JSON version, all in `dir` (server/data, gitignored):
 *   results.jsonl  one line per finished game (append-only)
 *   board.json     { startedAt } of the current board
 *   games.json     { v, savedAt, games: [...] }, written atomically (temp file + rename)
 *   archive/results-<time>.jsonl  old boards after a reset; nothing is deleted
 *   rewards-ledger.jsonl  pin and plushie reservations and hand-overs (append-only; a board reset doesn't touch it)
 */
class JsonFileStorage {
  constructor(dir, { log = console, now = () => Date.now() } = {}) {
    this.dir = dir;
    this.log = log;
    this.now = now;
    this.resultsFile = path.join(dir, 'results.jsonl');
    this.boardFile = path.join(dir, 'board.json');
    this.gamesFile = path.join(dir, 'games.json');
    this.rewardsFile = path.join(dir, 'rewards-ledger.jsonl');
  }

  loadResults() {
    return this.readLines(this.resultsFile, (r) => typeof r.gameId === 'string');
  }

  appendResult(result) {
    this.appendLine(this.resultsFile, result);
  }

  loadRewardEvents() {
    return this.readLines(this.rewardsFile, (e) => typeof e.event === 'string' && typeof e.code === 'string');
  }

  appendRewardEvent(event) {
    this.appendLine(this.rewardsFile, event);
  }

  /** JSON lines of `file` that pass `valid`, in file order; unreadable lines are skipped with a warning. */
  readLines(file, valid) {
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      return [];
    }
    const out = [];
    let skipped = 0;
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (r && typeof r === 'object' && valid(r)) out.push(r);
        else skipped++;
      } catch {
        skipped++; // half-written line after a crash
      }
    }
    if (skipped) this.log.warn?.(`[storage] skipped ${skipped} unreadable line(s) in ${path.basename(file)}`);
    return out;
  }

  appendLine(file, obj) {
    fs.mkdirSync(this.dir, { recursive: true });
    // A crash mid-write can leave a line without its newline; start on a fresh line so the next entry stays readable.
    let prefix = '';
    try {
      const size = fs.statSync(file).size;
      if (size > 0) {
        const fd = fs.openSync(file, 'r');
        const b = Buffer.alloc(1);
        fs.readSync(fd, b, 0, 1, size - 1);
        fs.closeSync(fd);
        if (b[0] !== 0x0a) prefix = '\n';
      }
    } catch { /* no file yet */ }
    fs.appendFileSync(file, prefix + JSON.stringify(obj) + '\n');
  }

  loadBoardMeta() {
    try {
      const meta = JSON.parse(fs.readFileSync(this.boardFile, 'utf8'));
      if (Number.isFinite(meta?.startedAt)) return meta;
    } catch { /* first start */ }
    const meta = { startedAt: this.now() };
    writeAtomic(this.boardFile, JSON.stringify(meta));
    return meta;
  }

  archiveResults(now = this.now()) {
    const archiveDir = path.join(this.dir, 'archive');
    fs.mkdirSync(archiveDir, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    let name = `results-${stamp}.jsonl`;
    for (let i = 2; fs.existsSync(path.join(archiveDir, name)); i++) name = `results-${stamp}-${i}.jsonl`;
    const target = path.join(archiveDir, name);
    if (fs.existsSync(this.resultsFile)) renameWithRetry(this.resultsFile, target);
    else fs.writeFileSync(target, '');
    writeAtomic(this.boardFile, JSON.stringify({ startedAt: now }));
    return `archive/${name}`;
  }

  loadGames() {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(this.gamesFile, 'utf8'));
    } catch (e) {
      // File name and error code only: the full path and fs messages contain the home folder.
      if (e.code !== 'ENOENT') this.log.warn?.(`[storage] could not read ${path.basename(this.gamesFile)}: ${e.code || 'invalid JSON'}`);
      return [];
    }
    return Array.isArray(data?.games) ? data.games : [];
  }

  saveGames(games) {
    writeAtomic(this.gamesFile, JSON.stringify({ v: 1, savedAt: this.now(), games }));
  }
}

/** Write to a temp file, then rename over the target, so a crash never leaves a half-written file. */
function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  renameWithRetry(tmp, file);
}

/** On Windows a rename fails with EPERM/EBUSY/EACCES while another process (antivirus, a reader) has the file open. Retry once. */
function renameWithRetry(from, to) {
  try {
    fs.renameSync(from, to);
  } catch (e) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    fs.renameSync(from, to);
  }
}

module.exports = { JsonFileStorage, writeAtomic };
