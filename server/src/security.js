'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/** Token-bucket rate limiter keyed by client IP. Memory is bounded by maxKeys. */
class RateLimiter {
  constructor({ rate, burst, maxKeys = 20_000, now = () => Date.now() }) {
    this.rate = rate; // tokens per second
    this.burst = burst;
    this.maxKeys = maxKeys;
    this.now = now;
    this.buckets = new Map();
  }

  /** Returns 0 if allowed, else the seconds until a token is available. */
  take(key) {
    const t = this.now();
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= this.maxKeys) this.prune(true);
      b = { tokens: this.burst, last: t };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.burst, b.tokens + ((t - b.last) / 1000) * this.rate);
    b.last = t;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      return 0;
    }
    return Math.ceil((1 - b.tokens) / this.rate);
  }

  /** Drops full buckets (idle clients); if `hard`, also the oldest half. */
  prune(hard = false) {
    const t = this.now();
    for (const [k, b] of this.buckets) {
      if (b.tokens + ((t - b.last) / 1000) * this.rate >= this.burst) this.buckets.delete(k);
    }
    if (hard && this.buckets.size >= this.maxKeys) {
      let n = Math.floor(this.buckets.size / 2);
      for (const k of this.buckets.keys()) {
        if (n-- <= 0) break;
        this.buckets.delete(k);
      }
    }
  }
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Client IP for rate limiting only (never logged or stored). Behind the Cloudflare Tunnel every request arrives from
 * localhost, and cloudflared puts the real client IP in CF-Connecting-IP. That header is only trusted on loopback
 * connections, so a phone on the LAN cannot spoof it.
 */
function clientIp(req) {
  const remote = req.socket?.remoteAddress || '';
  if (LOOPBACK.has(remote)) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && /^[0-9a-fA-F:.]{2,45}$/.test(cf)) return cf;
  }
  return remote;
}

/** True when the request came through the Cloudflare Tunnel (loopback connection carrying CF-Connecting-IP). */
function viaTunnel(req) {
  return LOOPBACK.has(req.socket?.remoteAddress || '') && typeof req.headers['cf-connecting-ip'] === 'string';
}

/** Constant-time string comparison (hashing first so length differences don't leak either). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const STATIC_EXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.png', '.jpg', '.jpeg', '.gif',
  '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.ogg', '.wav', '.mp4', '.webm', '.txt',
  '.webmanifest', '.lottie']);

/**
 * Maps a decoded URL path to a file strictly inside the web root, or null.
 * Rejects: NUL, backslashes, ':' (drive letters, NTFS streams), any segment starting with '.' ('..', dotfiles,
 * .git), extensions that aren't web assets (.md, .ps1, .map…), and anything whose real path (symlinks resolved)
 * leaves the root. Returns { file, stat } for files, { dir } for directories.
 */
function resolveStatic(root, pathname) {
  if (typeof pathname !== 'string' || pathname.length > 1024) return null;
  if (/[\0\\:]/.test(pathname)) return null;
  const segs = pathname.split('/').filter(Boolean);
  if (segs.some((s) => s.startsWith('.') || s.length > 255)) return null;
  let rootReal;
  try {
    rootReal = fs.realpathSync(root);
  } catch {
    return { missing: true }; // no web build yet
  }
  const candidate = path.join(rootReal, ...segs);
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    return { missing: true };
  }
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) return null;
  const stat = fs.statSync(real);
  if (stat.isDirectory()) return { dir: real };
  if (!stat.isFile()) return null;
  if (!STATIC_EXT.has(path.extname(real).toLowerCase())) return null;
  return { file: real, stat };
}

/**
 * Content-Security-Policy for the game pages: only our own scripts, styles, images and API.
 * 'unsafe-inline' for styles only, because the HTML uses style="" attributes; there are no inline scripts.
 */
const PAGE_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self'", "media-src 'self'", "object-src 'none'", "base-uri 'self'",
  "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

function securityHeaders(res, { api }) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('content-security-policy', api ? API_CSP : PAGE_CSP);
  res.setHeader('cross-origin-opener-policy', 'same-origin');
  res.setHeader('cross-origin-resource-policy', 'same-origin');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
}

module.exports = { RateLimiter, clientIp, viaTunnel, safeEqual, resolveStatic, securityHeaders, STATIC_EXT, PAGE_CSP };
