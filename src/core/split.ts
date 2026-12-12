/** Sentence splitting and word counting. Pure: no DOM. */

export interface Sentence {
  index: number;
  text: string;
  /** Offsets into the original string, [start, end). */
  start: number;
  end: number;
  words: string[];
  wordCount: number;
}

/** Abbreviations whose trailing period does not end a sentence. */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'mt', 'ft', 'vs', 'v',
  'e.g', 'i.e', 'cf', 'al', 'approx', 'dept', 'est', 'fig', 'inc', 'ltd', 'co',
  'corp', 'no', 'vol', 'pp', 'ch', 'sec', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'u.s', 'u.k', 'a.m', 'p.m',
  'ph.d', 'gen', 'col', 'lt', 'sgt', 'rev', 'hon', 'mx',
]);

const TERMINATORS = '.!?…';
const CLOSERS = `"'”’)]»`;

const WORD_RE = /[\p{L}\p{N}](?:[\p{L}\p{N}'’\-]|[.,]\p{N})*/gu;

export function countWords(text: string): string[] {
  return text.match(WORD_RE) ?? [];
}

/** The token (letters and inner dots) immediately before position `dot`. */
function tokenBefore(text: string, dot: number): string {
  let i = dot - 1;
  while (i >= 0 && /[\p{L}.]/u.test(text[i])) i--;
  return text.slice(i + 1, dot).toLowerCase();
}

function isAbbreviation(text: string, dot: number): boolean {
  const tok = tokenBefore(text, dot);
  if (!tok) return false;
  if (ABBREVIATIONS.has(tok)) return true;
  // Single capital initial, e.g. "J. R. R. Tolkien".
  if (/^\p{Lu}$/u.test(text.slice(dot - 1, dot)) && tok.length === 1) return true;
  // Dotted acronyms like "U.S.A" or "e.g" not in the list.
  if (/^(\p{L}\.)+\p{L}$/u.test(tok)) return true;
  return false;
}

/**
 * Split prose into sentences with source offsets.
 * Handles abbreviations, decimals (3.5), ellipses, closing quotes and
 * paragraph breaks (a blank line always ends a sentence).
 */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const n = text.length;
  let segStart = 0;

  const push = (start: number, end: number) => {
    // Trim whitespace while keeping offsets honest.
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end <= start) return;
    const slice = text.slice(start, end);
    const words = countWords(slice);
    if (words.length === 0) return;
    out.push({ index: out.length, text: slice, start, end, words, wordCount: words.length });
  };

  let i = 0;
  while (i < n) {
    const ch = text[i];

    // Paragraph break: newline, optional spaces, newline.
    if (ch === '\n') {
      let j = i + 1;
      while (j < n && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r')) j++;
      if (j < n && text[j] === '\n') {
        push(segStart, i);
        segStart = j + 1;
        i = j + 1;
        continue;
      }
    }

    if (TERMINATORS.includes(ch)) {
      // Decimal or inner dot ("3.14", "example.com"): no whitespace after.
      let j = i;
      while (j < n && TERMINATORS.includes(text[j])) j++;
      while (j < n && CLOSERS.includes(text[j])) j++;
      const atEnd = j >= n;
      const nextIsSpace = !atEnd && /\s/.test(text[j]);
      if (!atEnd && !nextIsSpace) {
        i = j;
        continue;
      }
      // Find next non-space character.
      let k = j;
      while (k < n && /\s/.test(text[k])) k++;
      const next = k < n ? text[k] : '';
      const singleDot = ch === '.' && j - i >= 1 && !TERMINATORS.includes(text[i + 1] ?? '');
      let boundary = true;
      if (singleDot && isAbbreviation(text, i)) boundary = false;
      // A lowercase continuation ("he said. and") is treated as the same
      // sentence only after an abbreviation or ellipsis; otherwise split.
      if (next && /\p{Ll}/u.test(next) && (ch === '…' || text.slice(i, i + 3) === '...')) boundary = false;
      // Quoted speech: `"Stop!" she said.` keeps going.
      if (next && /\p{Ll}/u.test(next) && CLOSERS.includes(text[j - 1]) && j - 1 > i) boundary = false;
      if (boundary) {
        push(segStart, j);
        segStart = j;
      }
      i = j;
      continue;
    }
    i++;
  }
  push(segStart, n);
  return out;
}
