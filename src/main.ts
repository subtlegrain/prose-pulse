import './style.css';
import { analyze, type Analysis } from './core/score';
import { schedule, totalDuration, eventAt, type NoteEvent } from './core/schedule';
import { ISSUE_LABEL, type IssueKind } from './core/detect';
import { SAMPLES, FLAT, VARIED } from './core/samples';
import { Synth } from './audio';
import { drawStrip, hitTest, KIND_COLOR, type StripModel } from './strip';
import { load, save } from './storage';

type Mode = 'single' | 'ab';

interface Draft {
  id: 'A' | 'B';
  text: string;
  analysis: Analysis;
  events: NoteEvent[];
  focus: number;
  hover: number;
  el: {
    panel: HTMLElement;
    textarea: HTMLTextAreaElement;
    mirror: HTMLElement;
    ring: HTMLElement;
    scoreNum: HTMLElement;
    scoreLabel: HTMLElement;
    delta: HTMLElement;
    reasons: HTMLElement;
    issues: HTMLElement;
    issueCount: HTMLElement;
    strip: HTMLElement;
    canvas: HTMLCanvasElement;
    stripMeta: HTMLElement;
    stripTitle: HTMLElement;
  };
}

const STORE_KEY = 'prose-pulse:v1';
const stored = load(STORE_KEY, { mode: 'single' as Mode, a: FLAT, b: '', bpm: 112, loop: false, sound: true });

const reducedMotion = (() => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
})();

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const synth = new Synth();

const state = {
  mode: stored.mode as Mode,
  bpm: stored.bpm,
  loop: stored.loop,
  sound: stored.sound,
  active: 0, // which draft Play targets
  playing: false,
  playDraft: 0,
  current: -1,
  playhead: null as number | null,
  audio: 'idle' as 'idle' | 'ok' | 'failed' | 'muted',
  playedFlat: false,
};

let perfStart = 0;
let playOffset = 0;
let raf = 0;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function makeDraft(id: 'A' | 'B', text: string): Draft {
  const panel = document.createElement('section');
  panel.className = 'draft';
  panel.dataset.id = id;
  panel.setAttribute('aria-label', `Draft ${id}`);
  panel.innerHTML = `
    <div class="editor-card">
      <div class="card-head">
        <span class="badge">${id}</span>
        <h2>Draft ${id}</h2>
        <span class="wc" data-wc></span>
        <button type="button" class="ghost small" data-clear>Clear</button>
      </div>
      <div class="editor">
        <div class="mirror" aria-hidden="true"></div>
        <textarea spellcheck="true" aria-label="Draft ${id} text" placeholder="Paste a cover letter, README, email or PR description…"></textarea>
      </div>
    </div>
    <aside class="side">
      <div class="score-card">
        <div class="ring" role="img"><div class="ring-in"><strong data-num>0</strong><span data-label></span></div></div>
        <div class="score-text">
          <div class="score-row"><h3>Variety</h3><span class="delta" data-delta hidden></span></div>
          <ul class="reasons" data-reasons></ul>
          <button type="button" class="ghost small" data-copy>Copy report</button>
        </div>
      </div>
      <div class="issues-card">
        <div class="card-head"><h3>Issues</h3><span class="count" data-count></span></div>
        <ol class="issues" data-issues></ol>
      </div>
    </aside>`;
  const strip = document.createElement('div');
  strip.className = 'strip';
  strip.dataset.id = id;
  strip.innerHTML = `
    <div class="strip-head">
      <button type="button" class="mini-play" aria-label="Play draft ${id}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg></button>
      <span class="strip-title"></span>
      <span class="strip-meta"></span>
    </div>
    <canvas aria-label="Rhythm strip for draft ${id}: one bar per sentence" role="img"></canvas>`;

  const d: Draft = {
    id,
    text,
    analysis: analyze(text),
    events: [],
    focus: -1,
    hover: -1,
    el: {
      panel,
      textarea: panel.querySelector('textarea')!,
      mirror: panel.querySelector('.mirror')!,
      ring: panel.querySelector('.ring')!,
      scoreNum: panel.querySelector('[data-num]')!,
      scoreLabel: panel.querySelector('[data-label]')!,
      delta: panel.querySelector('[data-delta]')!,
      reasons: panel.querySelector('[data-reasons]')!,
      issues: panel.querySelector('[data-issues]')!,
      issueCount: panel.querySelector('[data-count]')!,
      strip,
      canvas: strip.querySelector('canvas')!,
      stripMeta: strip.querySelector('.strip-meta')!,
      stripTitle: strip.querySelector('.strip-title')!,
    },
  };
  d.el.textarea.value = text;
  return d;
}

