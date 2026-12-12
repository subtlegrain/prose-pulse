/** Style detectors. Pure: operate on split sentences, return issues. */
import type { Sentence } from './split';

export type IssueKind = 'monotony' | 'long' | 'passive' | 'hedge' | 'opener' | 'adverb';

export interface Issue {
  kind: IssueKind;
  /** Sentences this issue covers (a monotony run covers several). */
  sentences: number[];
  message: string;
  /** Offending words or phrases, for display. */
  terms?: string[];
}

export const ISSUE_LABEL: Record<IssueKind, string> = {
  monotony: 'Same-length run',
  long: 'Long sentence',
  passive: 'Passive voice',
  hedge: 'Hedge / filler',
  opener: 'Repeated opener',
  adverb: 'Adverb pile-up',
};

/** Priority when a sentence carries several issues (first wins its colour). */
export const ISSUE_PRIORITY: IssueKind[] = ['long', 'monotony', 'passive', 'opener', 'hedge', 'adverb'];

export const LONG_SENTENCE = 30;
export const RUN_MIN = 3;

/** Two lengths are "similar" if they differ by at most this much. */
export function similarTolerance(a: number, b: number): number {
  return Math.max(2, Math.round(0.2 * Math.max(a, b)));
}

export function detectMonotony(sents: Sentence[]): Issue[] {
  const issues: Issue[] = [];
  let i = 0;
  while (i < sents.length) {
    let lo = sents[i].wordCount;
    let hi = lo;
    let j = i + 1;
    while (j < sents.length) {
      const w = sents[j].wordCount;
      const nlo = Math.min(lo, w);
      const nhi = Math.max(hi, w);
      if (nhi - nlo > similarTolerance(nlo, nhi)) break;
      lo = nlo;
      hi = nhi;
      j++;
    }
    if (j - i >= RUN_MIN && lo >= 4) {
      const ids = [];
      for (let k = i; k < j; k++) ids.push(k);
      issues.push({
        kind: 'monotony',
        sentences: ids,
        message: `${ids.length} sentences in a row of ${lo === hi ? lo : `${lo}–${hi}`} words`,
      });
      i = j;
    } else {
      i++;
    }
  }
  return issues;
}

export function detectLong(sents: Sentence[]): Issue[] {
  return sents
    .filter((s) => s.wordCount > LONG_SENTENCE)
    .map((s) => ({ kind: 'long' as const, sentences: [s.index], message: `${s.wordCount} words — consider splitting` }));
}

const BE = '(?:am|is|are|was|were|be|been|being|get|gets|got|gotten|getting)';
const IRREGULAR =
  'known|written|given|taken|made|done|seen|shown|built|sent|held|brought|told|found|chosen|driven|broken|spoken|led|paid|kept|left|thrown|won|begun|caught|sold|bought|taught|thought|felt|heard|lost|meant|met|read|said|understood|forgotten|hidden|stolen|frozen|grown|drawn|worn|torn|born|eaten|beaten|ridden|shaken|woken|put|set|cut|hit|hurt|shut|spread';
/** Adjectives ending in -ed that read as states, not passives. */
const NOT_PASSIVE = new Set([
  'interested', 'excited', 'tired', 'bored', 'used', 'supposed', 'concerned', 'pleased',
  'married', 'involved', 'experienced', 'qualified', 'skilled', 'talented', 'dedicated',
  'motivated', 'detailed', 'based', 'located', 'related', 'advanced', 'complicated',
  'determined', 'prepared', 'convinced', 'thrilled', 'delighted', 'committed', 'need', 'speed',
  'red', 'bed', 'shed', 'seed', 'feed', 'weed',
]);
const PASSIVE_RE = new RegExp(`\\b${BE}\\s+(?:(?:not|never|also|just|already|often|\\w+ly)\\s+)?(\\w+ed|${IRREGULAR})\\b`, 'gi');

export function findPassive(text: string): string[] {
  const hits: string[] = [];
  for (const m of text.matchAll(PASSIVE_RE)) {
    if (NOT_PASSIVE.has(m[1].toLowerCase())) continue;
    hits.push(m[0]);
  }
  return hits;
}

export function detectPassive(sents: Sentence[]): Issue[] {
  const out: Issue[] = [];
  for (const s of sents) {
    const hits = findPassive(s.text);
    if (hits.length) out.push({ kind: 'passive', sentences: [s.index], message: `Passive: “${hits[0]}”`, terms: hits });
  }
  return out;
}

