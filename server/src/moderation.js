'use strict';
// Word filter for player names and answers at a public booth. It is deliberately simple and
// conservative: Mellum also gets an "appropriate?" signal, but this list is the guaranteed layer.

const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

// Matched anywhere inside a word (distinctive enough to avoid false positives).
const SUBSTRING = [
  'fuck', 'fuk', 'fck', 'shit', 'bitch', 'cunt', 'nigg', 'faggot', 'fagot', 'whore', 'slut',
  'dick', 'cock', 'pussy', 'penis', 'vagina', 'porn', 'rapist', 'nazi', 'hitler', 'retard',
  'asshole', 'bastard', 'wank', 'twat', 'dildo', 'jizz', 'boob', 'tits', 'anal',
  'killyourself', 'tranny', 'molest', 'pedo', 'sex',
  'jebem', 'kurac', 'pizda', 'govno', 'sranje', 'kurva', 'scheiss', 'arschloch', 'putain', 'mierda',
  'cazzo', 'blyat',
];
// Only matched as a whole word (they appear inside innocent words: class, assert, computation, trapeze...).
const WHOLE_WORD = ['ass', 'fag', 'tit', 'hoe', 'nig', 'cum', 'kkk', 'stfu', 'sperm', 'rape', 'kys',
  'heil', 'kike', 'spic', 'chink', 'jebi', 'picka', 'peder', 'merde', 'puta', 'suka'];
// Substring hits that are fine (tech terms, common names). Stripped before the substring check.
const ALLOW = ['cocktail', 'peacock', 'hancock', 'dickens', 'scunthorpe', 'analy', 'analog', 'canal', 'banal',
  'sussex', 'essex', 'middlesex', 'sextant', 'sexagesimal', 'therapist', 'shitake', 'shiitake',
  'cockpit', 'cockroach', 'hitchcock', 'babcock', 'penistone', 'pedometer', 'torpedo', 'pedosphere'];

function deleet(s) {
  return s.toLowerCase().replace(/[0134578@$!|]/g, (c) => LEET[c] || c);
}

function isInappropriate(text) {
  const raw = deleet(String(text ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, ''));
  const words = raw.split(/[^a-z]+/).filter(Boolean);
  if (words.some((w) => WHOLE_WORD.includes(w))) return true;
  // Check each word, and runs of single letters squashed together ("f u c k", "f.u.c.k"). Only single
  // letters are joined so that innocent phrases like "bash it" are not glued into a hit.
  const squashed = raw.split(/[^a-z]+/).map((w) => (w.length === 1 ? w : ' ')).join('').replace(/\s+/g, ' ');
  words.push(...squashed.split(' ').filter((w) => w.length > 2));
  // A word on the allow list is cleared before substring checks run.
  if (words.some((w) => WHOLE_WORD.includes(w))) return true;
  const candidates = words.map((w) => ALLOW.reduce((acc, ok) => acc.split(ok).join('_'), w));
  for (const c of candidates) {
    for (const bad of SUBSTRING) if (c.includes(bad)) return true;
  }
  return false;
}

/** Validates a player name. Returns { ok, name, reason }. */
function checkName(name) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return { ok: false, reason: 'empty' };
  if (clean.length > 24) return { ok: false, reason: 'too_long' };
  if (/[<>]/.test(clean)) return { ok: false, reason: 'invalid_characters' };
  if (isInappropriate(clean)) return { ok: false, reason: 'inappropriate' };
  return { ok: true, name: clean };
}

module.exports = { isInappropriate, checkName };