const drafts: Draft[] = [makeDraft('A', stored.a || FLAT), makeDraft('B', stored.b || '')];
const draftIdx = (d: Draft) => drafts.indexOf(d);
const visibleDrafts = () => (state.mode === 'ab' ? drafts : [drafts[0]]);

function persist() {
  save(STORE_KEY, { mode: state.mode, a: drafts[0].text, b: drafts[1].text, bpm: state.bpm, loop: state.loop, sound: state.sound });
}

/* ---------- rendering ---------- */

function renderMirror(d: Draft) {
  const { text } = d;
  const { sentences, kinds } = d.analysis;
  let html = '';
  let pos = 0;
  sentences.forEach((s, i) => {
    html += esc(text.slice(pos, s.start));
    const k = kinds[i] ?? 'clean';
    const cls = ['s', `k-${k}`];
    if (state.playing && state.playDraft === draftIdx(d) && state.current === i) cls.push('now');
    if (d.focus === i) cls.push('focus');
    html += `<mark class="${cls.join(' ')}" data-i="${i}">${esc(text.slice(s.start, s.end))}</mark>`;
    pos = s.end;
  });
  html += esc(text.slice(pos));
  if (text.endsWith('\n') || text === '') html += ' ';
  d.el.mirror.innerHTML = html;
  d.el.mirror.scrollTop = d.el.textarea.scrollTop;
}

function markClasses(d: Draft) {
  const idx = draftIdx(d);
  d.el.mirror.querySelectorAll<HTMLElement>('mark').forEach((m) => {
    const i = Number(m.dataset.i);
    m.classList.toggle('now', state.playing && state.playDraft === idx && state.current === i);
    m.classList.toggle('focus', d.focus === i);
  });
}

function renderScore(d: Draft) {
  const a = d.analysis;
  d.el.scoreNum.textContent = String(a.score);
  d.el.scoreLabel.textContent = a.label;
  d.el.ring.style.setProperty('--p', String(a.score));
  d.el.ring.dataset.label = a.label.toLowerCase();
  d.el.ring.setAttribute('aria-label', `Variety score ${a.score} out of 100: ${a.label}`);
  d.el.reasons.innerHTML = a.reasons
    .slice(0, 5)
    .map((r) => `<li class="${r.tone}">${esc(r.text)}</li>`)
    .join('');
  const wc = d.el.panel.querySelector('[data-wc]')!;
  wc.textContent = `${a.stats.words} words · ${a.sentences.length} sentences`;
  if (state.mode === 'ab' && d.id === 'B') {
    const diff = a.score - drafts[0].analysis.score;
    d.el.delta.hidden = false;
    d.el.delta.textContent = `${diff >= 0 ? '+' : ''}${diff} vs A`;
    d.el.delta.className = `delta ${diff >= 0 ? 'up' : 'down'}`;
  } else d.el.delta.hidden = true;
}

