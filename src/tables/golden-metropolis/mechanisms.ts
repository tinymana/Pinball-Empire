import type { Game } from '../../game/game';
import type { Mechanisms } from '../../game/types';
import { DROPS, HOLES } from './layout';

type Vec = [number, number, number];
interface Ride {
  ball: number;
  /** Where the ball is on its way to the roof. */
  stage: 'hold' | 'subway' | 'queue' | 'lift';
  t: number;
  hold: number;
}

const BANK = HOLES[0];
const STATION = HOLES[1];
/** Balls locked in the vault sit here, behind the tower's glass. */
export const VAULT_SLOTS: Vec[] = [
  [-24, 734, 66],
  [24, 734, 66],
];
export const ROOF: Vec = [16, 768, 121];
const SUBWAY: Vec[] = [
  [STATION.x, STATION.y, -26],
  [-140, 690, -34],
  [-80, 730, -34],
  [BANK.x, BANK.y, -30],
];
const SUBWAY_TIME = 1.15;
const LIFT_TIME = 1.0;

/** The moving parts of Golden Metropolis: drawbridge, rooftop targets, underground railway, lift and vault. */
export class MetropolisMechanisms implements Mechanisms {
  /** 1 = raised (road closed), 0 = lowered (road open). */
  bridge = 1;
  bridgeTarget = 1;
  /** Which rooftop targets are standing. */
  readonly dropUp = [true, true, true, true];
  readonly dropPos = [1, 1, 1, 1];
  readonly rides: Ride[] = [];
  /** Balls in the vault, in slot order. */
  readonly vault: number[] = [];
  /** Height of the lift car, 0 to 1. */
  lift = 0;
  /** 0 to 1 along the elevated line while a train is running, else -1. */
  train = -1;
  private resetIn = -1;
  kickbackUp = false;

  constructor(private readonly g: Game) {}

  reset() {
    this.setBridge(true);
    this.resetDrops(0.01);
  }

  setBridge(raised: boolean) {
    this.setBridgeAngle(raised ? 1 : 0);
  }
  setBridgeAngle(a: number) {
    if (Math.abs(a - this.bridgeTarget) > 0.01) this.g.sound('bridge');
    this.bridgeTarget = a;
  }
  get bridgeOpen() {
    return this.bridge < 0.3;
  }

  setKickback(on: boolean) {
    if (on === this.kickbackUp) return;
    this.kickbackUp = on;
    this.g.world.enable('kickback', on);
  }

  dropHit(i: number) {
    if (!this.dropUp[i]) return false;
    this.dropUp[i] = false;
    this.g.world.enable(DROPS[i].id, false);
    return true;
  }
  resetDrops(delay = 0.9) {
    this.resetIn = delay;
  }

  /** Send a captured ball up to the roof and out along the skyway. */
  sendToRoof(ball: number, from: 'bank' | 'station', hold: number) {
    this.rides.push({ ball, stage: 'hold', t: 0, hold });
    const h = from === 'bank' ? BANK : STATION;
    this.place(ball, [h.x, h.y, from === 'bank' ? -16 : -18]);
  }
  /** Keep a ball in the vault. */
  lock(ball: number) {
    this.vault.push(ball);
    this.g.locked.add(ball);
    this.place(ball, VAULT_SLOTS[this.vault.length - 1] ?? VAULT_SLOTS[1]);
  }
  releaseVault() {
    this.vault.forEach((ball, i) => {
      this.g.locked.delete(ball);
      this.rides.push({ ball, stage: 'queue', t: 0, hold: 0 });
      this.place(ball, [BANK.x, BANK.y, -30 - i]);
    });
    this.vault.length = 0;
  }
  /** Match the vault to a player's own lock count when players change. */
  syncVault(count: number) {
    while (this.vault.length > count) {
      const id = this.vault.pop()!;
      this.g.locked.delete(id);
      this.g.world.balls[id].state = 'out';
    }
    while (this.vault.length < count) {
      const b = this.g.world.balls.find((x) => x.state === 'out');
      if (!b) break;
      b.state = 'held';
      this.lock(b.id);
    }
  }

  private place(ball: number, p: Vec) {
    const b = this.g.world.balls[ball];
    b.x = p[0];
    b.y = p[1];
    b.z = p[2];
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
  }

  tick(dt: number) {
    const w = this.g.world;
    // Drawbridge
    if (this.bridge !== this.bridgeTarget) {
      const d = this.bridgeTarget - this.bridge;
      this.bridge += Math.sign(d) * Math.min(Math.abs(d), dt * 1.1);
    }
    w.enable('bridge', this.bridge > 0.3);

    if (this.resetIn >= 0) {
      this.resetIn -= dt;
      if (this.resetIn < 0) {
        if (this.dropUp.some((u) => !u)) this.g.sound('dropReset');
        DROPS.forEach((d, i) => {
          this.dropUp[i] = true;
          w.enable(d.id, true);
        });
      }
    }
    this.dropPos.forEach((p, i) => {
      const t = this.dropUp[i] ? 1 : 0;
      this.dropPos[i] = p + Math.sign(t - p) * Math.min(Math.abs(t - p), dt * 14);
    });

    // Railway and lift
    const lifting = this.rides.find((r) => r.stage === 'lift');
    let next = !lifting;
    const running = this.rides.find((r) => r.stage === 'subway');
    this.train = running ? Math.min(1, running.t / SUBWAY_TIME) : -1;
    if (!lifting) this.lift = Math.max(0, this.lift - dt * 1.6);
    for (const r of [...this.rides]) {
      r.t += dt;
      const b = w.balls[r.ball];
      if (r.stage === 'hold') {
        if (r.t < r.hold) continue;
        r.t = 0;
        if (b.x < -100) {
          r.stage = 'subway';
          this.g.sound('train');
        } else r.stage = 'queue';
      } else if (r.stage === 'subway') {
        const k = Math.min(1, r.t / SUBWAY_TIME) * (SUBWAY.length - 1);
        const i = Math.min(SUBWAY.length - 2, Math.floor(k));
        const f = k - i;
        this.place(r.ball, [0, 1, 2].map((n) => SUBWAY[i][n] + (SUBWAY[i + 1][n] - SUBWAY[i][n]) * f) as Vec);
        if (r.t >= SUBWAY_TIME) {
          r.stage = 'queue';
          r.t = 0;
        }
      } else if (r.stage === 'queue') {
        if (next && this.lift <= 0) {
          next = false;
          r.stage = 'lift';
          r.t = 0;
          this.g.sound('lift');
        }
      } else {
        const k = Math.min(1, r.t / LIFT_TIME);
        const e = k * k * (3 - 2 * k);
        this.lift = e;
        this.place(r.ball, [BANK.x + (ROOF[0] - BANK.x) * e, BANK.y + (ROOF[1] - BANK.y) * e, -30 + (ROOF[2] + 30) * e]);
        if (k >= 1) {
          this.rides.splice(this.rides.indexOf(r), 1);
          b.state = 'free';
          b.idle = 0;
          b.track = w.tracks.get('skyway')!;
          b.s = 1;
          b.vx = 420;
          b.vy = -60;
          this.g.sound('kickout');
        }
      }
    }
  }
}
