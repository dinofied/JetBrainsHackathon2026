'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');
const REPO_DIR = path.resolve(SERVER_DIR, '..');

function int(name, def) {
  const v = process.env[name];
  return v === undefined || v === '' ? def : Number.parseInt(v, 10);
}

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(SERVER_DIR, 'data');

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
  dataDir: DATA_DIR,
  // Pin and plushie stock and booth hours (contract: "Rewards"). Gitignored; created with defaults on first start.
  rewardsFile: process.env.REWARDS_FILE ? path.resolve(process.env.REWARDS_FILE) : path.join(DATA_DIR, 'rewards.json'),
  // games.json is written at most this long after a change.
  saveDelayMs: int('SAVE_DELAY_MS', 1_000),
  // Games with no activity for this long drop out of the TV's "running now" list and the `playing` total.
  liveIdleMs: 2 * 60 * 1000,
  // Address phones should open, when the server is behind a tunnel or hosted (GET /api/info).
  publicUrl: process.env.PUBLIC_URL || '',
  // Finished (won/eaten) games are dropped from memory and games.json sooner; they're only kept so a refresh can
  // show the end screen. Their result stays on the leaderboard (results.jsonl).
  finishedGameTtlMs: int('FINISHED_GAME_TTL_MS', 15 * 60 * 1000),

  // Abuse limits (public internet via Cloudflare Tunnel). Rates are per second, token buckets.
  // Per client IP — but at the venue the whole Wi-Fi shares ONE IP behind the tunnel, so these are sized for a
  // crowd (20+ players starting at once), only stopping a runaway script from overloading the laptop.
  maxActiveGames: int('MAX_ACTIVE_GAMES', 2000),
  limits: {
    api: { rate: 100, burst: 400 },      // all /api requests, per IP
    create: { rate: 2, burst: 60 },      // new games, per IP: 60 at once, then 2/s
    answer: { rate: 60, burst: 200 },    // answers, per IP (whole venue)
    answerPerGame: { rate: 5, burst: 15 }, // answers, per GAME: spam within a turn allowed, but capped
    static: { rate: 300, burst: 1000 },  // page + assets, per IP
  },
  maxVerdictCache: int('MAX_VERDICT_CACHE', 20_000),
  maxUnmatchedEntries: int('MAX_UNMATCHED_ENTRIES', 5_000),
  maxUnmatchedJsonlBytes: int('MAX_UNMATCHED_JSONL_BYTES', 10 * 1024 * 1024),
  // Cross-origin API access is off (the page is same-origin). Set CORS_ORIGIN for a separate dev frontend only.
  corsOrigin: process.env.CORS_ORIGIN || '',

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