function renderIssues(d: Draft) {
  const { issues, sentences } = d.analysis;
  d.el.issueCount.textContent = issues.length ? String(issues.length) : '';
  if (!issues.length) {
    d.el.issues.innerHTML = sentences.length
      ? '<li class="empty">Nothing flagged. Press Play and trust your ear.</li>'
      : '<li class="empty">Type or paste some prose to see its rhythm.</li>';
    return;
  }
  d.el.issues.innerHTML = issues
    .map((iss, n) => {
      const first = iss.sentences[0];
      const last = iss.sentences[iss.sentences.length - 1];
      const ref = first === last ? `S${first + 1}` : `S${first + 1}–${last + 1}`;
      return `<li><button type="button" class="issue" data-n="${n}" data-s="${first}" style="--c:${KIND_COLOR[iss.kind]}">
        <span class="dot"></span><span class="ik">${ISSUE_LABEL[iss.kind]}</span><span class="ref">${ref}</span>
        <span class="im">${esc(iss.message)}</span></button></li>`;
    })
    .join('');
}

function renderLegend() {
  const kinds: (IssueKind | 'clean')[] = ['clean', 'monotony', 'long', 'passive', 'hedge', 'opener', 'adverb'];
  $('#legend').innerHTML = kinds
    .map((k) => `<li><span style="background:${KIND_COLOR[k]}"></span>${k === 'clean' ? 'Clean' : ISSUE_LABEL[k]}</li>`)
    .join('');
}

function stripModel(d: Draft): StripModel {
  const vis = visibleDrafts();
  const span = Math.max(0.001, ...vis.map((v) => totalDuration(v.events)));
  const maxWords = Math.max(34, ...vis.flatMap((v) => v.analysis.sentences.map((s) => s.wordCount)));
  const isPlaying = state.playing && state.playDraft === draftIdx(d);
  return {
    events: d.events,
    counts: d.analysis.sentences.map((s) => s.wordCount),
    kinds: d.analysis.kinds,
    span,
    maxWords,
    playhead: isPlaying ? state.playhead : null,
    current: isPlaying ? state.current : -1,
    hover: d.hover,
    focus: d.focus,
  };
}

function drawStrips() {
  for (const d of visibleDrafts()) drawStrip(d.el.canvas, stripModel(d), reducedMotion);
}

function renderStripHeads() {
  for (const d of visibleDrafts()) {
    const sample = SAMPLES.find((s) => s.text === d.text);
    d.el.stripTitle.textContent = state.mode === 'ab' ? `Draft ${d.id}${sample ? ` · ${sample.name}` : ''}` : sample ? sample.name : 'Your draft';
    const a = d.analysis;
    const dur = totalDuration(d.events);
    d.el.stripMeta.innerHTML = `<b>${a.score}</b> ${a.label} · ${a.sentences.length} beats · ${dur.toFixed(1)}s`;
    d.el.strip.classList.toggle('active', state.active === draftIdx(d));
  }
}

function renderSampleChips() {
  const target = drafts[state.active];
  document.querySelectorAll<HTMLButtonElement>('#samples button').forEach((b) => {
    b.setAttribute('aria-pressed', String(SAMPLES.find((s) => s.id === b.dataset.id)?.text === target.text));
  });
}

function updateDraft(d: Draft) {
  d.analysis = analyze(d.text);
  d.events = schedule(
    d.analysis.sentences.map((s) => s.wordCount),
    state.bpm,
  );
  if (d.focus >= d.analysis.sentences.length) d.focus = -1;
  renderMirror(d);
  renderScore(d);
  renderIssues(d);
}

function renderAll() {
  for (const d of drafts) updateDraft(d);
  if (state.mode === 'ab') renderScore(drafts[1]);
  renderStripHeads();
  renderSampleChips();
  drawStrips();
}

