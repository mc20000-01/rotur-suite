// Shared text checker core: runs the enabled tiers and returns non-overlapping
// diagnostics with offsets into the original text.

import { analyzeMarkdown, analyzePlain } from './markdown-ranges.mjs';
import { runGrammar } from './grammar-rules.mjs';
import { collectSpelling } from './spelling.mjs';
import { checkCodeBlocks } from './code-syntax.mjs';

const CATEGORY_PRIORITY = { syntax: 3, spelling: 2, grammar: 1 };
const MAX_DIAGNOSTICS = 2000;

function cleanWords(words) {
  if (!Array.isArray(words)) return [];
  const seen = new Set();
  const out = [];
  for (const word of words) {
    const value = String(word || '').trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= 2000) break;
  }
  return out;
}

function cleanCorrections(corrections) {
  if (!Array.isArray(corrections)) return [];
  const seen = new Set();
  const out = [];
  for (const item of corrections) {
    if (!item) continue;
    const from = String(item.from || '').trim();
    const to = String(item.to || '').trim();
    if (!from || !to) continue;
    const key = from.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from, to });
    if (out.length >= 2000) break;
  }
  return out;
}

function finalize(all, textLength) {
  const valid = [];
  for (const diag of all) {
    if (!diag) continue;
    let from = Math.max(0, Math.min(textLength, Number(diag.from) || 0));
    let to = Math.max(0, Math.min(textLength, Number(diag.to) || 0));
    if (to <= from) continue;
    const category = diag.category === 'grammar' || diag.category === 'syntax' ? diag.category : 'spelling';
    valid.push({
      from,
      to,
      category,
      message: String(diag.message || ''),
      suggestions: Array.isArray(diag.suggestions)
        ? diag.suggestions.filter((s) => s && typeof s.label === 'string').map((s) => ({
          label: s.label,
          replacement: typeof s.replacement === 'string' ? s.replacement : undefined,
          from: Number.isFinite(s.from) ? Math.max(0, Math.min(textLength, s.from)) : undefined,
          to: Number.isFinite(s.to) ? Math.max(0, Math.min(textLength, s.to)) : undefined,
        }))
        : [],
      word: diag.word ? String(diag.word) : undefined,
    });
  }

  // Highest priority wins on overlap, then earlier and longer ranges.
  valid.sort((a, b) => (
    (CATEGORY_PRIORITY[b.category] - CATEGORY_PRIORITY[a.category])
    || (a.from - b.from)
    || (b.to - a.to)
  ));
  const kept = [];
  for (const diag of valid) {
    let overlaps = false;
    for (const other of kept) {
      if (diag.from < other.to && other.from < diag.to) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) kept.push(diag);
    if (kept.length >= MAX_DIAGNOSTICS) break;
  }
  kept.sort((a, b) => a.from - b.from || a.to - b.to);
  return kept;
}

export async function runCheck(text, options = {}) {
  const source = typeof text === 'string' ? text : '';
  const mode = options.mode === 'plain' ? 'plain' : 'markdown';
  const tiersIn = options.tiers || {};
  const tiers = {
    spelling: tiersIn.spelling !== false,
    grammar: tiersIn.grammar !== false,
    syntax: mode === 'markdown' && tiersIn.syntax !== false,
  };
  const words = cleanWords(options.words);
  const corrections = cleanCorrections(options.corrections);

  if (!tiers.spelling && !tiers.grammar && !tiers.syntax) return [];

  const analysis = mode === 'plain' ? analyzePlain(source) : analyzeMarkdown(source);
  const diagnostics = [];

  if (tiers.syntax) {
    diagnostics.push(...analysis.diagnostics);
    diagnostics.push(...checkCodeBlocks(source, analysis.codeBlocks));
  }
  if (tiers.grammar) {
    diagnostics.push(...runGrammar(source, analysis));
  }
  if (tiers.spelling) {
    diagnostics.push(...collectSpelling(analysis.masked, words, corrections));
  }

  return finalize(diagnostics, source.length);
}
