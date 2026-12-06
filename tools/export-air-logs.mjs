#!/usr/bin/env node
// Export a Claude Code / JetBrains Air agent session into the shared, readable log for a role.
//
// Usage:
//   node tools/export-air-logs.mjs <role> <transcript.jsonl> [--author "<your name>"]
//   node tools/export-air-logs.mjs --list            # list this machine's transcripts for this repo
//
// role: coordinator | architect | worker | thinker
// It appends one dated section to logs/<role>.md. Exporting the same session again updates only that section.
// Transcripts are in ~/.claude/projects/<project-path-with-dashes>/*.jsonl
//
// The log keeps: user prompts, the agent's replies, cross-session messages, and the names of the tools it called.
// It drops: tool outputs, system reminders and anything hidden. It redacts emails, tokens, keys and home paths.
// THE REPO IS PUBLIC. Read the generated section before you commit it.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROLES = ['coordinator', 'architect', 'worker', 'thinker', 'artist'];
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function projectTranscriptDir() {
  const slug = repoRoot.replace(/[:\\/ ]/g, '-');
  return path.join(os.homedir(), '.claude', 'projects', slug);
}

const args = process.argv.slice(2);
if (args[0] === '--list') {
  const dir = projectTranscriptDir();
  if (!fs.existsSync(dir)) { console.log(`No transcripts found in ${dir}`); process.exit(0); }
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))) {
    const full = path.join(dir, f);
    console.log(`${full}\n    first prompt: ${firstPrompt(full).slice(0, 120)}`);
  }
  process.exit(0);
}

const [role, file] = args;
const authorIdx = args.indexOf('--author');
const author = authorIdx > -1 ? args[authorIdx + 1] : '';
if (!ROLES.includes(role) || !file) {
  console.error('Usage: node tools/export-air-logs.mjs <coordinator|architect|worker|thinker> <transcript.jsonl> [--author "name"]');
  process.exit(1);
}

// ---------- redaction ----------
const secrets = [];
for (const p of ['server/data/admin-token.txt']) {
  const fp = path.join(repoRoot, p);
  if (fs.existsSync(fp)) { const v = fs.readFileSync(fp, 'utf8').trim(); if (v) secrets.push(v); }
}
if (process.env.ADMIN_TOKEN) secrets.push(process.env.ADMIN_TOKEN);

// The real home directory and username, in every form they appear in transcripts (handles spaces in names).
const home = os.homedir();
const homeForms = [...new Set([
  home,
  home.replace(/\\/g, '/'),                                                              // C:/Users/First Last
  home.replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase()).replace(/\\/g, '/'),     // /c/Users/First Last
  home.replace(/[:\\/ ]/g, '-'),                                                         // C--Users-First-Last (project slug)
])].sort((a, b) => b.length - a.length);
const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const homeRe = new RegExp(homeForms.map(escapeRe).join('|'), 'gi');
let userName = '';
try { userName = os.userInfo().username; } catch { /* not available */ }
const userRe = userName.length >= 3 ? new RegExp(`\\b${escapeRe(userName)}\\b`, 'gi') : null;

function redact(s) {
  for (const v of secrets) s = s.split(v).join('[REDACTED-TOKEN]');
  s = s.replace(homeRe, '~');
  if (userRe) s = s.replace(userRe, '[user]');
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED-EMAIL]')
    .replace(/\b(gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g, '[REDACTED-KEY]')
    .replace(/((?:token|secret|password|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]{8,}/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{10,}/g, 'Bearer [REDACTED]')
    .replace(/\b[a-f0-9]{40,}\b/gi, '[REDACTED-HEX]')
    .replace(/cc-msg-[a-f0-9]{16,}/g, 'cc-msg-[id]')
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`]+/g, '~')
    .replace(/\/(?:c\/)?Users\/[^/\s"'`]+/g, '~')
    .replace(/\/home\/[^/\s"'`]+/g, '~');
}

function stripHidden(s) {
  return s
    .replace(/<system-reminder[\s\S]*?<\/system-reminder[^>]*>/g, '')
    .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/g, '')
    .replace(/<command-(?:name|message|args)>[\s\S]*?<\/command-(?:name|message|args)>/g, m => m.includes('command-args') ? '' : m.replace(/<[^>]+>/g, '').trim())
    .trim();
}

