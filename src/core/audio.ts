import type { World } from '../physics/world';
import type { PhysicsEvent } from '../physics/types';
import type { Settings } from './save';
import { Music, type Mood } from './music';

type Bus = 'music' | 'effects' | 'mechanical' | 'ambience';

/** All sound is synthesised as it's needed: no recordings, and every impact is shaped by how hard it was. */
export class Audio {
  private ctx: AudioContext | null = null;
  private bus!: Record<Bus, GainNode>;
  private room!: ConvolverNode;
  private noise!: AudioBuffer;
  private roll: { src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode }[] = [];
  private music: Music | null = null;
  private lastImpact = 0;
  private motor: GainNode | null = null;
  private volumes: Settings['volume'] = { music: 0.5, effects: 0.8, mechanical: 0.9, ambience: 0.35 };
  private bumperNote = 0;

  /** Browsers only allow sound after a tap or key press. Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }
  suspend() {
    if (this.ctx?.state === 'running') void this.ctx.suspend();
  }
  setVolumes(v: Settings['volume']) {
    this.volumes = { ...v };
    if (!this.ctx) return;
    for (const k of Object.keys(v) as Bus[]) this.bus[k].gain.setTargetAtTime(v[k] ** 1.6, this.ctx.currentTime, 0.03);
  }
  mood(m: Mood) {
    this.music?.set(m);
  }

  private build() {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return;
    const x = (this.ctx = new C({ latencyHint: 'interactive' }));
    const out = x.createDynamicsCompressor();
    out.threshold.value = -14;
    out.ratio.value = 5;
    out.attack.value = 0.002;
    out.release.value = 0.12;
    out.connect(x.destination);
    const mk = () => {
      const g = x.createGain();
      g.connect(out);
      return g;
    };
    this.bus = { music: mk(), effects: mk(), mechanical: mk(), ambience: mk() };
    this.noise = x.createBuffer(1, x.sampleRate * 2, x.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // A short wooden-cabinet reverb.
    const ir = x.createBuffer(2, x.sampleRate * 0.9, x.sampleRate);
    for (let c = 0; c < 2; c++) {
      const b = ir.getChannelData(c);
      for (let i = 0; i < b.length; i++) b[i] = (Math.random() * 2 - 1) * Math.exp((-i / x.sampleRate) * 7) * 0.5;
    }
    this.room = x.createConvolver();
    this.room.buffer = ir;
    const wet = x.createGain();
    wet.gain.value = 0.22;
    this.room.connect(wet).connect(out);
    this.setVolumes(this.volumes);
    this.rolling();
    this.hum();
    this.music = new Music(x, this.bus.music, this.noise);
  }

  // ------------------------------------------------------------ building blocks
  private env(gain: number, attack: number, decay: number, bus: Bus, at = 0, pan = 0) {
    const x = this.ctx!;
    const t = x.currentTime + at;
    const g = x.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    let last: AudioNode = g;
    if (pan && x.createStereoPanner) {
      const p = x.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      g.connect(p);
      last = p;
    }
    last.connect(this.bus[bus]);
    if (bus !== 'ambience') last.connect(this.room);
    return { g, t, end: t + attack + decay + 0.03 };
  }
  private tone(freq: number, gain: number, decay: number, o: { to?: number; type?: OscillatorType; bus?: Bus; at?: number; attack?: number; pan?: number } = {}) {
    const x = this.ctx;
    if (!x) return;
    const e = this.env(gain, o.attack ?? 0.001, decay, o.bus ?? 'mechanical', o.at, o.pan);
    const s = x.createOscillator();
    s.type = o.type ?? 'sine';
    s.frequency.setValueAtTime(freq, e.t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, e.t + decay * 0.7);
    s.connect(e.g);
    s.start(e.t);
    s.stop(e.end);
  }
  private burst(freq: number, q: number, gain: number, decay: number, o: { type?: BiquadFilterType; bus?: Bus; at?: number; pan?: number; attack?: number } = {}) {
    const x = this.ctx;
    if (!x) return;
    const e = this.env(gain, o.attack ?? 0.0008, decay, o.bus ?? 'mechanical', o.at, o.pan);
    const s = x.createBufferSource();
    s.buffer = this.noise;
    const f = x.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(e.g);
    s.start(e.t, Math.random() * 1.5);
    s.stop(e.end);
  }
  /** A struck chime bar, like the ones in an old electromechanical machine. */
  private chime(freq: number, gain = 0.2, at = 0, decay = 0.9) {
    this.tone(freq, gain, decay, { bus: 'effects', at });
    this.tone(freq * 2.76, gain * 0.35, decay * 0.45, { bus: 'effects', at });
    this.tone(freq * 5.4, gain * 0.14, decay * 0.2, { bus: 'effects', at });
  }
  private brass(freq: number, gain: number, at: number, len: number) {
    const x = this.ctx;
    if (!x) return;
    const e = this.env(gain, 0.025, len, 'effects', at);
    const f = x.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(500, e.t);
    f.frequency.linearRampToValueAtTime(3200, e.t + 0.06);
    f.frequency.exponentialRampToValueAtTime(700, e.t + len);
    f.connect(e.g);
    for (const d of [-6, 5]) {
      const s = x.createOscillator();
      s.type = 'sawtooth';
      s.frequency.value = freq;
      s.detune.value = d;
      s.connect(f);
      s.start(e.t);
      s.stop(e.end);
    }
  }
  /** Notes as semitones above middle C. */
  private run(notes: number[], step: number, gain = 0.2, voice: 'chime' | 'brass' = 'chime', len = 0.3) {
    notes.forEach((n, i) => {
      const f = 261.63 * 2 ** (n / 12);
      if (voice === 'chime') this.chime(f * 2, gain, i * step);
      else this.brass(f, gain, i * step, i === notes.length - 1 ? len * 2.4 : len);
    });
  }
  private solenoid(power: number, pan = 0) {
    this.tone(150, 0.55 * power, 0.07, { to: 46, pan });
    this.burst(1900, 0.8, 0.5 * power, 0.022, { pan });
    this.burst(420, 1.4, 0.55 * power, 0.05, { pan });
  }

