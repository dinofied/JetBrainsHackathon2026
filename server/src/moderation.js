'use strict';
// Word filter for player names and answers at a public booth. It is deliberately simple and
// conservative: Mellum also gets an "appropriate?" signal, but this list is the guaranteed layer.
// English plus a few other languages, and Serbian in full (Latin or Cyrillic, with or without diacritics).


const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

const { editDistance } = require('./text');

// Serbian Cyrillic (plus a few Russian letters) to Latin, without diacritics (č, ć → c; š → s; ž → z).
const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'z', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj',
  м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c',
  џ: 'dz', ш: 's', й: 'j', ы: 'y', ь: '', ъ: '', э: 'e', ю: 'yu', я: 'ya', ё: 'e', щ: 'sc',
};

// Matched anywhere inside a word (distinctive enough to avoid false positives).
const SUBSTRING = [
  'fuck', 'fuk', 'fck', 'shit', 'bitch', 'cunt', 'nigg', 'faggot', 'fagot', 'whore', 'slut',
  'dick', 'cock', 'pussy', 'penis', 'vagina', 'porn', 'rapist', 'nazi', 'hitler', 'retard',
  'asshole', 'bastard', 'wank', 'twat', 'dildo', 'jizz', 'boob', 'tits', 'anal',
  'killyourself', 'tranny', 'molest', 'pedo', 'sex',
  'scheiss', 'arschloch', 'putain', 'mierda', 'cazzo', 'blyat',
  // Serbian, folded (fuck, dick, cunt, shit, whore, slut, wank, asshole, faggot, ethnic slurs).
  'jebem', 'jebe', 'jebi', 'jebo', 'jeba', 'jebu', 'jebac', 'kurac', 'kurc', 'pizd', 'govn', 'sranj', 'srati',
  'kurv', 'drolj', 'supak', 'drka', 'peder', 'siptar', 'balij', 'cigan',
];
// Only matched as a whole word (they appear inside innocent words: class, assert, computation, trapeze,
// picket, pickup, debilitate, Crnjanski...).
const WHOLE_WORD = ['ass', 'fag', 'tit', 'hoe', 'nig', 'cum', 'kkk', 'stfu', 'sperm', 'rape', 'kys',
  'heil', 'kike', 'spic', 'chink', 'merde', 'puta', 'suka',
  'picka', 'picke', 'picku', 'picko', 'pickica', 'pickice', 'sise', 'sisice', 'kreten', 'kreteni', 'debil', 'debili',
  'crnja', 'crnje', 'crnju', 'crnjo', 'crncuga', 'ustasa', 'ustase', 'ustasi', 'ustasha', 'cetnik', 'cetnici'];
// Innocent words that contain a banned substring (tech terms, places, names). Inside a word they are cleared before
// the substring check. Exact spellings only: typo tolerance here let `anal` (ianal) and `cockit` (cockpit) through.
// Typos of listed answers (IndexOutOfBoundsExeption, Brainfuk) are handled in the judge: see allowedByListed().
const ALLOW = ['cocktail', 'peacock', 'hancock', 'dickens', 'scunthorpe', 'analy', 'analog', 'canal', 'banal',
  'sussex', 'essex', 'middlesex', 'sextant', 'sexagesimal', 'therapist', 'shitake', 'shiitake',
  'cockpit', 'cockroach', 'hitchcock', 'babcock', 'penistone', 'pedometer', 'torpedo', 'pedosphere',
  'smartwatch', 'wristwatch', 'sweetwater', 'sextillion', 'sexdecillion', 'dickman', 'typedoc', 'basex',
  'ianal', 'fukuoka', 'pedology', 'pedolog', 'pedersen', 'pederson',
  'twatch', 'kurchatov']; // nightwatch, stopwatch

function deleet(s) {
  return s.replace(/[0134578@$!|]/g, (c) => LEET[c] || c);
}

/** Lowercase, Cyrillic → Latin, accents dropped, leetspeak folded. Returns both spellings of đ (dj and d). */
function fold(text) {
  const s = String(text ?? '').toLowerCase().replace(/[Ѐ-ӿ]/g, (c) => CYRILLIC[c] ?? c);
  const base = deleet(s.normalize('NFKD').replace(/[̀-ͯ]/g, ''));
  return base.includes('đ') ? [base.replace(/đ/g, 'dj'), base.replace(/đ/g, 'd')] : [base];
}

/** Banned substrings this word still contains after the allow list is applied. */
function wordHits(w) {
  const cleared = ALLOW.reduce((acc, ok) => acc.split(ok).join('_'), w);
  return SUBSTRING.filter((bad) => cleared.includes(bad));
}

/** Every banned term in one folded spelling: whole words, then substrings. */
function hitsIn(raw) {
  const words = raw.split(/[^a-z]+/).filter(Boolean);
  // Also runs of single letters squashed together ("f u c k", "f.u.c.k"). Only single letters are joined so that
  // innocent phrases like "bash it" are not glued into a hit.
  const squashed = raw.split(/[^a-z]+/).map((w) => (w.length === 1 ? w : ' ')).join('').replace(/s+/g, ' ');
  words.push(...squashed.split(' ').filter((w) => w.length > 2));
  return [...new Set([...words.filter((w) => WHOLE_WORD.includes(w)), ...words.flatMap(wordHits)])];
}

/** Banned terms found in the text (empty if it is clean). Strict: used for names, which show on the TV. */
function bannedHits(text) {
  return [...new Set(fold(text).flatMap(hitsIn))];
}

function isInappropriate(text) {
  return bannedHits(text).length > 0;
}

/**
 * For answers only: an input that matched a listed answer as a typo or variant is fine if every banned term it hits
 * also appears in that listed answer (the reviewed list brought the term in, not the player): IndexOutOfBoundsExeption,
 * Brainfuk, smartwatches. A typo that ADDS a term the answer doesn't have is still rejected.
 */
function allowedByListed(text, answer) {
  const hits = bannedHits(text);
  if (!hits.length) return true;
  if (!answer) return false;
  const inListed = new Set(bannedHits([answer.text, ...(answer.aliases || [])].join(' ')));
  // A typo can respell the listed term itself (Brainfuck → Brainfuk): within 1 edit of a listed term counts too.
  return hits.every((h) => inListed.has(h) || [...inListed].some((l) => editDistance(h, l) <= 1));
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

module.exports = { isInappropriate, allowedByListed, bannedHits, checkName };
