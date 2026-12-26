import { DT, World, type Ball } from '../physics/world';
import type { Cue, Lamp, LampColor, LampMode, Mechanisms, TableInfo, TableRules } from './types';

export interface GameOptions {
  players: number;
  ballsPerGame: number;
  ballSaveSeconds: number;
  tiltWarnings: number;
  seed: number;
  slope?: number;
}
export interface Player {
  score: number;
  ball: number;
  extraBalls: number;
  state: unknown;
  jackpots: number;
  longestBall: number;
}
export type Phase = 'ready' | 'play' | 'bonus' | 'over';
const TICK = 1 / 60;

/**
 * Runs a game on any table: players, balls, trough, ball save, tilt, bonus and ball search.
 * What the shots mean belongs to the table's own rules. No browser code in here, so whole
 * games can be simulated in tests.
 */
export class Game {
  readonly world: World;
  readonly lamps = new Map<string, Lamp>();
  readonly cues: Cue[] = [];
  readonly players: Player[] = [];
  rules!: TableRules;
  mechs!: Mechanisms;
  current = 0;
  phase: Phase = 'ready';
  tilted = false;
  warnings = 0;
  ballSave = 0;
  ballTime = 0;
  /** A ball is resting on the plunger waiting for the player. */
  waiting = false;
  bonusLine: { label: string; value: number; total: number } | null = null;
  stats = { drains: 0, tilts: 0, balls: 0, switches: 0, searches: 0, launches: 0, saves: 0, time: 0 };
  private serveQueue: { auto: boolean }[] = [];
  private serveWait = 0;
  private autoWait = -1;
  private bonusQueue: { label: string; value: number; ms: number }[] = [];
  private bonusTimer = 0;
  private tickAcc = 0;
  private searchCount = 0;
  private seed: number;
  /** Raw physics events from the latest frame, for sound and effects. */
  readonly physical: World['events'] = [];

  constructor(readonly table: TableInfo, readonly opts: GameOptions) {
    this.world = new World(table.layout, table.ballCount);
    if (opts.slope) this.world.setSlope(opts.slope);
    this.seed = opts.seed >>> 0 || 1;
  }

  start() {
    for (let i = 0; i < this.opts.players; i++)
      this.players.push({ score: 0, ball: 1, extraBalls: 0, state: this.rules.newState(), jackpots: 0, longestBall: 0 });
    this.beginBall();
  }

  get player() {
    return this.players[this.current];
  }