  // ------------------------------------------------------------ continuous sounds
  private rolling() {
    const x = this.ctx!;
    for (let i = 0; i < 3; i++) {
      const src = x.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const band = x.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 200;
      band.Q.value = 0.8;
      const gain = x.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(this.bus.mechanical);
      src.start(0, i * 0.5);
      this.roll.push({ src, band, gain });
    }
  }
  private hum() {
    const x = this.ctx!;
    const g = x.createGain();
    g.gain.value = 0.05;
    for (const [f, a] of [[60, 0.6], [120, 0.35], [180, 0.12]]) {
      const o = x.createOscillator();
      o.frequency.value = f;
      const k = x.createGain();
      k.gain.value = a;
      o.connect(k).connect(g);
      o.start();
    }
    g.connect(this.bus.ambience);
    // A murmur of people somewhere behind you.
    const s = x.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = x.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 420;
    f.Q.value = 0.7;
    const m = x.createGain();
    m.gain.value = 0.035;
    const lfo = x.createOscillator();
    lfo.frequency.value = 0.23;
    const la = x.createGain();
    la.gain.value = 0.014;
    lfo.connect(la).connect(m.gain);
    lfo.start();
    s.connect(f).connect(m).connect(this.bus.ambience);
    s.start();
  }
  private nextBlip = 3;
  /** Call every frame with the live table. */
  update(world: World | null, dt: number, playing: boolean) {
    const x = this.ctx;
    if (!x || x.state !== 'running') return;
    this.music?.tick();
    const t = x.currentTime;
    const moving = world && playing ? world.balls.filter((b) => b.state === 'free') : [];
    this.roll.forEach((r, i) => {
      const b = moving[i];
      const v = b ? b.speed / 1000 : 0;
      const wire = b?.track && b.s >= b.track.def.wireFrom;
      const plastic = b?.track && !wire;
      const contact = !b || b.track || b.z < 14.5;
      r.gain.gain.setTargetAtTime(contact ? Math.min(0.5, v * v * 0.05 + v * 0.045) * (wire ? 1.5 : 1) : 0, t, 0.03);
      r.band.frequency.setTargetAtTime(wire ? 1500 + v * 500 : plastic ? 700 + v * 220 : 170 + v * 130, t, 0.04);
      r.band.Q.value = wire ? 3.2 : 0.8;
    });
    // Other machines in the arcade.
    this.nextBlip -= dt;
    if (this.nextBlip < 0) {
      this.nextBlip = 1.5 + Math.random() * 5;
      const n = [0, 3, 7, 10, 12][Math.floor(Math.random() * 5)];
      const pan = Math.random() * 1.6 - 0.8;
      for (let i = 0; i < 2 + Math.random() * 4; i++) this.tone(523 * 2 ** ((n + (i % 3) * 4) / 12), 0.018, 0.12, { type: 'square', bus: 'ambience', at: i * 0.09, pan });
    }
  }