function layout() {
  const main = $('#drafts');
  const strips = $('#strips');
  main.replaceChildren(...visibleDrafts().map((d) => d.el.panel));
  strips.replaceChildren(...visibleDrafts().map((d) => d.el.strip));
  document.body.dataset.mode = state.mode;
  document.querySelectorAll<HTMLButtonElement>('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  if (state.mode === 'single') state.active = 0;
}

/* ---------- hint + toast ---------- */

function setHint() {
  const h = $('#hint');
  const a = drafts[state.active];
  if (state.audio === 'failed') h.textContent = 'Audio is unavailable here — the playhead still shows the rhythm.';
  else if (state.playing) h.textContent = a.analysis.score < 40 ? 'Hear it drone? Same pitch, same length, every beat.' : a.analysis.score >= 80 ? 'That’s a groove: short punches, long swells.' : 'Listen for where the beat goes flat.';
  else if (state.mode === 'single' && a.text === FLAT && !state.playedFlat) h.innerHTML = 'This paragraph is deliberately flat. Press <b>Play</b>, then switch to <b>Rewritten</b>.';
  else if (state.mode === 'single' && a.text === FLAT) h.innerHTML = 'Now load <b>Rewritten</b> and press Play again — same story, new rhythm.';
  else if (state.mode === 'single' && a.text === VARIED) h.innerHTML = 'Try <b>A/B</b> to stack both drafts and compare.';
  else h.textContent = 'Each sentence is a beat. Pitch and length follow its word count.';
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- playback ---------- */

const spb = () => 60 / state.bpm;

function setPlayButton() {
  const b = $('#play');
  b.classList.toggle('on', state.playing);
  b.setAttribute('aria-label', state.playing ? 'Stop' : 'Play');
  $('#play-label').textContent = state.playing ? 'Stop' : 'Play';
  document.body.classList.toggle('playing', state.playing);
}

function play(di = state.active, from = 0) {
  const d = drafts[di];
  if (!d.events.length) {
    toast('Nothing to play — add a sentence or two.');
    return;
  }
  stop(false);
  state.playing = true;
  state.playDraft = di;
  state.active = di;
  from = Math.max(0, Math.min(from, d.events.length - 1));
  playOffset = d.events[from].time;
  const lead = 0.08;
  perfStart = performance.now() + lead * 1000;
  if (state.sound) {
    const ok = synth.ensure();
    state.audio = ok ? 'ok' : 'failed';
    if (ok) synth.play(d.events, synth.now() + lead, playOffset, spb());
  } else state.audio = 'muted';
  if (d.text === FLAT) state.playedFlat = true;
  setPlayButton();
  setHint();
  renderStripHeads();
  renderSampleChips();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

function stop(redraw = true) {
  if (!state.playing) return;
  state.playing = false;
  synth.stop();
  cancelAnimationFrame(raf);
  const d = drafts[state.playDraft];
  state.current = -1;
  state.playhead = null;
  if (redraw) {
    markClasses(d);
    setPlayButton();
    setHint();
    drawStrips();
  }
}

function tick() {
  if (!state.playing) return;
  const d = drafts[state.playDraft];
  const t = Math.max(playOffset, (performance.now() - perfStart) / 1000 + playOffset);
  const end = totalDuration(d.events);
  if (t >= end) {
    if (state.loop) {
      play(state.playDraft, 0);
      return;
    }
    stop();
    return;
  }
  state.playhead = t;
  const idx = eventAt(d.events, t);
  if (idx !== state.current) {
    state.current = idx;
    markClasses(d);
    followText(d, idx);
  }
  drawStrips();
  raf = requestAnimationFrame(tick);
}

/** Keep the sentence being played (or focused) in view inside the editor. */
function followText(d: Draft, i: number) {
  const m = d.el.mirror.querySelector<HTMLElement>(`mark[data-i="${i}"]`);
  if (!m) return;
  const ta = d.el.textarea;
  const top = m.offsetTop;
  const bottom = top + m.offsetHeight;
  if (top < ta.scrollTop + 16 || bottom > ta.scrollTop + ta.clientHeight - 16) {
    ta.scrollTop = Math.max(0, top - ta.clientHeight / 3);
    d.el.mirror.scrollTop = ta.scrollTop;
  }
}

function jumpTo(d: Draft, i: number, opts: { select?: boolean } = {}) {
  const s = d.analysis.sentences[i];
  if (!s) return;
  const di = draftIdx(d);
  d.focus = i;
  state.active = di;
  if (opts.select !== false) {
    try {
      d.el.textarea.focus({ preventScroll: true });
      d.el.textarea.setSelectionRange(s.start, s.end);
    } catch {
      /* ignore */
    }
  }
  markClasses(d);
  followText(d, i);
  if (state.playing && state.playDraft === di) play(di, i);
  renderStripHeads();
  renderSampleChips();
  drawStrips();
}

/* ---------- events ---------- */

function bindDraft(d: Draft) {
  const ta = d.el.textarea;
  let pending = 0;
  ta.addEventListener('input', () => {
    d.text = ta.value;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      const wasPlaying = state.playing && state.playDraft === draftIdx(d);
      if (wasPlaying) stop();
      updateDraft(d);
      if (state.mode === 'ab') renderScore(drafts[1]);
      renderStripHeads();
      renderSampleChips();
      drawStrips();
      setHint();
      persist();
    });
  });
  ta.addEventListener('scroll', () => {
    d.el.mirror.scrollTop = ta.scrollTop;
  });
  ta.addEventListener('focus', () => {
    state.active = draftIdx(d);
    renderStripHeads();
    renderSampleChips();
  });
  d.el.panel.querySelector('[data-clear]')!.addEventListener('click', () => {
    ta.value = '';
    ta.dispatchEvent(new Event('input'));
    ta.focus();
  });
  d.el.issues.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button.issue');
    if (b) jumpTo(d, Number(b.dataset.s));
  });
  d.el.issues.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...d.el.issues.querySelectorAll<HTMLButtonElement>('button.issue')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  d.el.panel.querySelector('[data-copy]')!.addEventListener('click', () => copyReport(d));

  const cv = d.el.canvas;
  const tip = $('#tip');
  const hit = (e: MouseEvent) => {
    const r = cv.getBoundingClientRect();
    return hitTest(stripModel(d), r.width, r.height, e.clientX - r.left);
  };
  cv.addEventListener('mousemove', (e) => {
    const i = hit(e);
    if (i !== d.hover) {
      d.hover = i;
      cv.style.cursor = i >= 0 ? 'pointer' : 'default';
      if (!state.playing) drawStrips();
    }
    if (i >= 0) {
      const s = d.analysis.sentences[i];
      const k = d.analysis.kinds[i];
      tip.hidden = false;
      tip.innerHTML = `<b>S${i + 1} · ${s.wordCount} words</b>${k ? ` <em style="color:${KIND_COLOR[k]}">${ISSUE_LABEL[k]}</em>` : ''}<span>${esc(s.text.length > 140 ? s.text.slice(0, 140) + '…' : s.text)}</span>`;
      const x = Math.min(window.innerWidth - 300, e.clientX + 14);
      tip.style.transform = `translate(${Math.max(8, x)}px, ${e.clientY + 18}px)`;
    } else tip.hidden = true;
  });
  cv.addEventListener('mouseleave', () => {
    d.hover = -1;
    tip.hidden = true;
    if (!state.playing) drawStrips();
  });
  cv.addEventListener('click', (e) => {
    const i = hit(e);
    if (i >= 0) jumpTo(d, i);
    else {
      state.active = draftIdx(d);
      renderStripHeads();
    }
  });
  d.el.strip.querySelector('.mini-play')!.addEventListener('click', () => {
    if (state.playing && state.playDraft === draftIdx(d)) stop();
    else play(draftIdx(d), 0);
  });
}

