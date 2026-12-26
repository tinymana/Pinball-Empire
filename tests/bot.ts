import type { Game } from '../src/game/game';
/** A simulated player. `slop` is timing error in mm of ball position along the bat. */
export class Bot {
  private hold = [0, 0];
  private aim = [0, 0];
  private plunge = 0;
  constructor(private readonly g: Game, private readonly slop: number, private readonly rnd: () => number, readonly targets = [-52, -36.5, -28.5, -20.5]) {}
  private pick() {
    return this.targets[Math.floor(this.rnd() * this.targets.length)] + (this.rnd() + this.rnd() + this.rnd() - 1.5) * 1.3 * this.slop;
  }
  step(dt: number) {
    const g = this.g;
    if (g.waiting) {
      this.plunge += dt;
      if (this.plunge > 0.6) g.pull(Math.min(0.56 + this.rnd() * 0.2, 1));
      if (this.plunge > 0.8) { g.launch(); this.plunge = 0; }
      return;
    }
    g.world.flippers.forEach((f, i) => {
      const m = i ? -1 : 1;
      if (this.hold[i] > 0) { this.hold[i] -= dt; if (this.hold[i] <= 0) g.flipper(f.def.side, false); return; }
      for (const b of g.world.balls) {
        if (b.state !== 'free' || b.track || b.y > 230 || b.y < 105) continue;
        const x = b.x * m;
        if (x > 8 || x < -100) continue;
        const gap = f.distance(b.x, b.y, { nx: 0, ny: 0 }) - 13.5;
        if (this.aim[i] === 0) this.aim[i] = this.pick();
        const rolling = gap < 4 && Math.abs(b.vy) < 900;
        const fire = rolling ? x + b.vx * m * 0.004 >= this.aim[i] : gap < -b.vy * 0.012 && b.vy < -500 && x > -80;
        if (fire && gap < 25) { g.flipper(f.def.side, true); this.hold[i] = 0.12 + this.rnd() * 0.06; this.aim[i] = 0; return; }
      }
    });
  }
}