  // ------------------------------------------------------------ events
  physics(events: readonly PhysicsEvent[]) {
    if (!this.ctx) return;
    for (const e of events) {
      if (e.type === 'flipperStop') {
        const pan = e.side === 'left' ? -0.35 : 0.35;
        if (e.up) this.solenoid(0.85, pan);
        else {
          this.burst(700, 1.2, 0.3, 0.03, { pan });
          this.tone(120, 0.16, 0.04, { to: 70, pan });
        }
      } else if (e.type === 'plunge') {
        this.burst(900, 0.8, Math.min(0.5, e.speed / 5000), 0.05);
        this.tone(210, 0.24, 0.12, { to: 90 });
      } else if (e.type === 'impact') this.impact(e);
    }
  }
  private impact(e: Extract<PhysicsEvent, { type: 'impact' }>) {
    const now = this.ctx!.currentTime;
    const p = Math.min(1, (e.speed / 2600) ** 1.25);
    if (p < 0.02 || (now - this.lastImpact < 0.012 && p < 0.4)) return;
    this.lastImpact = now;
    const pan = e.x / 330;
    const j = 0.92 + Math.random() * 0.16;
    switch (e.sound) {
      case 'rubber':
        this.tone(190 * j, 0.36 * p, 0.05, { to: 95, pan });
        this.burst(800 * j, 1, 0.14 * p, 0.02, { pan });
        break;
      case 'metal':
        this.tone(2350 * j, 0.09 * p, 0.12, { pan });
        this.tone(3900 * j, 0.06 * p, 0.07, { pan });
        this.burst(3200 * j, 1.5, 0.24 * p, 0.02, { pan });
        break;
      case 'wood':
        this.tone(140 * j, 0.42 * p, 0.06, { to: 82, pan });
        this.burst(480 * j, 1.2, 0.28 * p, 0.03, { pan });
        break;
      case 'plastic':
        this.burst(1500 * j, 2, 0.32 * p, 0.028, { pan });
        this.tone(430 * j, 0.16 * p, 0.04, { pan });
        break;
      case 'ball':
        this.tone(4200 * j, 0.22 * p, 0.05, { pan });
        this.burst(5200, 2, 0.3 * p, 0.012, { pan });
        break;
    }
  }