async function copyReport(d: Draft) {
  const a = d.analysis;
  const lines = [
    `Prose Pulse — Draft ${d.id}: ${a.score}/100 (${a.label})`,
    `${a.stats.words} words, ${a.sentences.length} sentences, lengths ${a.stats.min}–${a.stats.max}`,
    '',
    ...a.reasons.map((r) => `${r.tone === 'good' ? '+' : '-'} ${r.text}`),
    '',
    ...a.issues.map((i) => `S${i.sentences[0] + 1}: ${ISSUE_LABEL[i.kind]} — ${i.message}`),
  ];
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    toast('Report copied to clipboard');
  } catch {
    toast('Clipboard blocked here — select the issues list to copy instead.');
  }
}

function loadSample(id: string) {
  const s = SAMPLES.find((x) => x.id === id);
  if (!s) return;
  const d = drafts[state.active];
  const wasPlaying = state.playing;
  stop();
  d.text = s.text;
  d.el.textarea.value = s.text;
  d.el.textarea.scrollTop = 0;
  d.focus = -1;
  updateDraft(d);
  if (state.mode === 'ab') renderScore(drafts[1]);
  renderStripHeads();
  renderSampleChips();
  drawStrips();
  setHint();
  persist();
  if (wasPlaying) play(state.active, 0);
}