  /** Small deterministic random source: the same seed always gives the same game conditions. */
  random() {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------ for rules
  score(points: number) {
    if (this.tilted || this.phase !== 'play') return;
    this.player.score += Math.round(points);
  }
  cue(c: Cue) {
    this.cues.push(c);
  }
  sound(id: string, gain?: number) {
    this.cues.push({ type: 'sound', id, gain });
  }
  message(title: string, sub = '', ms = 1800, big = false) {
    this.cues.push({ type: 'message', title, sub, ms, big });
  }
  lamp(id: string, mode: LampMode, color: LampColor = 'gold') {
    const l = this.lamps.get(id);
    if (l) {
      l.mode = mode;
      l.color = color;
    } else this.lamps.set(id, { mode, color });
  }
  awardExtraBall() {
    this.player.extraBalls++;
    this.message('EXTRA BALL', 'Shoot again', 2400, true);
    this.sound('extraBall');
  }
  /** Balls moving on the table or travelling through a mechanism, but not locked or in the trough. */
  get inPlay() {
    return this.world.balls.filter((b) => b.state === 'free' || (b.state === 'held' && !this.locked.has(b.id))).length + this.serveQueue.length;
  }
  readonly locked = new Set<number>();

  /** Feed another ball from the trough to the shooter lane. */
  serve(auto: boolean) {
    this.serveQueue.push({ auto });
    if (this.serveWait <= 0) this.serveWait = 0.45;
  }

  // ------------------------------------------------------------ player input
  flipper(side: 'left' | 'right', down: boolean) {
    for (const f of this.world.flippers)
      if (f.def.side === side) {
        if (down && !f.pressed && f.enabled && this.phase === 'play') this.rules.onFlipper(side);
        f.pressed = down;
      }
  }
  pull(amount: number) {
    if (this.waiting) this.world.pull = Math.min(1, Math.max(0, amount));
  }
  launch() {
    if (this.world.pull > 0) this.world.releasePlunger();
  }
  nudge(dir: 'left' | 'right' | 'up', strength = 1) {
    if (this.phase !== 'play') return;
    const v = 400 * strength;
    if (dir === 'left') this.world.nudge(v, -v * 0.15);
    else if (dir === 'right') this.world.nudge(-v, -v * 0.15);
    else this.world.nudge(0, -v * 1.05);
    this.sound('nudge');
  }

  // ------------------------------------------------------------ main loop
  /** Advance the game by a whole number of physics steps. */
  advance(steps: number) {
    this.physical.length = 0;
    for (let i = 0; i < steps; i++) {
      this.world.step();
      const ev = this.world.events;
      if (ev.length) {
        for (const e of ev) {
          this.physical.push(e);
          this.handle(e);
        }
        ev.length = 0;
      }
      this.tickAcc += DT;
      if (this.tickAcc >= TICK) {
        this.tickAcc -= TICK;
        this.tick(TICK);
      }
    }
  }

  private handle(e: World['events'][number]) {
    const live = this.phase === 'play' && !this.tilted;
    switch (e.type) {
      case 'switch':
        this.stats.switches++;
        if (e.id === this.table.shooter.exitSwitch && e.dir > 0) this.ballLaunched();
        if (live) this.rules.onSwitch(e.id, e.speed, e.dir);
        break;
      case 'kick':
        if (live) this.rules.onKick(e.id);
        break;
      case 'spin':
        if (live) this.rules.onSpin(e.id);
        break;
      case 'capture':
        // Mechanisms must still move the ball on when the game has tilted.
        this.rules.onCapture(e.id, e.ball);
        break;
      case 'drain':
        this.drained();
        break;
      case 'tiltWarning':
        if (live && !this.waiting) this.warn();
        break;
      case 'slamTilt':
        if (live) {
          this.message('SLAM TILT', 'Game over', 2600, true);
          this.tilt();
          this.player.extraBalls = 0;
          this.player.ball = this.opts.ballsPerGame;
        }
        break;
    }
  }

  private warn() {
    this.warnings++;
    if (this.warnings > this.opts.tiltWarnings) this.tilt();
    else {
      this.message(this.warnings === this.opts.tiltWarnings ? 'DANGER DANGER' : 'DANGER', 'Easy on the machine', 1500, true);
      this.sound('tiltWarning');
    }
  }

  private tilt() {
    if (this.tilted) return;
    this.tilted = true;
    this.stats.tilts++;
    this.ballSave = 0;
    this.serveQueue.length = 0;
    for (const f of this.world.flippers) f.enabled = false;
    for (const c of this.world.colliders) if (c.def.kick) c.cooldown = Infinity;
    this.message('TILT', 'Ball and bonus lost', 2600, true);
    this.sound('tilt');
    this.cue({ type: 'show', id: 'tilt' });
  }

  private ballLaunched() {
    this.waiting = false;
    this.stats.launches++;
  }

  private beginBall() {
    const p = this.player;
    this.phase = 'play';
    this.tilted = false;
    this.warnings = 0;
    this.ballTime = 0;
    this.searchCount = 0;
    for (const f of this.world.flippers) f.enabled = true;
    for (const c of this.world.colliders) c.cooldown = 0;
    this.rules.load(p.state);
    this.ballSave = 0;
    this.saveArmed = Math.max(0.01, this.opts.ballSaveSeconds);
    this.rules.startBall(true);
    this.stats.balls++;
    this.serve(false);
    this.cue({ type: 'ballStart', player: this.current, ball: p.ball });
  }
  /** Ball save starts counting when the ball reaches the playfield, not while it waits on the plunger. */
  private saveArmed = 0; // also non-zero while a plunge can still be retaken
  armSave(seconds: number) {
    this.ballSave = Math.max(this.ballSave, seconds);
  }
  playfieldValid() {
    if (this.saveArmed > 0) {
      this.armSave(this.saveArmed);
      this.saveArmed = 0;
    }
  }

  private drained() {
    this.stats.drains++;
    this.sound('drain');
    if (this.phase !== 'play') return;
    if (this.ballSave > 0 && !this.tilted) {
      this.stats.saves++;
      if (this.inPlay === 0) {
        this.message('BALL SAVED', 'Keep shooting', 1700);
        this.sound('ballSaved');
        this.ballSave = Math.min(this.ballSave, 2.5);
      }
      this.serve(true);
      return;
    }
    const left = this.inPlay;
    if (left > 0) {
      this.rules.ballsChanged(left);
      return;
    }
    this.endBall();
  }

  private endBall() {
    this.phase = 'bonus';
    this.waiting = false;
    this.player.longestBall = Math.max(this.player.longestBall, this.ballTime);
    const wasTilted = this.tilted;
    const b = this.rules.bonus();
    this.rules.endBall(wasTilted);
    this.bonusQueue = [];
    if (!wasTilted) {
      let total = 0;
      for (const [label, value] of b.lines)
        if (value > 0) {
          total += value;
          this.bonusQueue.push({ label, value, ms: 0.62 });
        }
      if (b.multiplier > 1) this.bonusQueue.push({ label: `BONUS x${b.multiplier}`, value: total * b.multiplier, ms: 0.9 });
      this.player.score += total * b.multiplier;
      this.bonusQueue.push({ label: 'TOTAL BONUS', value: total * b.multiplier, ms: 1.3 });
    }
    this.bonusTimer = 0.7;
  }

  private nextBonus() {
    const n = this.bonusQueue.shift();
    if (n) {
      this.bonusLine = { label: n.label, value: n.value, total: 0 };
      this.bonusTimer = n.ms;
      this.sound('bonus');
      return;
    }
    this.bonusLine = null;
    const p = this.player;
    if (p.extraBalls > 0) {
      p.extraBalls--;
      this.message('SHOOT AGAIN', `Player ${this.current + 1}`, 1800, true);
      this.beginBall();
      return;
    }
    p.ball++;
    for (let i = 1; i <= this.players.length; i++) {
      const k = (this.current + i) % this.players.length;
      if (this.players[k].ball <= this.opts.ballsPerGame) {
        this.current = k;
        this.beginBall();
        return;
      }
    }
    this.phase = 'over';
    this.cue({ type: 'gameOver' });
  }

  private tick(dt: number) {
    this.stats.time += dt;
    this.mechs.tick(dt);
    if (this.phase === 'bonus') {
      // Let every ball clear the table before the count-up ends.
      this.bonusTimer -= dt * (this.world.flippers.some((f) => f.pressed) ? 2.4 : 1);
      if (this.bonusTimer <= 0) this.nextBonus();
      return;
    }
    if (this.phase !== 'play') return;
    this.feed(dt);
    if (!this.waiting) this.ballTime += dt;
    if (this.ballSave > 0 && !this.waiting) this.ballSave = Math.max(0, this.ballSave - dt);
    if (!this.tilted) this.rules.tick(dt);
    this.ballSearch();
  }

  private feed(dt: number) {
    const s = this.table.shooter;
    const inLane = this.world.balls.find((b) => b.state === 'free' && !b.track && b.x > 234 && b.y < s.y + 60);
    if (this.serveQueue.length) {
      this.serveWait -= dt;
      const ball = this.world.balls.find((b) => b.state === 'out');
      if (this.serveWait <= 0 && !inLane && ball) {
        const q = this.serveQueue.shift()!;
        ball.place(s.x, s.y + 4, undefined, 0, -40, 0);
        this.sound('feed');
        if (q.auto) this.autoWait = 0.5;
        else this.waiting = true;
        this.serveWait = 0.7;
      }
    }
    if (this.autoWait >= 0) {
      this.autoWait -= dt;
      if (this.autoWait < 0 && inLane) {
        inLane.vy = 2150 + this.random() * 120;
        this.sound('autoPlunge');
      }
    }
    // A plunge that didn't reach the top rolls back down for another go.
    if (inLane && !this.waiting && this.autoWait < 0 && inLane.speed < 12 && inLane.y < s.y + 6) {
      if (this.inPlay > 1 || this.saveArmed === 0) this.autoWait = 0.4;
      else this.waiting = true;
    }
  }

  private ballSearch() {
    const cradling = this.world.flippers.some((f) => f.active);
    for (const b of this.world.balls) {
      if (b.state !== 'free') continue;
      if (b.x > 234 && b.y < 300) {
        b.idle = 0;
        continue;
      }
      if (cradling && b.y < 260) {
        b.idle = 0;
        continue;
      }
      const wait = this.tilted ? 2 : 5;
      if (b.idle < wait) continue;
      this.stats.searches++;
      this.searchCount++;
      if (this.searchCount > 3) {
        this.searchCount = 0;
        this.returnBall(b);
        continue;
      }
      // Fire the coils to shake the ball loose.
      this.message('BALL SEARCH', '', 1200);
      this.sound('sling');
      b.vx += (this.random() - 0.5) * 700;
      b.vy += 250 + this.random() * 400;
      b.idle = 0;
    }
  }

  private returnBall(b: Ball) {
    b.state = 'out';
    b.track = null;
    if (this.tilted) this.drained();
    else this.serve(true);
  }
}
