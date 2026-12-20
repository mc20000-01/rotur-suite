// Markdown scanner for the shared text checker.
// Builds a masked copy of the text (same length, same offsets) where code,
// URLs, HTML tags and Markdown syntax tokens are replaced with a sentinel.
// Also returns Markdown syntax diagnostics (green tier) and fenced code blocks.

export const SENTINEL = '\u0001';

function getLines(text) {
  const lines = [];
  let start = 0;
  for (let i = 0; i <= text.length; i += 1) {
    if (i === text.length || text[i] === '\n') {
      let end = i;
      if (end > start && text[end - 1] === '\r') end -= 1;
      lines.push({ from: start, to: end, next: i + 1, text: text.slice(start, end) });
      start = i + 1;
    }
  }
  return lines;
}

function markRange(kind, text, from, to) {
  const a = Math.max(0, from);
  const b = Math.min(text.length, to);
  for (let i = a; i < b; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') continue;
    kind[i] = 1;
  }
}

function buildMasked(text, kind) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') out += ch;
    else if (kind[i]) out += SENTINEL;
    else out += ch;
  }
  return out;
}

function splitCells(row) {
  const s = row.trim();
  const cells = [];
  let cur = '';
  let escaped = false;
  for (const ch of s) {
    if (escaped) {
      cur += ch;
      escaped = false;
    } else if (ch === '\\') {
      cur += ch;
      escaped = true;
    } else if (ch === '|') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  if (s.startsWith('|')) cells.shift();
  if (/(^|[^\\])\|$/.test(s) && cells.length) cells.pop();
  return cells.map((cell) => cell.trim());
}

function isDelimiterRow(row) {
  if (!row.includes('|')) return false;
  const cells = splitCells(row);
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell));
}

function buildRow(cells) {
  return `| ${cells.join(' | ')} |`;
}

function plural(count) {
  return `${count} column${count === 1 ? '' : 's'}`;
}

