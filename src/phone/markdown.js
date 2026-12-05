'use strict';
// Claude's messages on the phone, drawn from their Markdown: headings, bold and italic, `code`, code blocks,
// lists, quotes, tables and rules. Built element by element with textContent, never innerHTML, so nothing in a
// message can run as page code. Links stay plain text: a tap should not leave the app. Loaded after phone.js;
// uses el from it.

// A whole message → one element holding its blocks.
function markdownElement(text) {
  const box = el('div', 'md');
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let index = 0;
  while (index < lines.length) index = readBlock(lines, index, box);
  return box;
}

// Reads the block starting at `index` into `box` and answers the index after it.
function readBlock(lines, index, box) {
  const line = lines[index];
  if (!line.trim()) return index + 1;
  if (line.trimStart().startsWith('```')) return readCode(lines, index, box);
  if (/^#{1,6}\s/.test(line)) return readHeading(line, index, box);
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
    box.appendChild(el('hr'));
    return index + 1;
  }
  if (line.trimStart().startsWith('|')) return readTable(lines, index, box);
  if (line.trimStart().startsWith('>')) return readQuote(lines, index, box);
  if (listMarker(line)) return readList(lines, index, box);
  return readParagraph(lines, index, box);
}

// ---------------------------------------------------------------- blocks

function readCode(lines, index, box) {
  const code = [];
  let next = index + 1;
  while (next < lines.length && !lines[next].trimStart().startsWith('```')) code.push(lines[next++]);
  const pre = el('pre', 'md-code');
  pre.appendChild(el('code', '', code.join('\n')));
  box.appendChild(pre);
  return next + 1; // past the closing fence
}

// # to ######; the phone shows three sizes, deeper ones look like the third.
function readHeading(line, index, box) {
  const level = Math.min(3, line.match(/^#+/)[0].length);
  box.appendChild(inline(el('div', `md-h${level}`), line.replace(/^#+\s*/, '').replace(/\s*#+\s*$/, '')));
  return index + 1;
}

function readQuote(lines, index, box) {
  const quoted = [];
  let next = index;
  while (next < lines.length && lines[next].trimStart().startsWith('>')) quoted.push(lines[next++].replace(/^\s*>\s?/, ''));
  const quote = el('blockquote', 'md-quote');
  quote.appendChild(markdownElement(quoted.join('\n')));
  box.appendChild(quote);
  return next;
}

// Lines up to the next blank line or the next block of another kind, kept as separate lines.
function readParagraph(lines, index, box) {
  const paragraph = el('p', 'md-p');
  let next = index;
  while (next < lines.length && lines[next].trim() && !startsOtherBlock(lines[next])) {
    if (next > index) paragraph.appendChild(el('br'));
    inline(paragraph, lines[next++]);
  }
  box.appendChild(paragraph);
  return next;
}

function startsOtherBlock(line) {
  return /^#{1,6}\s/.test(line) || line.trimStart().startsWith('```') || line.trimStart().startsWith('|') || line.trimStart().startsWith('>') || !!listMarker(line);
}

// ---------------------------------------------------------------- lists

// "- item", "* item", "1. item" → { ordered, depth, text }; null for any other line.
function listMarker(line) {
  const match = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
  if (!match) return null;
  return { ordered: /\d/.test(match[2]), depth: Math.floor(match[1].length / 2), text: match[3] };
}

// One list; deeper items go into a list inside the item above them, and a numbered list right after a
// bulleted one (or the other way round) starts a list of its own. An indented line without a marker continues
// the item above it.
function readList(lines, index, box) {
  const first = listMarker(lines[index]);
  const list = el(first.ordered ? 'ol' : 'ul', 'md-list');
  let next = index;
  let lastItem = null;
  while (next < lines.length) {
    const marker = listMarker(lines[next]);
    if (marker && marker.depth > first.depth && lastItem) {
      next = readList(lines, next, lastItem);
      continue;
    }
    if (marker && marker.depth === first.depth && marker.ordered === first.ordered) {
      lastItem = inline(el('li'), marker.text);
      list.appendChild(lastItem);
      next++;
      continue;
    }
    if (!marker && lastItem && lines[next].trim() && /^\s+/.test(lines[next])) {
      lastItem.appendChild(el('br'));
      inline(lastItem, lines[next++].trim());
      continue;
    }
    break;
  }
  box.appendChild(list);
  return next;
}

// ---------------------------------------------------------------- tables

// | a | b | rows; the |---|---| line under the head is skipped. Wide tables scroll sideways inside the bubble.
function readTable(lines, index, box) {
  const rows = [];
  let next = index;
  while (next < lines.length && lines[next].trimStart().startsWith('|')) rows.push(lines[next++]);
  const scroller = el('div', 'md-table-wrap');
  const table = el('table', 'md-table');
  rows.forEach((row, rowIndex) => {
    if (/^\s*\|[\s:|-]+\|\s*$/.test(row)) return; // the separator line
    const tr = el('tr');
    for (const cell of tableCells(row)) tr.appendChild(inline(el(rowIndex === 0 ? 'th' : 'td'), cell));
    table.appendChild(tr);
  });
  scroller.appendChild(table);
  box.appendChild(scroller);
  return next;
}

function tableCells(row) {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

// ---------------------------------------------------------------- inside a line

// `code`, **bold**, *italic* or _italic_, and [text](link) shown as its text. The pattern finds the next of
// these; the text before it goes in as it is.
const INLINE_PATTERN = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|\b_[^_\s][^_]*_\b|\[[^\]]+\]\([^)]+\))/;

function inline(parent, text) {
  let rest = text;
  while (rest) {
    const match = rest.match(INLINE_PATTERN);
    if (!match) {
      parent.appendChild(document.createTextNode(rest));
      break;
    }
    if (match.index) parent.appendChild(document.createTextNode(rest.slice(0, match.index)));
    parent.appendChild(inlinePiece(match[0]));
    rest = rest.slice(match.index + match[0].length);
  }
  return parent;
}

function inlinePiece(token) {
  if (token.startsWith('`')) return el('code', 'md-inline-code', token.slice(1, -1));
  if (token.startsWith('**') || token.startsWith('__')) return inline(el('strong'), token.slice(2, -2));
  if (token.startsWith('[')) return el('span', 'md-link', token.slice(1, token.indexOf('](')));
  return inline(el('em'), token.slice(1, -1));
}
