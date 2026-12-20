// Code syntax (green tier): parse fenced code blocks with Lezer parsers.
// Only known language tags are checked. Unknown tags are skipped.

import { parser as javascriptParser } from '@lezer/javascript';
import { parser as jsonParser } from '@lezer/json';
import { parser as pythonParser } from '@lezer/python';
import { parser as cssParser } from '@lezer/css';
import { parser as htmlParser } from '@lezer/html';

const PARSERS = new Map([
  ['js', { parser: javascriptParser, label: 'JavaScript' }],
  ['javascript', { parser: javascriptParser, label: 'JavaScript' }],
  ['jsx', { parser: javascriptParser, label: 'JavaScript' }],
  ['mjs', { parser: javascriptParser, label: 'JavaScript' }],
  ['cjs', { parser: javascriptParser, label: 'JavaScript' }],
  ['ts', { parser: javascriptParser, label: 'TypeScript' }],
  ['typescript', { parser: javascriptParser, label: 'TypeScript' }],
  ['tsx', { parser: javascriptParser, label: 'TypeScript' }],
  ['json', { parser: jsonParser, label: 'JSON' }],
  ['jsonc', { parser: jsonParser, label: 'JSON' }],
  ['py', { parser: pythonParser, label: 'Python' }],
  ['python', { parser: pythonParser, label: 'Python' }],
  ['python3', { parser: pythonParser, label: 'Python' }],
  ['css', { parser: cssParser, label: 'CSS' }],
  ['html', { parser: htmlParser, label: 'HTML' }],
  ['htm', { parser: htmlParser, label: 'HTML' }],
]);

const MAX_ERRORS_PER_BLOCK = 25;

export function checkCodeBlocks(source, codeBlocks = []) {
  const diagnostics = [];
  for (const block of codeBlocks) {
    if (!block.closed) continue;
    const entry = PARSERS.get(String(block.lang || '').toLowerCase());
    if (!entry) continue;
    const code = source.slice(block.contentFrom, block.contentTo);
    if (!code.trim()) continue;

    let tree;
    try {
      tree = entry.parser.parse(code);
    } catch {
      continue;
    }

    const seen = new Set();
    let count = 0;
    tree.iterate({
      enter(node) {
        if (count >= MAX_ERRORS_PER_BLOCK) return false;
        if (!node.type.isError) return;
        let from = node.from;
        let to = node.to;
        if (from === to) {
          // Lezer often reports errors at a point. Underline the nearest real
          // character instead (on this line first, then backwards).
          let chosen = -1;
          if (from < code.length && !/\s/.test(code[from])) {
            chosen = from;
          } else {
            let a = from - 1;
            while (a >= 0 && /\s/.test(code[a])) a -= 1;
            if (a >= 0) {
              chosen = a;
            } else {
              let b = from;
              while (b < code.length && /\s/.test(code[b])) b += 1;
              if (b < code.length) chosen = b;
            }
          }
          if (chosen < 0) return;
          from = chosen;
          to = chosen + 1;
        }
        if (to <= from) return;
        while (from < to && /\s/.test(code[from])) from += 1;
        while (to > from && /\s/.test(code[to - 1])) to -= 1;
        if (to <= from) return;
        const absFrom = block.contentFrom + from;
        const absTo = block.contentFrom + to;
        const key = `${absFrom}:${absTo}`;
        if (seen.has(key)) return;
        seen.add(key);
        count += 1;
        diagnostics.push({
          from: absFrom,
          to: absTo,
          category: 'syntax',
          message: `Syntax error in this ${entry.label} code block.`,
          suggestions: [],
        });
      },
    });
  }
  return diagnostics;
}