export const HEDGES = [
  'i think', 'i believe', 'i feel', 'i guess', 'it seems', 'seems to', 'sort of', 'kind of',
  'in order to', 'pretty much', 'a bit', 'a little bit', 'to be honest', 'needless to say',
  'just', 'really', 'very', 'quite', 'basically', 'actually', 'perhaps', 'maybe', 'somewhat',
  'arguably', 'literally', 'simply', 'probably', 'possibly', 'fairly', 'rather', 'totally',
  'definitely', 'honestly', 'essentially',
];
const HEDGE_RE = new RegExp(`\\b(?:${HEDGES.map((h) => h.replace(/ /g, '\\s+')).join('|')})\\b`, 'gi');

export function findHedges(text: string): string[] {
  return [...text.matchAll(HEDGE_RE)].map((m) => m[0].toLowerCase().replace(/\s+/g, ' '));
}

export function detectHedges(sents: Sentence[]): Issue[] {
  const out: Issue[] = [];
  for (const s of sents) {
    const hits = findHedges(s.text);
    if (hits.length) out.push({ kind: 'hedge', sentences: [s.index], message: `Filler: ${hits.map((h) => `“${h}”`).join(', ')}`, terms: hits });
  }
  return out;
}

export function opener(s: Sentence): string {
  return (s.words[0] ?? '').toLowerCase().replace(/[’']/g, "'");
}

/** Flags a sentence that starts with the same word as the one before it. */
export function detectOpeners(sents: Sentence[]): Issue[] {
  const out: Issue[] = [];
  for (let i = 1; i < sents.length; i++) {
    const a = opener(sents[i - 1]);
    const b = opener(sents[i]);
    if (a && a === b) {
      out.push({ kind: 'opener', sentences: [i], message: `Starts with “${sents[i].words[0]}” again`, terms: [sents[i].words[0]] });
    }
  }
  return out;
}

const LY_NOT_ADVERB = new Set([
  'only', 'family', 'early', 'reply', 'apply', 'supply', 'daily', 'weekly', 'monthly', 'yearly',
  'holy', 'ugly', 'july', 'italy', 'belly', 'fly', 'rely', 'ally', 'bully', 'jelly', 'friendly',
  'lonely', 'lovely', 'silly', 'costly', 'assembly', 'anomaly', 'likely', 'unlikely', 'elderly',
  'curly', 'hourly', 'lively', 'orderly', 'timely', 'comply', 'multiply', 'imply', 'butterfly',
  'emily', 'lily', 'sally', 'holly', 'kelly', 'molly', 'rally', 'tally', 'monopoly', 'firefly',
]);

export function findAdverbs(text: string): string[] {
  const words = text.match(/[A-Za-z]+/g) ?? [];
  return words.filter((w) => {
    const l = w.toLowerCase();
    return l.length > 4 && l.endsWith('ly') && !LY_NOT_ADVERB.has(l);
  });
}

/** Flags sentences with two or more -ly adverbs. */
export function detectAdverbs(sents: Sentence[]): Issue[] {
  const out: Issue[] = [];
  for (const s of sents) {
    const hits = findAdverbs(s.text);
    if (hits.length >= 2) out.push({ kind: 'adverb', sentences: [s.index], message: `${hits.length} adverbs: ${hits.join(', ')}`, terms: hits });
  }
  return out;
}

export function detectAll(sents: Sentence[]): Issue[] {
  const all = [
    ...detectMonotony(sents),
    ...detectLong(sents),
    ...detectPassive(sents),
    ...detectHedges(sents),
    ...detectOpeners(sents),
    ...detectAdverbs(sents),
  ];
  return all.sort((a, b) => a.sentences[0] - b.sentences[0] || ISSUE_PRIORITY.indexOf(a.kind) - ISSUE_PRIORITY.indexOf(b.kind));
}

/** The dominant issue kind per sentence (or null when clean). */
export function sentenceKinds(count: number, issues: Issue[]): (IssueKind | null)[] {
  const kinds: (IssueKind | null)[] = new Array(count).fill(null);
  for (const kind of ISSUE_PRIORITY) {
    for (const iss of issues) {
      if (iss.kind !== kind) continue;
      for (const idx of iss.sentences) if (idx < count && kinds[idx] === null) kinds[idx] = kind;
    }
  }
  return kinds;
}
