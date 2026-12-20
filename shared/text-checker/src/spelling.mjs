// Spelling (red tier): nspell with the US English Hunspell dictionary,
// personal words and custom corrections. The dictionary text is embedded
// by the build script (virtual:dictionary-en/aff and .../dic), so there is
// no fetch and no network access at runtime.

import nspell from 'nspell';
import AFF from 'virtual:dictionary-en/aff';
import DIC from 'virtual:dictionary-en/dic';

let speller = null;
const addedWords = new Set();

function normalizeWord(word) {
  return String(word || '').trim().toLowerCase();
}

function buildSpeller() {
  return nspell(AFF, DIC);
}

function getSpeller(words) {
  if (!speller) speller = buildSpeller();

  const wanted = new Set();
  for (const word of words || []) {
    const normalized = normalizeWord(word);
    if (normalized) wanted.add(normalized);
  }

  // nspell has no remove(), so rebuild only when a personal word is gone.
  let rebuild = false;
  for (const word of addedWords) {
    if (!wanted.has(word)) {
      rebuild = true;
      break;
    }
  }
  if (rebuild) {
    speller = buildSpeller();
    addedWords.clear();
  }
  for (const word of wanted) {
    if (addedWords.has(word)) continue;
    try {
      speller.add(word);
    } catch {
      /* ignore words nspell refuses */
    }
    addedWords.add(word);
  }
  return speller;
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) d[i][0] = i;
  for (let j = 0; j <= n; j += 1) d[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function isTransposition(a, b) {
  if (a.length !== b.length) return false;
  let x = -1;
  let y = -1;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] === b[i]) continue;
    if (x === -1) x = i;
    else if (y === -1) y = i;
    else return false;
  }
  if (x === -1 || y === -1) return false;
  return y === x + 1 && a[x] === b[y] && a[y] === b[x];
}

function rankSuggestions(word, raw) {
  const lowerWord = word.toLowerCase();
  const seen = new Set();
  const list = [];
  for (const suggestion of raw || []) {
    if (!suggestion) continue;
    const key = suggestion.toLowerCase();
    if (key === lowerWord || seen.has(key)) continue;
    seen.add(key);
    list.push(suggestion);
  }
  return list
    .map((suggestion, index) => {
      const lower = suggestion.toLowerCase();
      const transposition = isTransposition(lowerWord, lower) ? 0 : 1;
      const distance = editDistance(lowerWord, lower);
      const lengthDiff = Math.abs(lower.length - lowerWord.length);
      return { suggestion, score: [transposition, distance, lengthDiff, index] };
    })
    .sort((a, b) => (
      a.score[0] - b.score[0]
      || a.score[1] - b.score[1]
      || a.score[2] - b.score[2]
      || a.score[3] - b.score[3]
    ))
    .map((entry) => entry.suggestion);
}

function matchCase(word, suggestion) {
  if (/^[A-Z]/.test(word) && suggestion) {
    return suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

export function collectSpelling(masked, words = [], corrections = []) {
  const check = getSpeller(words);
  const personal = new Set();
  for (const word of words || []) {
    const normalized = normalizeWord(word);
    if (normalized) personal.add(normalized);
  }

  const fixes = new Map();
  for (const correction of corrections || []) {
    if (!correction) continue;
    const from = String(correction.from || '').trim().toLowerCase();
    const to = String(correction.to || '').trim();
    if (from && to && !fixes.has(from)) fixes.set(from, to);
  }

  const diagnostics = [];
  const tokenRe = /[\p{L}][\p{L}'’]*/gu;
  let match;
  while ((match = tokenRe.exec(masked))) {
    let token = match[0];
    let from = match.index;
    let to = match.index + token.length;

    while (token.length && (token[0] === "'" || token[0] === '’')) {
      token = token.slice(1);
      from += 1;
    }
    while (token.length && (token[token.length - 1] === "'" || token[token.length - 1] === '’')) {
      token = token.slice(0, -1);
      to -= 1;
    }
    if (!token) continue;

    const lower = token.toLowerCase();
    const base = lower.replace(/['’]s$/, '');

    // Personal corrections win even when the normal dictionary accepts the word.
    if (fixes.has(lower)) {
      const replacement = matchCase(token, fixes.get(lower));
      diagnostics.push({
        from,
        to,
        category: 'spelling',
        message: `Custom correction: use "${replacement}".`,
        suggestions: [{ label: `Change to "${replacement}"`, replacement }],
        word: token,
      });
      continue;
    }

    if (personal.has(lower) || personal.has(base)) continue;
    if (token.length < 2) continue;
    if (/^[A-Z]+$/.test(token) && token.length <= 5) continue;
    if (/[a-z][A-Z]/.test(token)) continue;
    if (check.correct(token) || check.correct(lower)) continue;

    const ranked = rankSuggestions(token, check.suggest(token))
      .slice(0, 5)
      .map((suggestion) => matchCase(token, suggestion));

    diagnostics.push({
      from,
      to,
      category: 'spelling',
      message: `Possible spelling mistake: "${token}".`,
      suggestions: ranked.map((suggestion) => ({
        label: `Change to "${suggestion}"`,
        replacement: suggestion,
      })),
      word: token,
    });
  }
  return diagnostics;
}