export function analyzeMarkdown(text) {
  const kind = new Uint8Array(text.length);
  const diagnostics = [];
  const codeBlocks = [];
  const lines = getLines(text);

  // Front matter at the very top is not prose.
  let firstLine = 0;
  if (lines.length && lines[0].text === '---') {
    for (let j = 1; j < lines.length; j += 1) {
      if (lines[j].text === '---' || lines[j].text === '...') {
        markRange(kind, text, 0, lines[j].to);
        firstLine = j + 1;
        break;
      }
    }
  }

  // Fenced code blocks.
  for (let i = firstLine; i < lines.length; i += 1) {
    const line = lines[i];
    const open = line.text.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);
    if (!open) continue;
    const fence = open[2];
    const fenceChar = fence[0] === '`' ? '`' : '~';
    const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fence.length},}[ \\t]*$`);
    let j = i + 1;
    for (; j < lines.length; j += 1) {
      if (closeRe.test(lines[j].text)) break;
    }
    const closed = j < lines.length;
    const info = open[3].trim();
    const lang = (info.split(/[\s{]+/)[0] || '').replace(/^\./, '').toLowerCase();
    const contentFrom = Math.min(text.length, line.next);
    const contentTo = closed ? lines[j].from : text.length;
    const to = closed ? lines[j].to : text.length;
    codeBlocks.push({ from: line.from, to, contentFrom, contentTo, lang, closed, fence });
    markRange(kind, text, line.from, to);
    if (!closed) {
      const closing = `${open[1]}${fence}`;
      const insertion = text.endsWith('\n') ? closing : `\n${closing}`;
      diagnostics.push({
        from: line.from,
        to: line.to,
        category: 'syntax',
        message: 'This code block is never closed.',
        suggestions: [{ label: `Add closing ${fence}`, replacement: insertion, from: text.length, to: text.length }],
      });
    }
    i = closed ? j : lines.length;
  }

  // GFM tables.
  const tableRanges = [];
  const tableRows = new Set();
  const separatorRows = new Set();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (kind[line.from] || !line.text.includes('|')) continue;
    if (i + 1 >= lines.length) continue;
    const next = lines[i + 1];
    if (kind[next.from] || !isDelimiterRow(next.text)) continue;
    const headerCells = splitCells(line.text);
    const delimCells = splitCells(next.text);
    if (!headerCells.length) continue;

    tableRows.add(i);
    tableRows.add(i + 1);
    separatorRows.add(i + 1);
    tableRanges.push({ from: line.from, to: line.to }, { from: next.from, to: next.to });

    if (headerCells.length !== delimCells.length) {
      diagnostics.push({
        from: next.from,
        to: next.to,
        category: 'syntax',
        message: `Table separator has ${plural(delimCells.length)}; the header has ${plural(headerCells.length)}.`,
        suggestions: [{
          label: `Use ${plural(headerCells.length)}`,
          replacement: buildRow(Array(headerCells.length).fill('---')),
        }],
      });
    }

    let j = i + 2;
    for (; j < lines.length; j += 1) {
      const row = lines[j];
      if (kind[row.from] || !row.text.trim() || !row.text.includes('|')) break;
      if (/^ {0,3}#{1,6}(?:\s|$)/.test(row.text)) break;
      tableRows.add(j);
      tableRanges.push({ from: row.from, to: row.to });
      const cells = splitCells(row.text);
      if (cells.length !== headerCells.length) {
        const fitted = cells.slice(0, headerCells.length);
        while (fitted.length < headerCells.length) fitted.push('');
        diagnostics.push({
          from: row.from,
          to: row.to,
          category: 'syntax',
          message: `Table row has ${cells.length} cell${cells.length === 1 ? '' : 's'}; the header has ${plural(headerCells.length)}.`,
          suggestions: [{
            label: `Make this row ${plural(headerCells.length)}`,
            replacement: buildRow(fitted),
          }],
        });
      }
    }
    i = j - 1;
  }

  function scanInlineCode(line, kindArr) {
    const s = line.text;
    const base = line.from;
    let p = 0;
    while (p < s.length) {
      if (s[p] !== '`') {
        p += 1;
        continue;
      }
      let run = 1;
      while (s[p + run] === '`') run += 1;
      let q = p + run;
      let found = -1;
      while (q < s.length) {
        if (s[q] === '`') {
          let r = 1;
          while (s[q + r] === '`') r += 1;
          if (r === run) {
            found = q;
            break;
          }
          q += r;
        } else {
          q += 1;
        }
      }
      if (found >= 0) {
        markRange(kindArr, text, base + p, base + found + run);
        p = found + run;
      } else {
        for (let k = p; k < p + run; k += 1) kindArr[base + k] = 1;
        p += run;
      }
    }
  }

  function scanLinks(line, kindArr) {
    const s = line.text;
    const base = line.from;
    for (let p = 0; p < s.length; p += 1) {
      if (kindArr[base + p] !== 0) continue;
      if (s[p] === '\\') {
        p += 1;
        continue;
      }
      const isImage = s[p] === '!' && s[p + 1] === '[' && kindArr[base + p + 1] === 0;
      if (!isImage && s[p] !== '[') continue;
      const open = isImage ? p + 1 : p;
      let depth = 0;
      let q = open;
      for (; q < s.length; q += 1) {
        if (kindArr[base + q] !== 0) break;
        if (s[q] === '\\') {
          q += 1;
          continue;
        }
        if (s[q] === '[') depth += 1;
        else if (s[q] === ']') {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      if (q >= s.length || s[q] !== ']' || kindArr[base + q] !== 0) continue;

      if (s[q + 1] === '(') {
        if (isImage) kindArr[base + p] = 1;
        kindArr[base + open] = 1;
        kindArr[base + q] = 1;
        let r = q + 2;
        let pdepth = 1;
        let close = -1;
        for (; r < s.length; r += 1) {
          if (kindArr[base + r] !== 0) break;
          if (s[r] === '\\') {
            r += 1;
            continue;
          }
          if (s[r] === '(') pdepth += 1;
          else if (s[r] === ')') {
            pdepth -= 1;
            if (pdepth === 0) {
              close = r;
              break;
            }
          }
        }
        if (close >= 0) {
          const dest = s.slice(q + 2, close);
          markRange(kindArr, text, base + q + 1, base + close + 1);
          if (!dest.trim()) {
            diagnostics.push({
              from: base + q + 1,
              to: base + close + 1,
              category: 'syntax',
              message: `This ${isImage ? 'image' : 'link'} has an empty URL.`,
              suggestions: [],
            });
          }
          p = close;
        } else {
          const from = base + q + 1;
          const to = base + s.length;
          markRange(kindArr, text, from, to);
          diagnostics.push({
            from,
            to,
            category: 'syntax',
            message: `This ${isImage ? 'image' : 'link'} is missing a closing ")".`,
            suggestions: [{ label: 'Add ")"', replacement: ')', from: base + s.length, to: base + s.length }],
          });
          p = s.length;
        }
        continue;
      }

      if (s[q + 1] === '[') {
        let r = q + 2;
        while (r < s.length && s[r] !== ']') r += 1;
        if (r < s.length) {
          if (isImage) kindArr[base + p] = 1;
          kindArr[base + open] = 1;
          kindArr[base + q] = 1;
          markRange(kindArr, text, base + q + 1, base + r + 1);
          p = r;
          continue;
        }
      }
      p = q;
    }
  }

  function scanUrlsAndTags(line, kindArr) {
    const s = line.text;
    const base = line.from;
    for (let p = 0; p < s.length; p += 1) {
      if (kindArr[base + p] !== 0) continue;
      if (s[p] === '<') {
        const q = s.indexOf('>', p + 1);
        if (q > p) {
          const inner = s.slice(p + 1, q);
          const isAutolink = /^(?:https?:\/\/|mailto:)\S+$/i.test(inner);
          const isTag = /^\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?\/?$/.test(inner) || /^!--/.test(inner) || /^!/.test(inner);
          if (isAutolink || isTag) {
            markRange(kindArr, text, base + p, base + q + 1);
            p = q;
            continue;
          }
        }
      }
      const prev = p === 0 ? '' : s[p - 1];
      if (prev && !/[\s(\[{<]/.test(prev)) continue;
      const rest = s.slice(p);
      const m = rest.match(/^(?:https?:\/\/|ftp:\/\/|mailto:|www\.)[^\s<>]+/i);
      if (!m) continue;
      let url = m[0];
      while (url.length && /[.,;:!?)\]}'"”’]/.test(url[url.length - 1])) url = url.slice(0, -1);
      if (url.length < 4) continue;
      markRange(kindArr, text, base + p, base + p + url.length);
      p += url.length - 1;
    }
  }

  function scanBlockSyntaxAndEmphasis(line, kindArr, isTableRow) {
    const s = line.text;
    const base = line.from;
    const len = s.length;
    const markChar = (p) => {
      if (p >= 0 && p < len && kindArr[base + p] === 0) kindArr[base + p] = 1;
    };

    if (!isTableRow) {
      // Horizontal rule.
      if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(s)) {
        markRange(kindArr, text, line.from, line.to);
        return;
      }

      // Heading.
      const heading = s.match(/^( {0,3})(#{1,})(.*)$/);
      if (heading) {
        const hashStart = heading[1].length;
        const hashes = heading[2];
        const rest = heading[3];
        if (hashes.length > 6) {
          diagnostics.push({
            from: base + hashStart,
            to: base + hashStart + hashes.length,
            category: 'syntax',
            message: 'A heading can use at most six "#" marks.',
            suggestions: [{ label: 'Use six "#"', replacement: '######' }],
          });
        } else if (rest.length > 0 && !/^[ \t]/.test(rest)) {
          diagnostics.push({
            from: base + hashStart,
            to: base + hashStart + hashes.length,
            category: 'syntax',
            message: 'Add a space between "#" and the heading text.',
            suggestions: [{ label: 'Add space', replacement: `${hashes} ` }],
          });
        }
        for (let p = 0; p < hashes.length; p += 1) markChar(hashStart + p);
        const trailing = rest.match(/[ \t]#+[ \t]*$/);
        if (trailing) {
          const start = hashStart + hashes.length + trailing.index;
          for (let p = start; p < len; p += 1) {
            if (s[p] === '#') markChar(p);
          }
        }
      } else {
        // Blockquote markers.
        const quote = s.match(/^ {0,3}>+/);
        if (quote) {
          for (let p = 0; p < quote[0].length; p += 1) {
            if (s[p] === '>') markChar(p);
          }
        }
        // List and task markers.
        const list = s.match(/^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(\[[ xX]\])?/);
        if (list) {
          const mStart = list[1].length;
          const marker = list[2];
          for (let p = mStart; p < mStart + marker.length; p += 1) markChar(p);
          if (list[4]) {
            const taskStart = mStart + marker.length + list[3].length;
            for (let p = taskStart; p < taskStart + list[4].length; p += 1) markChar(p);
          }
        }
      }
    }

    // Emphasis / escape markers.
    for (let p = 0; p < len; p += 1) {
      const idx = base + p;
      if (kindArr[idx] !== 0) continue;
      const ch = s[p];
      if (ch === '\\') {
        markChar(p);
        p += 1;
        continue;
      }
      if (ch === '*' || ch === '_') {
        markChar(p);
      } else if (ch === '~' && (s[p + 1] === '~' || s[p - 1] === '~')) {
        markChar(p);
      }
    }
  }

  // Inline scanning per line.
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const base = line.from;
    if (kind[base]) continue;

    if (separatorRows.has(i)) {
      markRange(kind, text, line.from, line.to);
      continue;
    }

    // Reference definitions are not prose.
    if (/^ {0,3}\[[^\]]+\]:/.test(line.text)) {
      markRange(kind, text, line.from, line.to);
      continue;
    }

    scanInlineCode(line, kind);
    scanLinks(line, kind);
    scanUrlsAndTags(line, kind);

    if (tableRows.has(i)) {
      const s = line.text;
      for (let p = 0; p < s.length; p += 1) {
        if (s[p] === '|' && kind[base + p] === 0 && (p === 0 || s[p - 1] !== '\\')) {
          kind[base + p] = 1;
        }
      }
    }

    scanBlockSyntaxAndEmphasis(line, kind, tableRows.has(i));
  }

  return {
    masked: buildMasked(text, kind),
    codeBlocks,
    tableLineRanges: tableRanges,
    diagnostics,
  };
}

// Plain text (no Markdown): only mask links so they are not spell-checked.
export function analyzePlain(text) {
  const kind = new Uint8Array(text.length);
  const re = /(?:https?:\/\/|ftp:\/\/|mailto:|www\.)[^\s<>]+/gi;
  let match;
  while ((match = re.exec(text))) {
    const url = match[0].replace(/[.,;:!?)\]}'"”’]+$/, '');
    if (url.length >= 4) markRange(kind, text, match.index, match.index + url.length);
  }
  return {
    masked: buildMasked(text, kind),
    codeBlocks: [],
    tableLineRanges: [],
    diagnostics: [],
  };
}
