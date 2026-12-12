import { describe, expect, it } from 'vitest';
import { splitSentences, countWords } from '../src/core/split';
import {
  detectAdverbs, detectHedges, detectLong, detectMonotony, detectOpeners, detectPassive, detectAll, sentenceKinds,
} from '../src/core/detect';
import { analyze } from '../src/core/score';
import { schedule, eventAt, totalDuration, PENTATONIC, BASE_MIDI } from '../src/core/schedule';
import { SAMPLES, FLAT, VARIED, COVER } from '../src/core/samples';

const texts = (t: string) => splitSentences(t).map((s) => s.text);

describe('sentence splitter (fixture table)', () => {
  const fixtures: [string, string, string[]][] = [
    ['simple', 'One. Two words. Three more words.', ['One.', 'Two words.', 'Three more words.']],
    ['title abbreviation', 'Dr. Smith arrived. He sat down.', ['Dr. Smith arrived.', 'He sat down.']],
    ['Mr. and Mrs.', 'Mr. and Mrs. Lee came. They left.', ['Mr. and Mrs. Lee came.', 'They left.']],
    ['e.g. and i.e.', 'Use verbs, e.g. run or jump. Avoid nouns, i.e. things.', ['Use verbs, e.g. run or jump.', 'Avoid nouns, i.e. things.']],
    ['dotted acronym', 'She moved to the U.S. in May. It rained.', ['She moved to the U.S. in May.', 'It rained.']],
    ['initials', 'J. R. R. Tolkien wrote it. Read it.', ['J. R. R. Tolkien wrote it.', 'Read it.']],
    ['decimal', 'It grew 3.5 percent. Then 12.75 more.', ['It grew 3.5 percent.', 'Then 12.75 more.']],
    ['version + domain', 'Install v2.1.0 from example.com today. Done.', ['Install v2.1.0 from example.com today.', 'Done.']],
    ['closing quote', '"Stop." She stopped.', ['"Stop."', 'She stopped.']],
    ['curly quotes', '“Is it done?” Not yet.', ['“Is it done?”', 'Not yet.']],
    ['quote then said', '"Wait!" she said. We waited.', ['"Wait!" she said.', 'We waited.']],
    ['question + exclaim', 'Really?! Yes! Fine.', ['Really?!', 'Yes!', 'Fine.']],
    ['ellipsis mid-sentence', 'Well... maybe not. Okay.', ['Well... maybe not.', 'Okay.']],
    ['paragraph break w/o period', 'Dear Sam,\n\nThanks for this.', ['Dear Sam,', 'Thanks for this.']],
    ['no terminal punctuation', 'trailing fragment here', ['trailing fragment here']],
    ['parenthetical close', 'It works (mostly.) Ship it.', ['It works (mostly.)', 'Ship it.']],
  ];
  it.each(fixtures)('%s', (_name, input, expected) => {
    expect(texts(input)).toEqual(expected);
  });

  it('keeps offsets aligned with the source', () => {
    const t = '  Hello there.  "Quoted bit!" Done.';
    for (const s of splitSentences(t)) expect(t.slice(s.start, s.end)).toBe(s.text);
  });

  it('counts words with contractions and hyphens as one', () => {
    expect(countWords("We'll ship state-of-the-art code, 3.5x faster.")).toHaveLength(6);
  });

  it('ignores empty / punctuation-only input', () => {
    expect(splitSentences('')).toEqual([]);
    expect(splitSentences('... !!! ')).toEqual([]);
  });
});

const S = (t: string) => splitSentences(t);
const CLEAN = 'We shipped it. The team celebrated with cake and loud music until midnight. Then everyone slept for a full day, dreaming of the next release.';

