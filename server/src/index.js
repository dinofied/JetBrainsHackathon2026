'use strict';
const os = require('node:os');
const config = require('./config');
const { QuestionStore } = require('./questions');
const { createJudge } = require('./judge');
const { GameManager } = require('./game');
const { createApp } = require('./app');

const log = console;
const questions = new QuestionStore(config.pickQuestionsFile, { log });
const judge = createJudge(config, log);
const games = new GameManager({ questions, judge, config, log });
const server = createApp({ games, judge, questions, config, log });

setInterval(() => games.sweep(), 60_000).unref();

server.listen(config.port, config.host, () => {
  log.info(`[server] Edge Case listening on port ${config.port}`);
  log.info(`[server] questions: ${questions.file} (${questions.questions.length} reviewed)`);
  log.info(`[server] web root: ${config.webDir}`);
  log.info(`[server] judge: ${judge.mode}`);
  for (const url of lanUrls(config.port)) log.info(`[server] open on phones: ${url}`);
  warmUp();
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

function lanUrls(port) {
  const out = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${port}/`);
  }
  return out.length ? out : [`http://localhost:${port}/`];
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); process.exit(0); });
