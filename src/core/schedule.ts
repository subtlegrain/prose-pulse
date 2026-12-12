/** Pure audio schedule: sentences -> timed musical events. No Web Audio here. */

export interface DrumHit {
  type: 'kick' | 'hat' | 'snare';
  /** Seconds from the start of playback. */
  time: number;
  velocity: number;
}

export interface NoteEvent {
  index: number;
  /** Seconds from the start of playback. */
  time: number;
  duration: number;
  beats: number;
  midi: number;
  freq: number;
  velocity: number;
  drums: DrumHit[];
}

/** A minor pentatonic: always consonant, hard to make ugly. */
export const PENTATONIC = [0, 3, 5, 7, 10];
export const BASE_MIDI = 45; // A2
export const MAX_DEGREE = 14;

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** Longer sentences sit lower; short punches ring high. */
export function degreeFor(words: number): number {
  return Math.max(0, Math.min(MAX_DEGREE, MAX_DEGREE - Math.floor((words - 1) / 2.5)));
}

export function midiForDegree(degree: number): number {
  const oct = Math.floor(degree / PENTATONIC.length);
  return BASE_MIDI + 12 * oct + PENTATONIC[degree % PENTATONIC.length];
}

/** Length in beats, quantized to eighth notes. */
export function beatsFor(words: number): number {
  return Math.max(0.5, Math.min(4, Math.floor((words / 5) * 2) / 2));
}

export function schedule(wordCounts: number[], bpm: number): NoteEvent[] {
  const spb = 60 / Math.max(30, Math.min(300, bpm || 110));
  const events: NoteEvent[] = [];
  let t = 0;
  wordCounts.forEach((words, index) => {
    const beats = beatsFor(words);
    const duration = beats * spb;
    const midi = midiForDegree(degreeFor(words));
    const drums: DrumHit[] = [{ type: 'kick', time: t, velocity: 1 }];
    if (words <= 5) drums.push({ type: 'snare', time: t, velocity: 0.8 });
    for (let h = 0.5; h < beats - 1e-9; h += 0.5) {
      drums.push({ type: 'hat', time: t + h * spb, velocity: h % 1 === 0 ? 0.55 : 0.35 });
    }
    events.push({
      index,
      time: t,
      duration,
      beats,
      midi,
      freq: midiToFreq(midi),
      velocity: Math.max(0.35, Math.min(1, 0.45 + words / 40)),
      drums,
    });
    t += duration;
  });
  return events;
}

export function totalDuration(events: NoteEvent[]): number {
  const last = events[events.length - 1];
  return last ? last.time + last.duration : 0;
}

/** Index of the event playing at time t (seconds), or -1. */
export function eventAt(events: NoteEvent[], t: number): number {
  if (t < 0) return -1;
  let lo = 0;
  let hi = events.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (ans >= 0 && t >= events[ans].time + events[ans].duration) return -1;
  return ans;
}
