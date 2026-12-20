// Grammar, punctuation and style rules (blue tier).
// Runs over the masked text from markdown-ranges.mjs, so code, URLs and
// Markdown syntax tokens are never grammar-checked.

const SENTINEL = '\u0001';

function getLines(text) {
  const lines = [];
  let start = 0;
  for (let i = 0; i <= text.length; i += 1) {
    if (i === text.length || text[i] === '\n') {
      let end = i;
      if (end > start && text[end - 1] === '\r') end -= 1;
      lines.push({ from: start, to: end, text: text.slice(start, end) });
      start = i + 1;
    }
  }
  return lines;
}

function overlapsTable(ranges, from, to) {
  for (const range of ranges) {
    if (from < range.to && range.from < to) return true;
  }
  return false;
}

function matchCase(original, replacement) {
  if (/^[A-Z]/.test(original) && replacement) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'st', 'vs', 'etc', 'eg', 'ie', 'no', 'fig',
  'approx', 'dept', 'inc', 'ltd', 'jr', 'sr', 'al', 'co', 'corp', 'vol', 'pp',
]);

const PHRASES = [
  { re: /\bcould[ \t]+of\b/gi, to: 'could have', message: 'Use "could have".' },
  { re: /\bshould[ \t]+of\b/gi, to: 'should have', message: 'Use "should have".' },
  { re: /\bwould[ \t]+of\b/gi, to: 'would have', message: 'Use "would have".' },
  { re: /\bmust[ \t]+of\b/gi, to: 'must have', message: 'Use "must have".' },
  { re: /\bmight[ \t]+of\b/gi, to: 'might have', message: 'Use "might have".' },
  { re: /\byour[ \t]+welcome\b/gi, to: "you're welcome", message: 'Use "you\'re welcome".' },
  {
    re: /\btheir[ \t]+(is|are|was|were)\b/gi,
    to: (m) => `${/^[A-Z]/.test(m[0]) ? 'There' : 'there'} ${m[1]}`,
    message: 'Use "there" for a place or state.',
  },
  { re: /\birregardless\b/gi, to: 'regardless', message: 'Use "regardless".' },
  { re: /\bcould[ \t]+care[ \t]+less\b/gi, to: "couldn't care less", message: 'Use "couldn\'t care less".' },
  {
    re: /\bfor[ \t]+all[ \t]+intensive[ \t]+purposes\b/gi,
    to: 'for all intents and purposes',
    message: 'Use "for all intents and purposes".',
  },
  { re: /\bin[ \t]+order[ \t]+to\b/gi, to: 'to', message: 'Style: "in order to" can be just "to".' },
  {
    re: /\bdue[ \t]+to[ \t]+the[ \t]+fact[ \t]+that\b/gi,
    to: 'because',
    message: 'Style: "due to the fact that" can be just "because".',
  },
  {
    re: /\bat[ \t]+this[ \t]+point[ \t]+in[ \t]+time\b/gi,
    to: 'now',
    message: 'Style: "at this point in time" can be just "now".',
  },
];

// Simple a/an heuristic: true when the next word starts with a vowel sound.
function needsAn(word) {
  const w = word.toLowerCase();
  if (/^(?:hour|honest|honor|honour|heir)/.test(w)) return true;
  if (/^(?:unique|unit|united|unity|university|universe|uniform|unify|unified|union|unison|unicorn|unicycle|unisex|use|used|useful|user|usual|usually|euro|european|one|once|ubiqu|ukulele|utility|utensil|eulogy|ufo)/.test(w)) {
    return false;
  }
  return /^[aeiou]/.test(w);
}

function isWordChar(ch) {
  return Boolean(ch) && /[\p{L}\p{N}]/u.test(ch);
}

// Grammar marks should cover the whole word they touch. Punctuation or space
// marks that touch a word expand to that word; if they touch no word, they
// expand over the spaces/tabs they touch instead.
function expandGrammarRange(text, from, to) {
  let a = from;
  let b = to;
  while (a > 0) {
    const prev = text[a - 1];
    if (isWordChar(prev)) {
      a -= 1;
      continue;
    }
    if ((prev === "'" || prev === '’') && a - 2 >= 0 && isWordChar(text[a - 2])) {
      a -= 1;
      continue;
    }
    break;
  }
  while (b < text.length) {
    const next = text[b];
    if (isWordChar(next)) {
      b += 1;
      continue;
    }
    if ((next === "'" || next === '’') && b + 1 < text.length && isWordChar(text[b + 1])) {
      b += 1;
      continue;
    }
    break;
  }
  if (a === from && b === to && !/[\p{L}\p{N}]/u.test(text.slice(from, to))) {
    while (a > 0 && (text[a - 1] === ' ' || text[a - 1] === '\t')) a -= 1;
    while (b < text.length && (text[b] === ' ' || text[b] === '\t')) b += 1;
  }
  return { from: a, to: b };
}

