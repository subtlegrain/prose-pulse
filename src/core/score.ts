/** Variety score 0-100 with one-line reasons. Pure. */
import type { Sentence } from './split';
import { detectAll, type Issue, sentenceKinds, type IssueKind } from './detect';
import { splitSentences } from './split';
import { findAdverbs } from './detect';

export interface Reason {
  tone: 'good' | 'bad';
  text: string;
}

export interface Analysis {
  sentences: Sentence[];
  issues: Issue[];
  kinds: (IssueKind | null)[];
  score: number;
  label: string;
  reasons: Reason[];
  stats: { words: number; mean: number; cv: number; min: number; max: number; adverbDensity: number };
}

export function lengthStats(counts: number[]) {
  if (!counts.length) return { mean: 0, cv: 0, min: 0, max: 0 };
  const mean = counts.reduce((a, b) => a + b, 0) / counts.length;
  const variance = counts.reduce((a, b) => a + (b - mean) ** 2, 0) / counts.length;
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  return { mean, cv, min: Math.min(...counts), max: Math.max(...counts) };
}

export function scoreLabel(score: number): string {
  if (score >= 80) return 'Groove';
  if (score >= 60) return 'Swing';
  if (score >= 40) return 'Steady';
  return 'Drone';
}

export function scoreAnalysis(sentences: Sentence[], issues: Issue[]): { score: number; reasons: Reason[]; adverbDensity: number } {
  const counts = sentences.map((s) => s.wordCount);
  const n = counts.length;
  const reasons: Reason[] = [];
  if (n === 0) return { score: 0, reasons: [{ tone: 'bad', text: 'Nothing to hear yet — paste some prose.' }], adverbDensity: 0 };

  const { cv, min, max } = lengthStats(counts);
  const totalWords = counts.reduce((a, b) => a + b, 0);
  let penalty = 0;

  // 1. Length variety (the heart of rhythm).
  if (n >= 3) {
    const varietyLoss = 40 * (1 - Math.min(1, cv / 0.5));
    penalty += varietyLoss;
    if (cv < 0.25) reasons.push({ tone: 'bad', text: `Sentence lengths barely move (${min}–${max} words) — it drones.` });
    else if (cv >= 0.5) reasons.push({ tone: 'good', text: `Lengths swing from ${min} to ${max} words — that's rhythm.` });
    else reasons.push({ tone: 'good', text: `Some length contrast (${min}–${max} words); push the extremes further.` });
  } else {
    reasons.push({ tone: 'bad', text: 'Too few sentences to build a rhythm.' });
    penalty += 20;
  }

  const count = (k: IssueKind) => issues.filter((i) => i.kind === k);
  const mono = count('monotony');
  const monoSentences = mono.reduce((a, i) => a + i.sentences.length, 0);
  if (mono.length) {
    penalty += 25 * (monoSentences / n);
    reasons.push({ tone: 'bad', text: `${monoSentences} of ${n} sentences sit in same-length runs.` });
  }
  const long = count('long');
  if (long.length) {
    penalty += Math.min(12, 4 * long.length);
    reasons.push({ tone: 'bad', text: `${long.length} sentence${long.length > 1 ? 's run' : ' runs'} past 30 words.` });
  }
  const passive = count('passive');
  if (passive.length) {
    penalty += Math.min(12, 18 * (passive.length / n));
    reasons.push({ tone: 'bad', text: `${passive.length} passive construction${passive.length > 1 ? "s soften" : " softens"} the verbs.` });
  }
  const hedgeHits = count('hedge').reduce((a, i) => a + (i.terms?.length ?? 1), 0);
  if (hedgeHits) {
    penalty += Math.min(10, 2 * hedgeHits);
    reasons.push({ tone: 'bad', text: `${hedgeHits} hedge${hedgeHits > 1 ? 's' : ''} or filler word${hedgeHits > 1 ? 's' : ''} ${hedgeHits > 1 ? "dilute" : "dilutes"} the point.` });
  }
  const openers = count('opener');
  if (openers.length) {
    penalty += Math.min(10, 3 * openers.length);
    reasons.push({ tone: 'bad', text: `${openers.length} sentence${openers.length > 1 ? 's repeat' : ' repeats'} the previous opener.` });
  }
  const adverbs = sentences.reduce((a, s) => a + findAdverbs(s.text).length, 0);
  const adverbDensity = totalWords ? adverbs / totalWords : 0;
  if (adverbDensity > 0.03) {
    penalty += Math.min(8, (adverbDensity - 0.03) * 200);
    reasons.push({ tone: 'bad', text: `Adverb density ${(adverbDensity * 100).toFixed(1)}% — let verbs do the work.` });
  }
  const hasShort = counts.some((c) => c <= 6);
  if (n >= 4 && hasShort) reasons.push({ tone: 'good', text: 'A short punch lands somewhere. Good.' });
  if (n >= 4 && !hasShort) {
    penalty += 6;
    reasons.push({ tone: 'bad', text: 'No short sentence to land a beat.' });
  }
  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)));
  return { score, reasons, adverbDensity };
}

export function analyze(text: string): Analysis {
  const sentences = splitSentences(text);
  const issues = detectAll(sentences);
  const kinds = sentenceKinds(sentences.length, issues);
  const { score, reasons, adverbDensity } = scoreAnalysis(sentences, issues);
  const st = lengthStats(sentences.map((s) => s.wordCount));
  return {
    sentences,
    issues,
    kinds,
    score,
    label: scoreLabel(score),
    reasons,
    stats: { words: sentences.reduce((a, s) => a + s.wordCount, 0), ...st, adverbDensity },
  };
}
