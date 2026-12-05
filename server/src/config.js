'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');
const REPO_DIR = path.resolve(SERVER_DIR, '..');

function int(name, def) {
  const v = process.env[name];
  return v === undefined || v === '' ? def : Number.parseInt(v, 10);
}

const SAMPLE_QUESTIONS = path.join(SERVER_DIR, 'fixtures', 'questions.sample.json');

/** Candidate files in priority order; the store uses the first with at least one reviewed question. */
function pickQuestionsFile() {
  if (process.env.QUESTIONS_FILE) return [path.resolve(process.env.QUESTIONS_FILE)];
  return [path.join(REPO_DIR, 'questions', 'questions.json'), SAMPLE_QUESTIONS];
}

function pickWebDir() {
  if (process.env.WEB_DIR) return path.resolve(process.env.WEB_DIR);
  const dist = path.join(REPO_DIR, 'web', 'dist');
  return fs.existsSync(path.join(dist, 'index.html')) ? dist : path.join(REPO_DIR, 'web');
}

module.exports = {
  SERVER_DIR,
  REPO_DIR,
  port: int('PORT', 8080),
  host: process.env.HOST || '0.0.0.0',
  webDir: pickWebDir(),
  // Real (sample) questions path is re-checked at every game start, so the Thinker's file is
  // picked up as soon as it appears, even when the server started on the fixture.
  pickQuestionsFile,
  answerWindowMs: int('ANSWER_WINDOW_MS', 30_000),
  // Grace for network latency between the phone pressing "submit" and the request arriving.
  deadlineGraceMs: int('DEADLINE_GRACE_MS', 1_500),
  winStep: 30,
  playerStart: 0,
  bugStart: -5,
  gameTtlMs: int('GAME_TTL_MS', 2 * 60 * 60 * 1000),
  // Board and saved games (results.jsonl, games.json, board.json, archive/). Gitignored.
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(SERVER_DIR, 'data'),
  // games.json is written at most this long after a change.
  saveDelayMs: int('SAVE_DELAY_MS', 1_000),
  // Games with no activity for this long drop out of the TV's "running now" list and the `playing` total.
  liveIdleMs: 2 * 60 * 1000,
  // Address phones should open, when the server is behind a tunnel or hosted (GET /api/info).
  publicUrl: process.env.PUBLIC_URL || '',

  // Judge: "fallback" (list matching only; the default, decided by the user to ship without Mellum for now)
  // or "mellum" (Mellum via Ollama, which falls back automatically when Ollama is down).
  judge: process.env.JUDGE || 'fallback',
  // Admin endpoints (GET /api/admin/unmatched) are disabled unless ADMIN_TOKEN is set.
  // Resolved at startup by ensureAdminToken (src/admin-token.js): ADMIN_TOKEN env, else this file (gitignored),
  // else a freshly generated token written to this file.
  adminToken: '',
  adminTokenFile: process.env.ADMIN_TOKEN_FILE || path.join(SERVER_DIR, 'data', 'admin-token.txt'),
  unmatchedFile: process.env.UNMATCHED_FILE || path.join(SERVER_DIR, 'data', 'unmatched.json'),
  ollamaUrl: process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
  // "chat" = Mellum2.1 Instruct via /api/chat; "completion" = Mellum-4b-base via a code-completion prompt.
  mellumStyle: process.env.MELLUM_STYLE || 'chat',
  mellumModel: process.env.MELLUM_MODEL || (process.env.MELLUM_STYLE === 'completion' ? 'mellum-4b' : 'mellum-instruct'),
  mellumTimeoutMs: int('MELLUM_TIMEOUT_MS', 8_000),
  verdictCacheFile: process.env.VERDICT_CACHE_FILE || path.join(SERVER_DIR, 'data', 'verdict-cache.json'),
};