function setMode(m: Mode) {
  if (m === state.mode) return;
  stop();
  state.mode = m;
  if (m === 'ab' && !drafts[1].text.trim()) {
    const b = drafts[0].text === VARIED ? FLAT : VARIED;
    drafts[1].text = b;
    drafts[1].el.textarea.value = b;
  }
  layout();
  renderAll();
  setHint();
  persist();
}

function init() {
  $('#samples').innerHTML = SAMPLES.map((s) => `<button type="button" data-id="${s.id}" title="${esc(s.blurb)}">${esc(s.name)}</button>`).join('');
  $('#samples').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (b?.dataset.id) loadSample(b.dataset.id);
  });
  $('#modes').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (b?.dataset.mode) setMode(b.dataset.mode as Mode);
  });
  $('#play').addEventListener('click', () => (state.playing ? stop() : play(state.active, 0)));
  const tempo = $<HTMLInputElement>('#tempo');
  tempo.value = String(state.bpm);
  $('#tempo-out').textContent = `${state.bpm} bpm`;
  tempo.addEventListener('input', () => {
    const wasPlaying = state.playing;
    const from = Math.max(0, state.current);
    const di = state.playDraft;
    state.bpm = Number(tempo.value);
    $('#tempo-out').textContent = `${state.bpm} bpm`;
    for (const d of drafts) d.events = schedule(d.analysis.sentences.map((s) => s.wordCount), state.bpm);
    renderStripHeads();
    if (wasPlaying) play(di, from);
    else drawStrips();
    persist();
  });
  const loop = $<HTMLInputElement>('#loop');
  loop.checked = state.loop;
  loop.addEventListener('change', () => {
    state.loop = loop.checked;
    persist();
  });
  const sound = $<HTMLInputElement>('#sound');
  sound.checked = state.sound;
  sound.addEventListener('change', () => {
    state.sound = sound.checked;
    if (state.playing) play(state.playDraft, Math.max(0, state.current));
    persist();
  });
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (e.code === 'Space' && tag !== 'TEXTAREA' && tag !== 'INPUT' && tag !== 'BUTTON') {
      e.preventDefault();
      if (state.playing) stop();
      else play(state.active, 0);
    }
    if (e.key === 'Escape' && state.playing) stop();
  });
  drafts.forEach(bindDraft);
  renderLegend();
  layout();
  renderAll();
  setHint();

  let resizeRaf = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(drawStrips);
  });
  ro.observe($('#strips'));
}

init();

declare global {
  interface Window {
    __ready?: boolean;
    __app?: unknown;
  }
}

window.__app = {
  get state() {
    return {
      ...state,
      drafts: visibleDrafts().map((d) => ({
        id: d.id,
        text: d.text,
        score: d.analysis.score,
        label: d.analysis.label,
        sentences: d.analysis.sentences.length,
        issues: d.analysis.issues.map((i) => i.kind),
        focus: d.focus,
        duration: totalDuration(d.events),
      })),
      audioStatus: synth.status,
    };
  },
  play: (di?: number, from?: number) => play(di ?? state.active, from ?? 0),
  stop: () => stop(),
  loadSample,
  setMode,
  jumpTo: (di: number, i: number) => jumpTo(drafts[di], i),
};
window.__ready = true;
