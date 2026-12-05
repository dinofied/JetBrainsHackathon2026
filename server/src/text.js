'use strict';

/**
 * Normalize a free-text answer for matching and caching.
 * Keeps characters that matter in tech names (+ # .), drops case, accents and other punctuation.
 */
function normalize(s) {
  return String(s ?? '')
    .replace(/[µμΜ]/g, 'u') // micro sign and Greek mu: "µm" → "um"
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-/\\]+/g, ' ')
    .replace(/[^a-z0-9+#.\s']/g, '')
    .replace(/'/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim();
}

/** Same as normalize but also without spaces, so "type script" == "typescript". */
function compact(s) {
  return normalize(s).replace(/\s+/g, '');
}

/** Damerau-Levenshtein (optimal string alignment) distance. */
function editDistance(a, b) {
  if (a === b) return 0;
  const n = a.length, m = b.length;
  if (!n) return m;
  if (!m) return n;
  const d = Array.from({ length: n + 1 }, (_, i) => {
    const row = new Array(m + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= m; j++) d[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[n][m];
}

/** How many typos we tolerate for a key of this length. Short names need an exact match. */
function typoBudget(len) {
  // Agreed with the Thinker: never fuzzy ≤4 chars, ≤1 edit for 5–8, ≤2 for ≥9.
  if (len <= 4) return 0;
  if (len <= 8) return 1;
  return 2;
}

module.exports = { normalize, compact, editDistance, typoBudget };
