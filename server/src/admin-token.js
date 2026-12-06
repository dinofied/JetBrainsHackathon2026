'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/**
 * Returns the admin token: ADMIN_TOKEN env if set, else the contents of `file`. If neither exists, generates a random
 * token, writes it to `file` (owner-only where the OS supports it) and logs the path, never the value.
 */
function ensureAdminToken(file, { envToken = process.env.ADMIN_TOKEN, log = console } = {}) {
  if (envToken) return envToken;
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return existing;
  } catch { /* missing: generate below */ }
  const token = crypto.randomBytes(18).toString('base64url');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, token + '\n', { mode: 0o600 });
    log.info?.(`[admin] generated a new admin token in data/${path.basename(file)}`);
    return token;
  } catch (e) {
    log.warn?.(`[admin] could not write data/${path.basename(file)} (${e.code || 'error'}); admin endpoints disabled`);
    return '';
  }
}

module.exports = { ensureAdminToken };