// ---------- parsing ----------
function readLines(fp) {
  return fs.readFileSync(fp, 'utf8').split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(c => c && c.type === 'text').map(c => c.text).join('\n');
}
function firstPrompt(fp) {
  for (const d of readLines(fp)) {
    if (d.type !== 'user' || d.isMeta) continue;
    const t = stripHidden(textOf(d.message?.content));
    if (t && !t.startsWith('<')) return t.replace(/\s+/g, ' ');
  }
  return '';
}

const entries = readLines(file);
const out = [];
let first = null, last = null;
for (const d of entries) {
  if (d.timestamp) { first ??= d.timestamp; last = d.timestamp; }
  if (d.isMeta || d.isSidechain) continue;
  if (d.type === 'user') {
    const c = d.message?.content;
    if (Array.isArray(c) && c.every(x => x.type === 'tool_result')) continue;
    let t = textOf(c);
    const cross = [...t.matchAll(/<cross-session-message[^>]*from-name="([^"]*)"[^>]*>([\s\S]*?)<\/cross-session-message>/g)];
    for (const m of cross) out.push(`**Message from \`${m[1]}\`:**\n\n${quote(m[2].trim())}`);
    t = stripHidden(t.replace(/<cross-session-message[\s\S]*?<\/cross-session-message>/g, ''));
    if (t && !/^(This came from another Claude session|Tool loaded\.)/.test(t)) out.push(`**User:**\n\n${quote(t)}`);
  } else if (d.type === 'assistant') {
    const c = d.message?.content;
    if (!Array.isArray(c)) continue;
    for (const part of c) {
      if (part.type === 'text' && part.text.trim()) out.push(`**Agent:**\n\n${part.text.trim()}`);
      else if (part.type === 'tool_use') {
        if (part.name === 'SendMessage') out.push(`**Sent to \`${part.input?.to}\`:**\n\n${quote(String(part.input?.message ?? ''))}`);
        else out.push(`_tool: ${part.name}${toolHint(part)}_`);
      }
    }
  }
}

function quote(s) { return s.split('\n').map(l => `> ${l}`).join('\n'); }
function toolHint(p) {
  const i = p.input || {};
  const h = i.description || i.file_path || i.pattern || i.query || i.skill || '';
  return h ? ` — ${String(h).slice(0, 100).replace(/\s+/g, ' ')}` : '';
}

// collapse runs of tool lines
const collapsed = [];
for (const e of out) {
  const prev = collapsed[collapsed.length - 1];
  if (e.startsWith('_tool:') && prev && prev.startsWith('_tool:')) collapsed[collapsed.length - 1] = prev + '  \n' + e;
  else collapsed.push(e);
}

const logPath = path.join(repoRoot, 'logs', `${role}.md`);
fs.mkdirSync(path.dirname(logPath), { recursive: true });
const sessionId = path.basename(file, '.jsonl').slice(0, 8);
const section = `\n\n---\n\n## ${(first || '').slice(0, 10)} — session \`${sessionId}\`${author ? ` — ${redact(author)}` : ''}\n\n_${first || '?'} → ${last || '?'}_\n\n` + collapsed.map(redact).join('\n\n') + '\n';
const rel = path.relative(repoRoot, logPath);
const leaks = homeForms.filter((f) => section.toLowerCase().includes(f.toLowerCase()));
if (leaks.length || (userRe && userRe.test(section))) {
  console.error('Refusing to write: the home path or username is still in the output. Please report this.');
  process.exit(1);
}
if (!fs.existsSync(logPath)) {
  const header = `# ${role[0].toUpperCase() + role.slice(1)} log\n\nAppend-only. Each section is one agent session, exported with \`tools/export-air-logs.mjs\`.\nAdd yours at the bottom; never rewrite other people's sections.\n`;
  fs.writeFileSync(logPath, header + section);
  console.log(`Created ${rel} with ${collapsed.length} entries.`);
} else {
  const log = fs.readFileSync(logPath, 'utf8');
  const marker = `session \`${sessionId}\``;
  const at = log.indexOf(marker);
  if (at === -1) {
    fs.appendFileSync(logPath, section);
    console.log(`Appended ${collapsed.length} entries to ${rel}.`);
  } else {
    // Same session exported again (it continued): replace only its own section, keep everything else.
    const start = log.lastIndexOf('\n\n---\n\n## ', at);
    const next = log.indexOf('\n\n---\n\n## ', at);
    fs.writeFileSync(logPath, log.slice(0, start) + section.replace(/\n$/, '') + (next === -1 ? '\n' : log.slice(next)));
    console.log(`Updated session ${sessionId} in ${rel} (${collapsed.length} entries).`);
  }
}
console.log('Review it before committing: the repo is public.');
