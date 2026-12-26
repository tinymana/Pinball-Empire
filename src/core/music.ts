export type Mood = 'off' | 'main' | 'mission' | 'multiball';

/** Chords as semitones above C2, two bars each: a smoky minor-key progression. */
const CHORDS = [
  { root: 0, notes: [0, 3, 7, 10, 14] },
  { root: 5, notes: [5, 8, 12, 15, 19] },
  { root: 2, notes: [2, 5, 8, 12, 17] },
  { root: 7, notes: [7, 11, 14, 17, 20] },
];
const TEMPO: Record<Exclude<Mood, 'off'>, number> = { main: 118, mission: 138, multiball: 168 };
/** Walking bass, as steps above the chord root, four to the bar. */
const WALK = [[0, 7, 10, 7], [0, 3, 7, 11], [0, 5, 7, 10], [12, 10, 7, 4]];
const RIFF = [[4, 0, 3, -1, 2, -1, 1, 0], [-1, 3, -1, 4, 3, -1, 2, -1], [2, -1, 3, 4, -1, 3, -1, 0], [-1, -1, 4, -1, 3, 2, 1, -1]];

/** A small procedural swing band: upright bass, brushes, vibraphone, and muted brass when things heat up. */
export class Music {
  private mood: Mood = 'off';
  private next = 0;
  private beat = 0;
  private seed = 5;
  constructor(private readonly x: AudioContext, private readonly out: AudioNode, private readonly noise: AudioBuffer) {}

  set(m: Mood) {
    if (m === this.mood) return;
    if (this.mood === 'off') {
      this.next = this.x.currentTime + 0.12;
      this.beat = 0;
    }
    this.mood = m;
  }
  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  tick() {
    if (this.mood === 'off') return;
    // After a stall, pick up from now instead of rushing to catch up.
    if (this.next < this.x.currentTime - 0.25) this.next = this.x.currentTime + 0.05;
    while (this.next < this.x.currentTime + 0.16) {
      const len = 60 / TEMPO[this.mood];
      this.play(this.next, len);
      this.next += len;
      this.beat++;
    }
  }

  private note(f: number, t: number, len: number, gain: number, type: OscillatorType, cut: number, attack = 0.006) {
    const o = this.x.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const l = this.x.createBiquadFilter();
    l.type = 'lowpass';
    l.frequency.setValueAtTime(cut, t);
    l.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.35), t + len);
    const g = this.x.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(l).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len + 0.02);
  }
  private brush(t: number, len: number, gain: number, freq: number) {
    const s = this.x.createBufferSource();
    s.buffer = this.noise;
    const f = this.x.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = freq;
    const g = this.x.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, this.rnd() * 1.5);
    s.stop(t + len + 0.02);
  }

  private play(t: number, len: number) {
    const hot = this.mood === 'multiball';
    const busy = hot || this.mood === 'mission';
    const bar = Math.floor(this.beat / 4);
    const q = this.beat % 4;
    const ch = CHORDS[Math.floor(bar / 2) % CHORDS.length];
    const swing = len * 0.66;
    const hz = (n: number) => 65.41 * 2 ** (n / 12);
    this.note(hz(ch.root + WALK[bar % 4][q]), t, len * 0.95, 0.46, 'triangle', 520);
    // Ride pattern and brushes
    this.brush(t, 0.09, 0.075, 7500);
    if (q % 2) {
      this.brush(t + swing, 0.06, 0.05, 8000);
      this.brush(t, 0.15, 0.085, 2400);
    }
    if (busy) {
      if (q % 2 === 0) this.note(72, t, 0.16, 0.5, 'sine', 300, 0.002);
      this.brush(t + swing, 0.05, 0.045, 9000);
    }
    // Vibraphone
    for (const [k, at] of [[q * 2, 0], [q * 2 + 1, swing]]) {
      const n = RIFF[bar % 4][k];
      if (n < 0 || (!busy && this.rnd() < 0.42)) continue;
      const f = hz(ch.notes[n] + 24);
      this.note(f, t + at, 0.7, 0.085, 'sine', 3000);
      this.note(f * 4, t + at, 0.18, 0.016, 'sine', 6000);
    }
    if (q === 0 && bar % 2 === 0) for (const n of ch.notes.slice(1, 4)) this.note(hz(n + 12), t, len * 3.2, 0.03, 'triangle', 900, 0.05);
    // Muted brass stabs
    if (busy && ((q === 1 && bar % 2 === 0) || (hot && q === 3))) for (const n of ch.notes.slice(1, 4)) this.note(hz(n + 24), t + swing, 0.16, 0.036, 'sawtooth', 1900, 0.012);
  }
}
