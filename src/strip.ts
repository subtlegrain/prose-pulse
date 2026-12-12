/** Canvas2D rhythm strip: one bar per sentence, width = time, height = words. */
import type { IssueKind } from './core/detect';
import type { NoteEvent } from './core/schedule';

export const KIND_COLOR: Record<IssueKind | 'clean', string> = {
  clean: '#e9dfcf',
  monotony: '#f2b84b',
  long: '#b39cff',
  passive: '#4fd1c5',
  hedge: '#ff8fb1',
  opener: '#7cb8ff',
  adverb: '#b5e06b',
};

export interface StripModel {
  events: NoteEvent[];
  counts: number[];
  kinds: (IssueKind | null)[];
  /** Seconds the full width represents (shared across A/B strips). */
  span: number;
  maxWords: number;
  playhead: number | null;
  current: number;
  hover: number;
  focus: number;
}

export const PAD_X = 14;

export function barRects(m: StripModel, w: number, h: number) {
  const usable = w - PAD_X * 2;
  const mid = h / 2;
  const maxH = h / 2 - 12;
  return m.events.map((e, i) => {
    const x = PAD_X + (e.time / m.span) * usable;
    const bw = Math.max(3, (e.duration / m.span) * usable - 3);
    const bh = Math.max(4, (Math.min(m.counts[i], m.maxWords) / m.maxWords) * maxH);
    return { x, w: bw, top: mid - bh, h: bh * 2, i };
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawStrip(canvas: HTMLCanvasElement, m: StripModel, reducedMotion: boolean) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = canvas.clientWidth || 600;
  const ch = canvas.clientHeight || 140;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  // Background: faint beat grid and centre line.
  const usable = cw - PAD_X * 2;
  const spb = m.events.length ? m.events[0].duration / m.events[0].beats : 0.5;
  ctx.strokeStyle = 'rgba(239,232,220,0.05)';
  ctx.lineWidth = 1;
  if (spb > 0 && m.span > 0) {
    const beats = Math.ceil(m.span / spb);
    for (let b = 0; b <= beats; b++) {
      const x = Math.round(PAD_X + ((b * spb) / m.span) * usable) + 0.5;
      ctx.strokeStyle = b % 4 === 0 ? 'rgba(239,232,220,0.09)' : 'rgba(239,232,220,0.035)';
      ctx.beginPath();
      ctx.moveTo(x, 8);
      ctx.lineTo(x, ch - 8);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(239,232,220,0.14)';
  ctx.beginPath();
  ctx.moveTo(PAD_X, ch / 2 + 0.5);
  ctx.lineTo(cw - PAD_X, ch / 2 + 0.5);
  ctx.stroke();

  // 30-word guide.
  const guideH = (30 / m.maxWords) * (ch / 2 - 12);
  ctx.setLineDash([3, 5]);
  ctx.strokeStyle = 'rgba(179,156,255,0.25)';
  for (const y of [ch / 2 - guideH, ch / 2 + guideH]) {
    ctx.beginPath();
    ctx.moveTo(PAD_X, Math.round(y) + 0.5);
    ctx.lineTo(cw - PAD_X, Math.round(y) + 0.5);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const rects = barRects(m, cw, ch);
  for (const r of rects) {
    const kind = m.kinds[r.i] ?? 'clean';
    const color = KIND_COLOR[kind];
    const active = r.i === m.current;
    const lit = active || r.i === m.hover || r.i === m.focus;
    ctx.save();
    ctx.globalAlpha = m.current >= 0 && !active ? 0.55 : lit ? 1 : 0.85;
    if (active && !reducedMotion) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
    }
    const grad = ctx.createLinearGradient(0, r.top, 0, r.top + r.h);
    grad.addColorStop(0, color);
    grad.addColorStop(0.5, kind === 'clean' ? '#fff8ec' : color);
    grad.addColorStop(1, color);
    ctx.fillStyle = grad;
    roundRect(ctx, r.x, r.top, r.w, r.h, 4);
    ctx.fill();
    if (r.i === m.focus || r.i === m.hover) {
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      roundRect(ctx, r.x - 2, r.top - 2, r.w + 4, r.h + 4, 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Pulse line through the bar tops.
  if (rects.length > 1) {
    ctx.strokeStyle = 'rgba(255,122,89,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    rects.forEach((r, k) => {
      const x = r.x + r.w / 2;
      if (k === 0) ctx.moveTo(x, r.top);
      else {
        const p = rects[k - 1];
        const px = p.x + p.w / 2;
        ctx.bezierCurveTo((px + x) / 2, p.top, (px + x) / 2, r.top, x, r.top);
      }
    });
    ctx.stroke();
  }

  if (m.playhead !== null && m.span > 0) {
    const x = PAD_X + (Math.min(m.playhead, m.span) / m.span) * usable;
    ctx.save();
    if (!reducedMotion) {
      ctx.shadowColor = '#ff7a59';
      ctx.shadowBlur = 12;
    }
    ctx.fillStyle = '#ff7a59';
    ctx.fillRect(Math.round(x) - 1, 4, 2, ch - 8);
    ctx.beginPath();
    ctx.moveTo(x - 5, 4);
    ctx.lineTo(x + 5, 4);
    ctx.lineTo(x, 10);
    ctx.fill();
    ctx.restore();
  }
}

/** Which bar (sentence index) is under x, or -1. */
export function hitTest(m: StripModel, w: number, h: number, x: number): number {
  const rects = barRects(m, w, h);
  for (const r of rects) if (x >= r.x - 1.5 && x <= r.x + r.w + 1.5) return r.i;
  return -1;
}
