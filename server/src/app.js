'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { HttpError, publicResult, playerIdOrNew } = require('./game');
const { checkName } = require('./moderation');
const { joinInfo } = require('./info');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.webmanifest': 'application/manifest+json',
  '.lottie': 'application/zip',
};

function createApp({ games, judge, questions, config, log = console, leaderboard = null, storage = null }) {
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

  const routes = [
    ['POST', /^\/api\/game\/?$/, async (req) => {
      const body = await readJson(req);
      const check = checkName(body.name);
      if (!check.ok) throw new HttpError(400, 'name_rejected', { verdict: 'rejected', reason: check.reason });
      const game = games.create(check.name, playerIdOrNew(body.playerId));
      return [201, { gameId: game.id, playerId: game.playerId, state: games.state(game) }];
    }],
    ['GET', /^\/api\/game\/([\w-]+)\/question\/?$/, async (_req, [id]) => [200, games.question(id)]],
    ['POST', /^\/api\/game\/([\w-]+)\/answer\/?$/, async (req, [id]) => {
      const body = await readJson(req);
      if (typeof body.questionId !== 'string') throw new HttpError(400, 'questionId_required');
      if (body.answer != null && typeof body.answer !== 'string') throw new HttpError(400, 'answer_must_be_string');
      return [200, await games.answer(id, body.questionId, body.answer ?? '')];
    }],
    ['GET', /^\/api\/game\/([\w-]+)\/?$/, async (_req, [id]) => {
      const game = games.get(id);
      const out = { state: games.state(game), name: game.name };
      // Extra (beyond the contract): the last turn's result, so a client that missed it
      // (refresh, timeout resolved server-side) can still show what happened.
      if (game.lastResult) out.lastResult = publicResult(game.lastResult, game, games);
      if (game.current) out.question = { questionId: game.current.questionId, text: game.current.text, deadline: game.current.deadline };
      const rank = games.rank(game);
      if (rank !== undefined) out.rank = rank;
      return [200, out];
    }],
    ['GET', /^\/api\/leaderboard\/?$/, async (req) => {
      const raw = Number.parseInt(new URL(req.url, 'http://x').searchParams.get('limit') ?? '', 10);
      const limit = Number.isFinite(raw) ? Math.min(50, Math.max(1, raw)) : 10;
      const body = {
        boardStartedAt: leaderboard ? leaderboard.startedAt : null,
        totals: boardTotals(),
        entries: leaderboard ? leaderboard.entries(limit) : [],
        live: games.live(5),
      };
      const json = JSON.stringify(body);
      let memo = lastBoard.get(limit);
      if (!memo || memo.json !== json) {
        memo = { json, version: ++boardVersion };
        lastBoard.set(limit, memo);
      }
      return [200, { version: memo.version, ...body }];
    }],
    ['GET', /^\/api\/info\/?$/, async (req) => [200, joinInfo({
      publicUrl: config.publicUrl,
      hostHeader: req.headers.host,
      proto: String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http',
      port: config.port,
    })]],
    ['POST', /^\/api\/admin\/leaderboard\/reset\/?$/, async (req) => {
      requireAdmin(req, config);
      if (!storage || !leaderboard) throw new HttpError(503, 'no_storage');
      const now = Date.now();
      const archived = await storage.archiveResults(now);
      leaderboard.reset(now);
      log.info?.(`[board] reset; old board archived to ${archived}`);
      return [200, { archived }];
    }],
    ['GET', /^\/api\/admin\/unmatched\/?$/, async (req) => {
      requireAdmin(req, config);
      const url = new URL(req.url, 'http://x');
      const entries = judge.unmatched ? judge.unmatched.list({ questionId: url.searchParams.get('questionId') || undefined }) : [];
      return [200, { count: entries.length, entries }];
    }],
    ['GET', /^\/api\/health\/?$/, async () => [200, {
      ok: true,
      judge: judge.mode,
      backendHealthy: judge.backendHealthy,
      stats: judge.stats,
      cachedVerdicts: judge.cache.size,
      questions: questions.all().length,
      questionsFile: questions.file,
      questionsError: questions.lastError,
      activeGames: games.games.size,
      board: { ...boardTotals(), players: leaderboard ? leaderboard.best.size : 0, boardStartedAt: leaderboard?.startedAt ?? null },
      dataDir: storage?.dir ?? null,
      webDir: config.webDir,
      now: Date.now(),
    }]],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type, x-admin-token');
      res.setHeader('cache-control', 'no-store');
      if (req.method === 'OPTIONS') return send(res, 204);
      try {
        for (const [method, re, fn] of routes) {
          const m = re.exec(pathname);
          if (!m) continue;
          if (req.method !== method) continue;
          const [status, body] = await fn(req, m.slice(1));
          return send(res, status, body);
        }
        throw new HttpError(404, 'not_found');
      } catch (e) {
        if (e instanceof HttpError) return send(res, e.status, { error: e.code, ...e.extra });
        log.error?.(`[http] ${req.method} ${pathname}: ${e.stack || e}`);
        return send(res, 500, { error: 'internal' });
      }
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method_not_allowed' });
    return serveStatic(config.webDir, pathname, req, res, url.searchParams.has('v'));
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      log.error?.(`[http] unhandled: ${e.stack || e}`);
      if (!res.headersSent) send(res, 500, { error: 'internal' });
    });
  });
}

/** Admin routes: 404 when ADMIN_TOKEN is unset (disabled), 401 on a wrong token. Header x-admin-token or ?token=. */
function requireAdmin(req, config) {
  if (!config.adminToken) throw new HttpError(404, 'not_found');
  const given = req.headers['x-admin-token'] || new URL(req.url, 'http://x').searchParams.get('token') || '';
  const a = Buffer.from(String(given));
  const b = Buffer.from(config.adminToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'unauthorized');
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

function readJson(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'body_too_large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const v = JSON.parse(raw);
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch {
        reject(new HttpError(400, 'invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(root, pathname, req, res, versioned = false) {
  const rootAbs = path.resolve(root);
  let file = path.resolve(rootAbs, '.' + path.posix.normalize('/' + pathname));
  if (file !== rootAbs && !file.startsWith(rootAbs + path.sep)) return send(res, 403, { error: 'forbidden' });
  let stat = statOrNull(file);
  if (stat?.isDirectory()) {
    file = path.join(file, 'index.html');
    stat = statOrNull(file);
  }
  if (!stat) {
    // SPA fallback: unknown paths without an extension get index.html; missing assets get 404.
    if (path.extname(pathname)) return notFound(res);
    file = path.join(rootAbs, 'index.html');
    stat = statOrNull(file);
    if (!stat) return placeholder(res, rootAbs);
  }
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
  fs.createReadStream(file).pipe(res);
}

function statOrNull(f) {
  try {
    const s = fs.statSync(f);
    return s.isFile() || s.isDirectory() ? s : null;
  } catch {
    return null;
  }
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

function placeholder(res, root) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Edge Case</title>
<body style="font-family:sans-serif;padding:2em"><h1>Edge Case server is running</h1>
<p>No frontend found in <code>${root.replace(/[<>&]/g, '')}</code> yet. API: <a href="/api/health">/api/health</a></p></body>`);
}

module.exports = { createApp };
