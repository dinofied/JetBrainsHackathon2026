'use strict';
const { normalize, compact, editDistance, typoBudget, MIN_FUZZY_INPUT } = require('../text');

// Short or common-English aliases: these only ever match exactly, never fuzzily ("found" = 302 but "fount" ≠ 302).
const EXACT_ONLY = new Set(['ok', 'found', 'go', 'r', 'd', 'ip', 'rm', 'map', 'try', 'access', 'space', 'hub',
  'set', 'list', 'tree', 'heap', 'stack', 'queue', 'graph', 'array', 'add', 'pull', 'push', 'log', 'tag', 'show',
  'status', 'reset', 'merge', 'quick', 'bubble', 'insert', 'select', 'created', 'accepted', 'moved', 'gone', 'conflict',
  'forbidden', 'rider', 'fleet', 'aqua', 'idea', 'grid', 'ember', 'next', 'express', 'nest', 'remix', 'solid',
  'mail', 'post', 'patch', 'link', 'cat', 'top', 'find', 'kill', 'less', 'more', 'head', 'tail', 'sort', 'echo',
  'touch', 'which', 'date', 'time', 'watch', 'make', 'clone', 'fetch', 'stash', 'blame', 'apply', 'store']);

// Leading words players add that aren't part of the answer ("git rebase", "aws lambda", "amazon s3").
const DROP_PREFIX = new Set(['git', 'aws', 'amazon', 'npm', 'docker', 'kubectl', 'the', 'a', 'an']);

/**
 * Candidate readings of what the player typed, most literal first:
 *   "ls -la" → "ls", "git commit -m x" → "git commit" → "commit", "color: red" → "color", "map()" → "map".
 * Only the full input is ever fuzzy-matched; the fallbacks must match exactly.
 */
function variants(question, input) {
  const raw = String(input ?? '').trim()
    .replace(/^[<"'`“”‘’]+|[>"'`“”‘’]+$/g, '')
    .replace(/\(\s*\)$/, '')
    .replace(/[.,;:!?]+$/, '')
    .trim();
  const out = [raw];
  const tokens = raw.split(/\s+/).filter(Boolean);
  const noFlags = tokens.filter((t) => !/^--?\w/.test(t));
  if (noFlags.length && noFlags.length < tokens.length) out.push(noFlags.join(' '));
  // "git rebase" for "Name a Git subcommand": drop a leading word that the question itself names.
  const qWords = new Set(normalize(question.text).split(' '));
  if (noFlags.length > 1 && (qWords.has(normalize(noFlags[0])) || DROP_PREFIX.has(normalize(noFlags[0])))) {
    out.push(noFlags.slice(1).join(' '), noFlags[1]);
  }
  if (tokens.length > 1) out.push(tokens[0]);
  if (raw.includes(':')) out.push(raw.split(':')[0]);
  return [...new Set(out.map((v) => v.trim()).filter(Boolean))];
}

function exactLookup(question, s) {
  return question.keys.get(normalize(s)) || question.keys.get(compact(s)) || null;
}

/**
 * Finds the listed answer a player's text refers to.
 * Returns { answer, how: 'exact' | 'variant' | 'typo', distance } or null.
 */
function matchListed(question, input) {
  const vs = variants(question, input);
  if (!vs.length) return null;
  const direct = exactLookup(question, vs[0]);
  if (direct) return { answer: direct, how: 'exact', distance: 0 };

  // Typo tolerance on the full input only, and only when unambiguous.
  const c = compact(vs[0]);
  if (c.length >= MIN_FUZZY_INPUT && !/^\d+$/.test(c)) {
    let best = null;
    let tie = false;
    for (const [key, answer] of question.keys) {
      if (key.includes(' ') || EXACT_ONLY.has(key) || /^\d+$/.test(key)) continue;
      // The budget follows the listed answer's length, so a short input can still reach a longer answer.
      const budget = typoBudget(key.length);
      if (!budget || Math.abs(key.length - c.length) > budget) continue;
      const d = editDistance(c, key);
      if (d > budget) continue;
      // A second typo needs the first letter right, and the text 5+ chars or the start of the answer
      // ("kotl" → Kotlin, "lin" → Linux), so a different short name ("Rust" ≠ Ruby) doesn't score.
      if (d >= 2 && (c[0] !== key[0] || (c.length < 5 && !key.startsWith(c)))) continue;
      if (!best || d < best.distance) {
        best = { answer, how: 'typo', distance: d };
        tie = false;
      } else if (d === best.distance && answer !== best.answer) {
        tie = true;
      }
    }
    if (best && !tie) return best;
  }

  for (const v of vs.slice(1)) {
    const hit = exactLookup(question, v);
    if (hit) return { answer: hit, how: 'variant', distance: 0 };
  }
  return null;
}

module.exports = { matchListed, variants, EXACT_ONLY };
