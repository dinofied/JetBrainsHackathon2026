'use strict';
const path = require('node:path');
const config = require('./config');
const { QuestionStore } = require('./questions');
const { createJudge } = require('./judge');
const { GameManager } = require('./game');
const { createApp } = require('./app');
const { JsonFileStorage } = require('./storage');
const { Leaderboard } = require('./leaderboard');
const { Rewards } = require('./rewards');
const { lanUrls } = require('./info');

const { ensureAdminToken } = require('./admin-token');

const log = console;
config.adminToken = ensureAdminToken(config.adminTokenFile, { log });
const questions = new QuestionStore(config.pickQuestionsFile, { log });
const judge = createJudge(config, log);
const storage = new JsonFileStorage(config.dataDir, { log });
const leaderboard = new Leaderboard();
const rewards = new Rewards({ file: config.rewardsFile, storage, log });
const games = new GameManager({ questions, judge, config, log, storage, leaderboard, rewards });
const server = createApp({ games, judge, questions, config, log, leaderboard, storage, rewards });

setInterval(() => games.sweep(), 60_000).unref();

async function start() {
  // Board first, so restored games that ended without a result line can be added to it once.
  const meta = await storage.loadBoardMeta();
  leaderboard.reset(meta.startedAt);
  for (const r of await storage.loadResults()) leaderboard.add(r);
  // Rewards before games, so a restored game that ended can find a pin or plushie already reserved for it.
  const claims = await rewards.load();
  const restored = games.restore(await storage.loadGames());
  log.info(`[server] data: ${rel(config.dataDir)} (board: ${leaderboard.games} games, ${leaderboard.best.size} players; ` +
    `restored ${restored} games, ${games.live(Infinity).length} active; ${claims} reward claims)`);
  server.listen(config.port, config.host, onListening);
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') log.error(`[server] port ${config.port} is already in use: another server instance is running?`);
  else log.error(`[server] listen error: ${e.stack || e}`);
  process.exit(1);
});

function onListening() {
  log.info(`[server] Edge Case listening on port ${config.port}`);
  // Logs show repo-relative paths only, never the home folder.
  log.info(`[server] questions: ${rel(questions.file)} (${questions.questions.length} reviewed)`);
  log.info(`[server] web root: ${rel(config.webDir)}`);
  log.info(`[server] judge: ${judge.mode}`);
  const urls = lanUrls(config.port);
  for (const url of urls.length ? urls : [`http://localhost:${config.port}/`]) log.info(`[server] open on phones: ${url}`);
  if (config.publicUrl) log.info(`[server] PUBLIC_URL: ${config.publicUrl}`);
  warmUp();
}

start().catch((e) => {
  log.error(`[server] could not start: ${e.stack || e}`);
  process.exit(1);
});

async function warmUp() {
  if (!judge.backend) return;
  const q = questions.all()[0];
  if (!q) return;
  try {
    const ms = await judge.backend.warmUp(q);
    judge.backendHealthy = true;
    log.info(`[judge] Mellum warm-up OK in ${ms}ms`);
  } catch (e) {
    judge.backendHealthy = false;
    log.warn(`[judge] Mellum warm-up failed (${e.message}); answers use the fallback until it responds`);
  }
}

/** Repo-relative path for logs (never the home folder). */
function rel(p) {
  return p ? path.relative(config.REPO_DIR, p).split(path.sep).join('/') : p;
}

// SIGHUP: the console window was closed (Windows); SIGBREAK: Ctrl+Break.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sig, () => {
    log.info(`[server] ${sig}, shutting down`);
    games.flush();
    server.close();
    process.exit(0);
  });
}
// Keep serving the booth if a request handler throws somewhere unexpected; log it so it can be fixed.
process.on('uncaughtException', (e) => log.error(`[server] uncaughtException: ${e.stack || e}`));
process.on('unhandledRejection', (e) => log.error(`[server] unhandledRejection: ${e?.stack || e}`));
process.on('exit', (code) => log.info(`[server] exit code ${code}`));