export function runGrammar(_source, analysis) {
  const masked = analysis.masked || '';
  const tableRanges = analysis.tableLineRanges || [];
  const diagnostics = [];

  const add = (from, to, message, suggestions) => {
    if (to <= from) return;
    const expanded = expandGrammarRange(masked, from, to);
    const fixed = (suggestions || []).map((suggestion) => {
      if (!suggestion || typeof suggestion.replacement !== 'string') return suggestion;
      return {
        ...suggestion,
        from: Number.isFinite(suggestion.from) ? suggestion.from : from,
        to: Number.isFinite(suggestion.to) ? suggestion.to : to,
      };
    });
    diagnostics.push({
      from: expanded.from,
      to: expanded.to,
      category: 'grammar',
      message,
      suggestions: fixed,
    });
  };

  // 1. Repeated words.
  for (const match of masked.matchAll(/\b([A-Za-z][A-Za-z'’]*)[ \t]+\1\b/gi)) {
    const word = match[1];
    const lower = word.toLowerCase();
    if (lower === 'had' || lower === 'that') continue;
    add(match.index, match.index + match[0].length, `Repeated word: "${word}".`, [
      { label: 'Remove duplicate', replacement: word },
    ]);
  }

  // 2. Double spaces (outside tables and indentation).
  for (const match of masked.matchAll(/(?<=[^\s\u0001])[ \t]{2,}(?=[^\s\u0001])/g)) {
    const from = match.index;
    const to = from + match[0].length;
    if (overlapsTable(tableRanges, from, to)) continue;
    add(from, to, 'Use one space between words.', [{ label: 'Use one space', replacement: ' ' }]);
  }

  // 3. Space before punctuation.
  for (const match of masked.matchAll(/(?<=[^\s\u0001])[ \t]+([.,;:!?])/g)) {
    const from = match.index;
    const to = from + match[0].length - 1;
    if (overlapsTable(tableRanges, from, to)) continue;
    add(from, to, `Remove the space before "${match[1]}".`, [{ label: 'Remove space', replacement: '' }]);
  }

  // 4. Missing space after punctuation.
  for (const match of masked.matchAll(/([A-Za-z]{2,})([,;:!?])([A-Za-z])/g)) {
    const p = match.index + match[1].length;
    add(p, p + 1, `Add a space after "${match[2]}".`, [
      { label: 'Add space', replacement: `${match[2]} ` },
    ]);
  }
  for (const match of masked.matchAll(/([a-z]{3,})\.([A-Z][a-z])/g)) {
    const p = match.index + match[1].length;
    add(p, p + 1, 'Add a space after ".".', [{ label: 'Add space', replacement: '. ' }]);
  }

  // 5. Repeated exclamation / question marks.
  for (const match of masked.matchAll(/([!?])\1+/g)) {
    const mark = match[1];
    add(match.index, match.index + match[0].length, `Use one "${mark}".`, [
      { label: `Use one "${mark}"`, replacement: mark },
    ]);
  }

  // 6. a / an.
  for (const match of masked.matchAll(/\b([Aa]n?)\b[ \t]+([A-Za-z][A-Za-z'’-]*)/g)) {
    const article = match[1];
    const next = match[2];
    const lower = article.toLowerCase();
    if (lower !== 'a' && lower !== 'an') continue;
    const wantsAn = needsAn(next);
    if ((lower === 'an') === wantsAn) continue;
    const correctLower = wantsAn ? 'an' : 'a';
    const correct = article[0] === article[0].toUpperCase()
      ? correctLower.charAt(0).toUpperCase() + correctLower.slice(1)
      : correctLower;
    add(match.index, match.index + article.length, `Use "${correct}" before "${next}".`, [
      { label: `Change to "${correct}"`, replacement: correct },
    ]);
  }

  // 7. Common confusions and wordy phrases.
  for (const rule of PHRASES) {
    for (const match of masked.matchAll(rule.re)) {
      const replacement = typeof rule.to === 'function' ? rule.to(match) : matchCase(match[0], rule.to);
      add(match.index, match.index + match[0].length, rule.message, [
        { label: `Change to "${replacement}"`, replacement },
      ]);
    }
  }

  // 8. Sentence capitalization after . ! ?
  for (const match of masked.matchAll(/([.!?])[ \t]+([a-z][a-z'’]*)/g)) {
    const punctPos = match.index;
    if (overlapsTable(tableRanges, punctPos, punctPos + 1)) continue;
    const before = masked.slice(Math.max(0, punctPos - 40), punctPos);
    const token = before.match(/([A-Za-z]+(?:\.[A-Za-z]+)*)$/);
    const prev = token ? token[1] : '';
    if (prev) {
      const normalized = prev.toLowerCase().replace(/\./g, '');
      if (prev.length === 1 || ABBREVIATIONS.has(normalized)) continue;
    }
    const word = match[2];
    const wordStart = match.index + match[0].length - word.length;
    const cap = word[0].toUpperCase();
    add(wordStart, wordStart + 1, 'Start the sentence with a capital letter.', [
      { label: `Capitalize "${cap}"`, replacement: cap },
    ]);
  }

  // 9. Paragraph start capitalization.
  const lines = getLines(masked);
  let prevBlank = true;
  for (const line of lines) {
    const textLine = line.text;
    if (!textLine.trim()) {
      prevBlank = true;
      continue;
    }
    const first = textLine.match(/^[ \t]*(\S)/);
    if (!first || first[1] === SENTINEL) {
      prevBlank = false;
      continue;
    }
    if (overlapsTable(tableRanges, line.from, line.to)) {
      prevBlank = false;
      continue;
    }
    if (prevBlank) {
      const lead = textLine.match(/^[ \t]*([a-z][a-z'’]*)/);
      if (lead && lead[1].length > 1) {
        const word = lead[1];
        const wordStart = line.from + lead[0].length - word.length;
        const cap = word[0].toUpperCase();
        add(wordStart, wordStart + 1, 'Start the sentence with a capital letter.', [
          { label: `Capitalize "${cap}"`, replacement: cap },
        ]);
      }
    }
    prevBlank = false;
  }

  return diagnostics;
}