describe('detectors fire on planted text and stay silent on clean text', () => {
  it('monotony: 3+ similar-length sentences', () => {
    const planted = 'The cat sat on the warm mat. The dog lay by the old door. The bird sang in the tall tree.';
    const iss = detectMonotony(S(planted));
    expect(iss).toHaveLength(1);
    expect(iss[0].sentences).toEqual([0, 1, 2]);
    expect(detectMonotony(S(CLEAN))).toEqual([]);
  });

  it('monotony: two similar sentences are not a run', () => {
    expect(detectMonotony(S('The cat sat on the warm mat. The dog lay by the old door. Bark!'))).toEqual([]);
  });

  it('long: over 30 words', () => {
    const long = Array.from({ length: 32 }, (_, i) => `w${i}`).join(' ') + '.';
    expect(detectLong(S(long + ' Short one.'))).toHaveLength(1);
    expect(detectLong(S(CLEAN))).toEqual([]);
  });

  it('passive voice', () => {
    const iss = detectPassive(S('The report was written by Ana. The bugs were fixed quickly. Mistakes have been made.'));
    expect(iss.map((i) => i.sentences[0])).toEqual([0, 1, 2]);
    expect(detectPassive(S(CLEAN))).toEqual([]);
    expect(detectPassive(S('I am interested in the role. She was tired.'))).toEqual([]);
  });

  it('hedges and filler', () => {
    const iss = detectHedges(S('I think this is basically fine. It is sort of done.'));
    expect(iss).toHaveLength(2);
    expect(iss[0].terms).toEqual(['i think', 'basically']);
    expect(detectHedges(S(CLEAN))).toEqual([]);
  });

  it('repeated sentence openers', () => {
    const iss = detectOpeners(S('I built it. I tested it. Then I shipped it. I slept.'));
    expect(iss.map((i) => i.sentences[0])).toEqual([1]);
    expect(detectOpeners(S(CLEAN))).toEqual([]);
  });

  it('adverb density', () => {
    const iss = detectAdverbs(S('She quickly and quietly closed the door. He left.'));
    expect(iss).toHaveLength(1);
    expect(detectAdverbs(S(CLEAN))).toEqual([]);
    expect(detectAdverbs(S('Only the family reply was early and friendly.'))).toEqual([]);
  });

  it('clean text produces no issues at all', () => {
    expect(detectAll(S(CLEAN))).toEqual([]);
  });

  it('sentenceKinds assigns one colour per sentence by priority', () => {
    const s = S('I think it was written badly. Fine.');
    const kinds = sentenceKinds(s.length, detectAll(s));
    expect(kinds[0]).toBe('passive');
    expect(kinds[1]).toBeNull();
  });
});

describe('variety score', () => {
  it('flat sample scores lower than the varied one', () => {
    const flat = analyze(FLAT);
    const varied = analyze(VARIED);
    expect(flat.score).toBeLessThan(varied.score);
    expect(flat.score).toBeLessThan(40);
    expect(varied.score).toBeGreaterThan(80);
    expect(flat.label).toBe('Drone');
  });

  it('scores are bounded and always come with reasons', () => {
    for (const t of [FLAT, VARIED, COVER, '', 'One.', 'a b c d e f g h i j k l m n o p q r s t u v w x y z aa bb cc dd ee ff.']) {
      const a = analyze(t);
      expect(a.score).toBeGreaterThanOrEqual(0);
      expect(a.score).toBeLessThanOrEqual(100);
      expect(a.reasons.length).toBeGreaterThan(0);
    }
  });

  it('the cover letter surfaces several issue kinds', () => {
    const kinds = new Set(analyze(COVER).issues.map((i) => i.kind));
    for (const k of ['long', 'passive', 'hedge', 'opener']) expect(kinds.has(k as never)).toBe(true);
  });

  it('bundles three samples', () => {
    expect(SAMPLES.map((s) => s.id)).toEqual(['flat', 'varied', 'cover']);
  });
});

describe('audio schedule (pure)', () => {
  const counts = analyze(VARIED).sentences.map((s) => s.wordCount);

  it('returns one event per sentence with monotonic times', () => {
    const ev = schedule(counts, 110);
    expect(ev).toHaveLength(counts.length);
    ev.forEach((e, i) => {
      expect(e.index).toBe(i);
      if (i > 0) expect(e.time).toBeGreaterThan(ev[i - 1].time);
      expect(e.time).toBeCloseTo(i === 0 ? 0 : ev[i - 1].time + ev[i - 1].duration, 9);
      for (const d of e.drums) {
        expect(d.time).toBeGreaterThanOrEqual(e.time);
        expect(d.time).toBeLessThan(e.time + e.duration);
      }
    });
  });

  it('maps every note onto the pentatonic scale', () => {
    for (const e of schedule(counts, 110)) {
      expect(PENTATONIC).toContain((e.midi - BASE_MIDI) % 12);
      expect(e.freq).toBeGreaterThan(50);
      expect(e.freq).toBeLessThan(1000);
    }
  });

  it('flat prose drones: few distinct pitches and lengths', () => {
    const ev = schedule(analyze(FLAT).sentences.map((s) => s.wordCount), 110);
    expect(new Set(ev.map((e) => e.beats)).size).toBe(1);
    const groove = schedule(counts, 110);
    expect(new Set(groove.map((e) => e.midi)).size).toBeGreaterThan(4);
  });

  it('tempo scales time; eventAt finds the playing sentence', () => {
    const slow = schedule(counts, 60);
    const fast = schedule(counts, 120);
    expect(totalDuration(slow)).toBeCloseTo(totalDuration(fast) * 2, 6);
    expect(eventAt(fast, 0)).toBe(0);
    expect(eventAt(fast, fast[2].time + 0.01)).toBe(2);
    expect(eventAt(fast, totalDuration(fast) + 1)).toBe(-1);
    expect(eventAt(fast, -1)).toBe(-1);
  });

  it('handles empty input', () => {
    expect(schedule([], 100)).toEqual([]);
    expect(totalDuration([])).toBe(0);
  });
});
