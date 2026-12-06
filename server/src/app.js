'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { HttpError, publicResult, playerIdOrNew } = require('./game');
const { checkName } = require('./moderation');
const { joinInfo } = require('./info');
const { RateLimiter, clientIp, viaTunnel, safeEqual, resolveStatic, securityHeaders } = require('./security');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.lottie': 'application/zip',
};

const MAX_URL = 2048;
const ID_RE = '([A-Za-z0-9_-]{1,32})';

function createApp({ games, judge, questions, config, log = console, leaderboard = null, storage = null, rewards = null }) {
  // GET /api/leaderboard `version`: bumped whenever the response for a given limit differs from the last one served.
  // Starts at the process start time, so a TV never sees a version from before a restart again.
  let boardVersion = Date.now();
  const lastBoard = new Map(); // limit -> { json, version }

  function boardTotals() {
    return {
      games: leaderboard ? leaderboard.games : 0,
      wins: leaderboard ? leaderboard.wins : 0,
      playing: games.live(Infinity).length,
    };
  }

  // Rate limits. Behind the tunnel a whole venue shares one IP, so per-IP limits are sized for a crowd (config.js);
  // answers are additionally limited per game, which is what actually stops one client from hammering.
  const lim = config.limits || {};
  const make = (k, d) => new RateLimiter(lim[k] || d);
  const limiters = {
    api: make('api', { rate: 100, burst: 400 }),
    create: make('create', { rate: 2, burst: 60 }),
    answer: make('answer', { rate: 60, burst: 200 }),
    answerPerGame: make('answerPerGame', { rate: 5, burst: 15 }),
    static: make('static', { rate: 300, burst: 1000 }),
  };
  const pruneTimer = setInterval(() => Object.values(limiters).forEach((l) => l.prune()), 60_000);
  pruneTimer.unref();

  function limit(name, key) {
    const wait = limiters[name].take(key);
    if (wait) throw new HttpError(429, 'rate_limited', { retryAfter: wait });
  }

  const routes = [
    ['POST', new RegExp('^/api/game/?$'), async (req) => {
      limit('create', clientIp(req));
      const body = await readJson(req);
      const check = checkName(body.name);
      if (!check.ok) throw new HttpError(400, 'name_rejected', { verdict: 'rejected', reason: check.reason });
      const game = games.create(check.name, playerIdOrNew(body.playerId));
      return [201, { gameId: game.id, playerId: game.playerId, state: games.state(game) }];
    }],
    ['GET', new RegExp(`^/api/game/${ID_RE}/question/?$`), async (_req, [id]) => [200, games.question(id)]],
    ['POST', new RegExp(`^/api/game/${ID_RE}/answer/?$`), async (req, [id]) => {
      limit('answerPerGame', id);
      limit('answer', clientIp(req));
      const body = await readJson(req);
      if (typeof body.questionId !== 'string' || body.questionId.length > 64) throw new HttpError(400, 'questionId_required');
      if (body.answer != null && typeof body.answer !== 'string') throw new HttpError(400, 'answer_must_be_string');
      return [200, await games.answer(id, body.questionId, (body.answer ?? '').slice(0, 200))];
    }],
    ['GET', new RegExp(`^/api/game/${ID_RE}/?$`), async (_req, [id]) => {
      const game = games.get(id);
      const out = { state: games.state(game), name: game.name };
      // Extra (beyond the contract): the last turn's result, so a client that missed it
      // (refresh, timeout resolved server-side) can still show what happened.
      if (game.lastResult) out.lastResult = publicResult(game.lastResult, game, games);
      if (game.current) out.question = { questionId: game.current.questionId, text: game.current.text, deadline: game.current.deadline };
      const rank = games.rank(game);
      if (rank !== undefined) out.rank = rank;
      const reward = games.rewardOf(game);
      if (reward) out.reward = reward;
      return [200, out];
    }],
    ['GET', new RegExp('^/api/leaderboard/?$'), async (_req, _m, url) => {
      const raw = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
      const n = Number.isFinite(raw) ? Math.min(50, Math.max(1, raw)) : 10;
      const body = {
        boardStartedAt: leaderboard ? leaderboard.startedAt : null,
        totals: boardTotals(),
        entries: leaderboard ? leaderboard.entries(n) : [],
        live: games.live(5),
        ...(rewards ? { rewards: rewards.summary() } : {}),
      };
      const json = JSON.stringify(body);
      let memo = lastBoard.get(n);
      if (!memo || memo.json !== json) {
        memo = { json, version: ++boardVersion };
        lastBoard.set(n, memo);
      }
      return [200, { version: memo.version, ...body }];
    }],
    // The laptop's LAN addresses must not leak to the internet: when PUBLIC_URL is set, or the request came through
    // the tunnel, only the public address is returned (no LAN candidates).
    ['GET', new RegExp('^/api/info/?$'), async (req) => {
      const publicOnly = Boolean(config.publicUrl) || viaTunnel(req);
      return [200, joinInfo({
        publicUrl: config.publicUrl,
        // With PUBLIC_URL, that is the only address offered (the Host header could be a LAN IP).
        hostHeader: config.publicUrl ? '' : req.headers.host,
        proto: viaTunnel(req) ? 'https' : 'http',
        port: config.port,
        ...(publicOnly ? { interfaces: {} } : {}),
      })];
    }],
    ['POST', new RegExp('^/api/admin/leaderboard/reset/?$'), async (req) => {
      requireAdmin(req, config);
      if (!storage || !leaderboard) throw new HttpError(503, 'no_storage');
      const now = Date.now();
      const archived = await storage.archiveResults(now);
      leaderboard.reset(now);
      log.info?.(`[board] reset; old board archived to ${archived}`);
      return [200, { archived }]; // relative to the data folder, e.g. "archive/results-….jsonl"
    }],
    ['GET', new RegExp('^/api/admin/rewards/?$'), async (req) => {
      requireAdmin(req, config);
      if (!rewards) throw new HttpError(503, 'no_rewards');
      return [200, rewards.admin()];
    }],
    ['POST', new RegExp('^/api/admin/rewards/claim/?$'), async (req) => {
      requireAdmin(req, config);
      if (!rewards) throw new HttpError(503, 'no_rewards');
      const body = await readJson(req);
      if (typeof body.code !== 'string' || body.code.length > 16) throw new HttpError(400, 'code_required');
      try {
        return [200, rewards.claim(body.code)];
      } catch (e) {
        if (e.status) throw new HttpError(e.status, e.code);
        throw e;
      }
    }],
    ['GET', new RegExp('^/api/admin/unmatched/?$'), async (req, _m, url) => {
      requireAdmin(req, config);
      const qid = url.searchParams.get('questionId') || undefined;
      const entries = judge.unmatched ? judge.unmatched.list({ questionId: qid }) : [];
      return [200, { count: entries.length, entries }];
    }],
    ['GET', new RegExp('^/api/admin/health/?$'), async (req) => {
      requireAdmin(req, config);
      return [200, {
        ok: true, judge: judge.mode, backendHealthy: judge.backendHealthy, stats: judge.stats,
        cachedVerdicts: judge.cache.size, questions: questions.all().length,
        questionsSource: questions.file ? path.basename(path.dirname(questions.file)) + '/' + path.basename(questions.file) : null,
        questionsError: questions.lastError ? 'see server log' : null,
        activeGames: games.games.size,
        board: { ...boardTotals(), players: leaderboard ? leaderboard.best.size : 0, boardStartedAt: leaderboard?.startedAt ?? null },
        now: Date.now(),
      }];
    }],
    // Public health check: board totals (public on the TV anyway), no paths, no internals.
    ['GET', new RegExp('^/api/health/?$'), async () => [200, {
      ok: true,
      questions: questions.all().length,
      board: { ...boardTotals(), players: leaderboard ? leaderboard.best.size : 0, boardStartedAt: leaderboard?.startedAt ?? null },
      now: Date.now(),
    }]],
  ];

  async function handle(req, res) {
    if (req.url.length > MAX_URL) {
      securityHeaders(res, { api: true });
      return send(res, 414, { error: 'uri_too_long' });
    }
    const url = new URL(req.url, 'http://x');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      securityHeaders(res, { api: true });
      return send(res, 400, { error: 'bad_request' });
    }
    const isApi = pathname.startsWith('/api/');
    securityHeaders(res, { api: isApi });

    if (isApi) {
      res.setHeader('cache-control', 'no-store');
      if (config.corsOrigin) {
        res.setHeader('access-control-allow-origin', config.corsOrigin);
        res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'content-type, x-admin-token');
        res.setHeader('vary', 'origin');
      }
      try {
        limit('api', clientIp(req));
        if (req.method === 'OPTIONS') return send(res, 204);
        for (const [method, re, fn] of routes) {
          const m = re.exec(pathname);
          if (!m || req.method !== method) continue;
          const [status, body] = await fn(req, m.slice(1), url);
          return send(res, status, body);
        }
        throw new HttpError(404, 'not_found');
      } catch (e) {
        if (e instanceof HttpError) {
          if (e.status === 429) res.setHeader('retry-after', String(e.extra.retryAfter || 1));
          if (e.status === 413) res.setHeader('connection', 'close');
          return send(res, e.status, { error: e.code, ...e.extra });
        }
        log.error?.(`[http] ${req.method} ${url.pathname}: ${e.stack || e}`);
        return send(res, 500, { error: 'internal' });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method_not_allowed' });
    if (limiters.static.take(clientIp(req))) {
      res.setHeader('retry-after', '1');
      return send(res, 429, { error: 'rate_limited' });
    }
    return serveStatic(config.webDir, pathname, req, res, url.searchParams.has('v'));
  }

  const server = http.createServer({
    maxHeaderSize: 8 * 1024,      // big headers → 431
    headersTimeout: 10_000,       // Slowloris: headers must arrive within 10s
    requestTimeout: 15_000,       // whole request (incl. body) within 15s
    keepAliveTimeout: 5_000,
  }, (req, res) => {
    handle(req, res).catch((e) => {
      log.error?.(`[http] unhandled: ${e.stack || e}`);
      if (!res.headersSent) send(res, 500, { error: 'internal' });
      else res.destroy();
    });
  });
  server.maxConnections = 1000;
  server.setTimeout(30_000, (socket) => socket.destroy()); // idle sockets
  server.on('clientError', (err, socket) => {
    if (!socket.writable) return socket.destroy();
    const status = err.code === 'HPE_HEADER_OVERFLOW' ? 431 : err.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400;
    socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status]}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`);
  });
  server.on('close', () => clearInterval(pruneTimer));
  return server;
}

/**
 * Admin routes: 404 when no admin token is configured (disabled), 401 on a wrong or missing token.
 * Header `x-admin-token` only: query strings end up in logs, history and caches.
 */
function requireAdmin(req, config) {
  if (!config.adminToken) throw new HttpError(404, 'not_found');
  const given = req.headers['x-admin-token'];
  if (typeof given !== 'string' || !safeEqual(given, config.adminToken)) throw new HttpError(401, 'unauthorized');
}

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data) });
  res.end(data);
}

function readJson(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) {
      req.resume(); // drain without buffering; 413 is sent with connection: close
      return reject(new HttpError(413, 'body_too_large'));
    }
    let size = 0;
    let failed = false;
    const chunks = [];
    req.on('data', (c) => {
      if (failed) return;
      size += c.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(new HttpError(413, 'body_too_large'));
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const v = JSON.parse(raw);
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch {
        reject(new HttpError(400, 'invalid_json'));
      }
    });
    req.on('error', () => {
      if (!failed) reject(new HttpError(400, 'bad_request'));
    });
  });
}

function serveStatic(root, pathname, req, res, versioned = false) {
  let hit = resolveStatic(root, pathname);
  if (hit?.dir) hit = resolveStatic(root, path.posix.join(pathname, 'index.html'));
  if (hit === null) return notFound(res); // forbidden paths look exactly like missing ones
  if (!hit?.file) {
    // SPA fallback: unknown paths without an extension get index.html; missing assets get 404.
    if (path.extname(pathname)) return notFound(res);
    hit = resolveStatic(root, '/index.html');
    if (!hit?.file) return placeholder(res);
  }
  const { file, stat } = hit;
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const isHtml = type.startsWith('text/html');
  // Everything is revalidated on each load (cheap 304 via ETag) so frontend updates show up on phones
  // immediately. Assets requested with ?v=<version> are immutable and cached for a year.
  const cacheControl = versioned && !isHtml ? 'public, max-age=31536000, immutable' : 'no-cache';
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { etag, 'cache-control': cacheControl });
    return res.end();
  }
  res.writeHead(200, {
    'content-type': type,
    'content-length': stat.size,
    'cache-control': cacheControl,
    etag,
    'last-modified': new Date(stat.mtimeMs).toUTCString(),
  });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

function placeholder(res) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Edge Case</title>'
    + '<body style="font-family:sans-serif;padding:2em"><h1>Edge Case server is running</h1>'
    + '<p>No frontend has been deployed yet.</p></body>');
}

module.exports = { createApp };
