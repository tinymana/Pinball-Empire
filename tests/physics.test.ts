import { describe, expect, it } from 'vitest';
import { newWorld, run } from './helpers';

const seeded = (s: number) => () => ((s = (s * 48271) % 2147483647) / 2147483647);

describe('ball physics', () => {
  it('never lets a ball escape or tunnel, even fired around at the speed limit', () => {
    const r = seeded(99);
    const w = newWorld(3);
    let worst = 0;
    for (let k = 0; k < 400; k++) {
      w.enable('skillPost', r() > 0.5);
      w.flippers.forEach((f) => (f.pressed = r() > 0.5));
      w.balls.forEach((b, i) => b.place(-120 + i * 110, 420 + r() * 60, 13.5, (r() - 0.5) * 14000, (r() - 0.4) * 14000));
      run(w, 0.35, () => {
        for (const b of w.balls) {
          if (b.state !== 'free' || b.track) continue;
          // Inside the outer walls, allowing a little for a hard hit mid-contact
          const out = Math.max(-232 + 13.5 - b.x, b.x - 273 + 13.5, b.y - 1022 + 13.5);
          worst = Math.max(worst, out);
        }
        w.events.length = 0;
      });
    }
    expect(worst).toBeLessThan(5);
  });

  it('gives the same result however the steps are grouped', () => {
    const play = (chunk: number) => {
      const w = newWorld(1);
      const b = w.balls[0];
      b.place(20, 600, 13.5, 900, 700);
      for (let i = 0; i < 6000; i += chunk) for (let j = 0; j < chunk; j++) w.step();
      return [b.x, b.y, b.vx, b.vy];
    };
    expect(play(8)).toEqual(play(40));
  });

  it('rolls rather than slides, at five sevenths of the frictionless rate', () => {
    const w = newWorld(1);
    const b = w.balls[0];
    b.place(0, 560);
    run(w, 0.25);
    const expected = 9810 * Math.sin((6.5 * Math.PI) / 180) * (5 / 7) * 0.25;
    expect(-b.vy).toBeGreaterThan(expected * 0.93);
    expect(-b.vy).toBeLessThan(expected * 1.02);
    expect(b.wx * 13.5).toBeCloseTo(-b.vy, -1);
  });

  it('conserves momentum when balls collide', () => {
    const w = newWorld(2);
    const [a, b] = w.balls;
    a.place(-60, 480, 13.5, 1500, 0);
    b.place(0, 480);
    run(w, 0.05);
    expect(b.vx).toBeGreaterThan(1200);
    expect(a.vx).toBeLessThan(250);
  });
});

describe('flippers', () => {
  it('swing up in a realistic time', () => {
    const w = newWorld();
    const f = w.flippers[0];
    f.pressed = true;
    let ms = 0;
    run(w, 0.1, () => {
      ms += 0.5;
      return f.lift >= 0.999;
    });
    expect(ms).toBeGreaterThan(12);
    expect(ms).toBeLessThan(35);
  });

  it('trap a ball naturally when held', () => {
    for (const i of [0, 1]) {
      const w = newWorld();
      const m = i ? 1 : -1;
      w.flippers[i].pressed = true;
      run(w, 0.1);
      w.balls[0].place(150 * m, 235, 13.5, 0, -100);
      run(w, 3);
      expect(w.balls[0].speed).toBeLessThan(5);
      expect(w.balls[0].y).toBeGreaterThan(150);
    }
  });

  it('kill a fast ball on a live catch, where a late press sends it away', () => {
    const drop = (lead: number) => {
      const w = newWorld();
      const b = w.balls[0];
      const f = w.flippers[0];
      b.place(-52, 330, 13.5, 0, -1700);
      let press = -1;
      let rebound = 0;
      let touched = false;
      run(w, 0.5, () => {
        const gap = f.distance(b.x, b.y, { nx: 0, ny: 0 }) - 13.5;
        if (press < 0 && gap < lead) press = 1;
        if (press > 0) f.pressed = true;
        if (gap < 0.5) touched = true;
        if (touched) rebound = Math.max(rebound, b.vy);
      });
      return rebound;
    };
    const results = Array.from({ length: 40 }, (_, i) => drop(20 + i * 1.5));
    expect(Math.min(...results)).toBeLessThan(500);
    expect(Math.max(...results)).toBeGreaterThan(2000);
  });

  it('bounce a ball across from a flipper left down', () => {
    const w = newWorld();
    const b = w.balls[0];
    b.place(-60, 400, 13.5, 100, -1500);
    let x = -99;
    run(w, 0.6, () => {
      if (b.vy > 0) x = Math.max(x, b.x);
    });
    expect(x).toBeGreaterThan(-20);
  });
});

/** Every shot on the table, reached from a trapped ball by timing alone. */
describe('shots from a trap', () => {
  const sweep = (i: number) => {
    const m = i ? -1 : 1;
    const base = newWorld();
    const hits = new Map<string, number>();
    void base;
    for (let t = 400; t < 800; t += 2) {
      const w = newWorld();
      const b = w.balls[0];
      const f = w.flippers[i];
      f.pressed = true;
      run(w, 0.1);
      b.place(-86 * m, 178);
      run(w, 0.3);
      f.pressed = false;
      run(w, t / 1000);
      f.pressed = true;
      w.events.length = 0;
      let first = '';
      run(w, 1.2, () => {
        for (const e of w.events) if ((e.type === 'switch' && !/lane|Enter|launched/.test(e.id)) || e.type === 'capture') first ||= e.id;
        w.events.length = 0;
        return !!first || b.state !== 'free';
      });
      hits.set(first, (hits.get(first) ?? 0) + 1);
    }
    return hits;
  };
  it('left flipper makes the bridge, right ramp, power bank and right orbit', () => {
    const h = sweep(0);
    for (const s of ['bridge', 'rampRMade', 'orbitR']) expect(h.get(s) ?? 0, s).toBeGreaterThanOrEqual(5);
    expect((h.get('power1') ?? 0) + (h.get('power2') ?? 0) + (h.get('power3') ?? 0)).toBeGreaterThan(8);
    expect((h.get('drop3') ?? 0) + (h.get('drop4') ?? 0) + (h.get('drop2') ?? 0)).toBeGreaterThan(8);
  });
  it('right flipper makes the bridge, left ramp, station and left orbit', () => {
    const h = sweep(1);
    for (const s of ['bridge', 'rampLMade', 'station', 'spinner']) expect(h.get(s) ?? 0, s).toBeGreaterThanOrEqual(5);
  });
});

describe('plunger', () => {
  const plunge = (p: number) => {
    const w = newWorld();
    w.enable('skillPost', true);
    w.balls[0].place(254, 106);
    run(w, 0.3);
    w.pull = p;
    run(w, 0.05);
    w.releasePlunger();
    const seen: string[] = [];
    run(w, 3.5, () => {
      for (const e of w.events) if (e.type === 'switch') seen.push(e.id);
      w.events.length = 0;
    });
    return seen;
  };
  it('falls back after a weak pull and reaches the lanes after a good one', () => {
    expect(plunge(0.3)).not.toContain('launched');
    const lanes = new Set<string>();
    for (let p = 0.5; p < 1; p += 0.01) plunge(p).filter((s) => s.startsWith('lane')).slice(0, 1).forEach((l) => lanes.add(l));
    expect(lanes.size).toBeGreaterThanOrEqual(3);
  });
});
