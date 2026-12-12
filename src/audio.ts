/**
 * Web Audio synth. Created lazily from a click (autoplay policy). Every
 * method is defensive: if audio fails, the visual playhead keeps running.
 */
import type { NoteEvent } from './core/schedule';

type Ctx = AudioContext;

export class Synth {
  ctx: Ctx | null = null;
  status: 'idle' | 'ok' | 'failed' = 'idle';
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** Must be called from a user gesture. Returns false when audio is unavailable. */
  ensure(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return true;
    }
    try {
      const AC: typeof AudioContext | undefined =
        (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) throw new Error('Web Audio unavailable');
      const ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 3;
      const master = ctx.createGain();
      master.gain.value = 0.8;
      master.connect(comp).connect(ctx.destination);

      const len = Math.floor(ctx.sampleRate * 0.5);
      const noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
      this.master = master;
      this.noise = noise;
      this.status = 'ok';
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      return true;
    } catch {
      this.status = 'failed';
      return false;
    }
  }

  now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** Schedule events (times relative to `t0` offset) starting at ctx time `at`. */
  play(events: NoteEvent[], at: number, offset: number, spb: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    try {
      this.stop();
      const bus = ctx.createGain();
      bus.gain.value = 1;
      // Soft dotted-eighth echo for a little space.
      const delay = ctx.createDelay(2);
      delay.delayTime.value = Math.min(1.9, spb * 0.75);
      const fb = ctx.createGain();
      fb.gain.value = 0.28;
      const wet = ctx.createGain();
      wet.gain.value = 0.2;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 2400;
      bus.connect(this.master);
      bus.connect(delay);
      delay.connect(tone).connect(fb).connect(delay);
      tone.connect(wet).connect(this.master);
      this.bus = bus;

      const leadBus = ctx.createGain();
      leadBus.connect(bus);
      for (const e of events) {
        const t = at + e.time - offset;
        if (t + e.duration < ctx.currentTime) continue;
        this.note(leadBus, Math.max(t, ctx.currentTime), e.freq, e.duration, e.velocity);
        for (const d of e.drums) {
          const dt = at + d.time - offset;
          if (dt < ctx.currentTime - 0.005) continue;
          if (d.type === 'kick') this.kick(bus, dt, d.velocity);
          else if (d.type === 'hat') this.hat(bus, dt, d.velocity);
          else this.snare(bus, dt, d.velocity);
        }
      }
    } catch {
      this.status = 'failed';
    }
  }

  stop(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    try {
      const t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(bus.gain.value, t);
      bus.gain.linearRampToValueAtTime(0, t + 0.06);
      setTimeout(() => {
        try {
          bus.disconnect();
        } catch {
          /* already gone */
        }
      }, 200);
    } catch {
      /* ignore */
    }
    this.bus = null;
  }

  private note(out: AudioNode, t: number, freq: number, dur: number, vel: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.2;
    const peak = 0.16 * vel;
    const end = t + Math.max(0.12, dur * 0.92);
    // Soft envelope: quick swell, gentle decay to sustain, long-ish release.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.25);
    g.gain.setValueAtTime(peak * 0.45, end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + 0.3);
    f.frequency.setValueAtTime(freq * 6, t);
    f.frequency.exponentialRampToValueAtTime(freq * 2.2, t + 0.35);
    f.connect(g).connect(out);
    const mk = (type: OscillatorType, mult: number, detune: number, gain: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * mult;
      o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = gain;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(end + 0.35);
    };
    mk('triangle', 1, -5, 0.6);
    mk('triangle', 1, 6, 0.6);
    mk('sine', 0.5, 0, 0.5);
  }

  private kick(out: AudioNode, t: number, vel: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.75 * vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.4);
    // A tiny noise click gives it a beater.
    this.noiseBurst(out, t, 0.012, 'lowpass', 3000, 0.12 * vel);
  }

  private hat(out: AudioNode, t: number, vel: number) {
    this.noiseBurst(out, t, 0.045, 'highpass', 7500, 0.11 * vel);
  }

  private snare(out: AudioNode, t: number, vel: number) {
    this.noiseBurst(out, t, 0.16, 'bandpass', 1900, 0.32 * vel);
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18 * vel, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.12);
  }

  private noiseBurst(out: AudioNode, t: number, len: number, type: BiquadFilterType, freq: number, gain: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.3);
    src.stop(t + len + 0.02);
  }
}