  play(id: string, gain = 1) {
    if (!this.ctx) return;
    switch (id) {
      case 'bumper': {
        this.solenoid(1);
        const n = [0, 3, 5, 7, 10][this.bumperNote++ % 5];
        this.chime(392 * 2 ** (n / 12), 0.11, 0, 0.4);
        break;
      }
      case 'sling': this.solenoid(0.9); break;
      case 'kickback':
      case 'autoPlunge': this.solenoid(1.25); this.burst(500, 0.7, 0.3, 0.12); break;
      case 'kickout': this.solenoid(0.7); break;
      case 'feed': this.solenoid(0.4); this.burst(1300, 1, 0.12, 0.05, { at: 0.12 }); break;
      case 'drop': this.burst(1100, 1.4, 0.6, 0.03); this.tone(240, 0.3, 0.05, { to: 110 }); this.chime(880, 0.13, 0.02, 0.35); break;
      case 'dropReset': this.solenoid(1.1); this.burst(900, 1, 0.4, 0.05, { at: 0.02 }); break;
      case 'target': this.burst(1700, 1.6, 0.4, 0.03); this.chime(1174, 0.13, 0, 0.4); break;
      case 'bridgeHit': this.burst(600, 1, 0.6 * gain, 0.06); this.tone(98, 0.5 * gain, 0.25, { to: 60 }); this.tone(1240, 0.1 * gain, 0.4); break;
      case 'bridge': this.machine(82, 1.0, 0.16); break;
      case 'lift': this.machine(120, 1.0, 0.13); break;
      case 'train':
        for (let i = 0; i < 9; i++) this.burst(i % 2 ? 420 : 620, 2, 0.24, 0.05, { at: i * 0.125 });
        this.tone(370, 0.07, 0.6, { type: 'triangle', bus: 'effects', at: 0.05, attack: 0.05 });
        this.tone(466, 0.07, 0.6, { type: 'triangle', bus: 'effects', at: 0.05, attack: 0.05 });
        break;
      case 'spinner': this.burst(2600, 3, 0.2, 0.016); this.chime(1568, 0.04, 0, 0.1); break;
      case 'scoop': this.tone(120, 0.5, 0.12, { to: 50 }); this.burst(300, 1, 0.4, 0.08); break;
      case 'lane': this.chime(784, 0.12, 0, 0.5); break;
      case 'outlane': this.run([-5, -8, -12], 0.12, 0.14); break;
      case 'drain': this.burst(260, 0.8, 0.5, 0.25); this.tone(90, 0.4, 0.3, { to: 45 }); break;
      case 'nudge': this.burst(160, 0.9, 0.7, 0.1); this.tone(62, 0.5, 0.12, { to: 40 }); break;
      case 'tiltWarning': for (let i = 0; i < 3; i++) this.tone(196, 0.24, 0.16, { type: 'square', bus: 'effects', at: i * 0.2 }); break;
      case 'tilt': this.tone(300, 0.4, 1.3, { to: 42, type: 'sawtooth', bus: 'effects' }); this.solenoid(1); break;
      case 'rampEnter': this.burst(1400, 0.8, 0.12, 0.12); break;
      case 'ramp': this.run([0, 4, 7, 12], 0.055, 0.15); break;
      case 'orbit': this.run([12, 7, 12, 16], 0.055, 0.14); break;
      case 'combo': this.run([7, 11, 14, 19], 0.05, 0.17 * gain); break;
      case 'progress': this.run([0, 7], 0.09, 0.2); break;
      case 'complete': this.run([0, 4, 7, 12, 16], 0.06, 0.18); break;
      case 'lock': this.tone(110, 0.5, 0.4, { to: 70 }); this.burst(700, 1, 0.5, 0.1); this.run([0, 3, 7], 0.12, 0.13, 'brass', 0.22); break;
      case 'missionStart': this.run([0, 0, 7, 12], 0.12, 0.13, 'brass', 0.16); break;
      case 'missionComplete': this.run([0, 4, 7, 12, 16, 19, 24], 0.075, 0.2); this.run([0, 7, 12], 0.16, 0.12, 'brass', 0.3); break;
      case 'jackpot': this.run([12, 16, 19, 24, 19, 24], 0.06, 0.22 * gain); this.run([0, 7], 0.12, 0.13 * gain, 'brass', 0.34); break;
      case 'superJackpot': this.run([0, 4, 7, 12, 16, 19, 24, 28, 31], 0.06, 0.24); this.run([0, 5, 7, 12], 0.17, 0.16, 'brass', 0.4); break;
      case 'multiball':
      case 'wizard': this.run([0, 0, 0, 7, 5, 12], 0.15, 0.16, 'brass', 0.26); this.run([12, 15, 19, 24, 27, 31], 0.15, 0.13); break;
      case 'extraBall': for (let i = 0; i < 3; i++) this.burst(1500, 0.6, 0.9, 0.05, { at: i * 0.13, bus: 'effects' }); this.run([12, 16, 19, 24], 0.1, 0.2); break;
      case 'ballSaved': this.run([7, 12], 0.1, 0.18); break;
      case 'bonus': this.chime(1046, 0.14, 0, 0.4); break;
      case 'tick': this.burst(2400, 4, 0.22, 0.02); break;
      case 'fail': this.run([7, 6, 5, 4], 0.13, 0.11, 'brass', 0.2); break;
      case 'menu': this.chime(1318, 0.09, 0, 0.25); break;
      case 'coin': this.tone(2100, 0.12, 0.3, { bus: 'effects' }); this.tone(3150, 0.1, 0.4, { bus: 'effects', at: 0.07 }); this.solenoid(0.4); break;
    }
  }
  private machine(freq: number, len: number, gain: number) {
    const x = this.ctx!;
    this.motor?.gain.setTargetAtTime(0, x.currentTime, 0.02);
    const e = this.env(gain, 0.04, len, 'mechanical');
    this.motor = e.g;
    const f = x.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    f.connect(e.g);
    for (const k of [1, 1.5, 3.02]) {
      const o = x.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq * k * 0.7, e.t);
      o.frequency.linearRampToValueAtTime(freq * k, e.t + 0.15);
      o.connect(f);
      o.start(e.t);
      o.stop(e.end);
    }
  }
}
