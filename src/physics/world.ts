import { Flipper, LIVE_CATCH, type FlipperDef } from './flipper';
import { Track, WIRE_R, newSample, type TrackDef } from './track';
import { BALL_M, BALL_R, GRAVITY, MATERIALS, type MaterialName, type PhysicsEvent } from './types';

/** The simulation always advances in steps of this size, whatever the frame rate. */
export const DT = 1 / 2000;
/** Top speed. At this speed a ball moves 4 mm a step, under a third of its radius, so it can't skip through a wall. */
const MAX_SPEED = 8000;
const INV_M = 1 / BALL_M;
const INV_I = 1 / (0.4 * BALL_M * BALL_R * BALL_R);

export class Ball {
  x = 0; y = 0; z = BALL_R;
  vx = 0; vy = 0; vz = 0;
  /** Angular velocity, rad/s. */
  wx = 0; wy = 0; wz = 0;
  /** Orientation quaternion, for rendering the roll. */
  q: [number, number, number, number] = [0, 0, 0, 1];
  track: Track | null = null;
  s = 0;
  /** free = simulated, held = parked in a mechanism, out = in the trough. */
  state: 'free' | 'held' | 'out' = 'out';
  /** Seconds since the ball last moved meaningfully. */
  idle = 0;
  lastSoundAt = -1;
  constructor(readonly id: number) {}
  get speed() {
    return Math.hypot(this.vx, this.vy, this.vz);
  }
  place(x: number, y: number, z = BALL_R, vx = 0, vy = 0, vz = 0) {
    this.x = x; this.y = y; this.z = z;
    this.vx = vx; this.vy = vy; this.vz = vz;
    this.wx = this.wy = this.wz = 0;
    this.track = null;
    this.idle = 0;
    this.state = 'free';
  }
}

interface ColliderBase {
  id?: string;
  mat?: MaterialName;
  /** Thickness radius added round the shape. */
  r?: number;
  z0?: number;
  z1?: number;
  /** Fires a switch when struck harder than this (mm/s). */
  switchAt?: number;
  /** Solenoid kick along the contact normal, mm/s, when struck harder than `kickAt`. */
  kick?: { kind: 'bumper' | 'sling'; speed: number; at: number };
  enabled?: boolean;
  /** Solid only for balls on this side: +1 = left of a->b (or inside an arc), -1 = the other side. */
  oneWay?: 1 | -1;
}
export type ColliderDef = ColliderBase &
  (
    | { kind: 'seg'; a: [number, number]; b: [number, number] }
    | { kind: 'arc'; c: [number, number]; rad: number; from: number; to: number }
    | { kind: 'post'; c: [number, number]; rad: number }
  );
export interface Collider {
  def: ColliderDef;
  id: string;
  r: number;
  z0: number;
  z1: number;
  enabled: boolean;
  cooldown: number;
  mark: number;
}

export interface SensorDef {
  id: string;
  a: [number, number];
  b: [number, number];
  /** Sensors only see balls near the playfield. */
  zMax?: number;
}
export interface SpinnerDef extends SensorDef {}
export interface HoleDef {
  id: string;
  x: number;
  y: number;
  r: number;
}
export interface PlungerDef {
  x: number;
  /** Tip position at rest. */
  y: number;
  travel: number;
  halfWidth: number;
}
export interface WorldDef {
  slope: number;
  bounds: { x0: number; x1: number; y0: number; y1: number };
  glass: number;
  drainY: number;
  colliders: ColliderDef[];
  sensors: SensorDef[];
  spinners: SpinnerDef[];
  holes: HoleDef[];
  tracks: TrackDef[];
  flippers: FlipperDef[];
  plunger: PlungerDef;
}

const CELL = 36;

/** A complete pinball table simulation. Knows nothing about scoring, rendering or the browser. */
export class World {
  readonly balls: Ball[] = [];
  readonly colliders: Collider[] = [];
  readonly byId = new Map<string, Collider[]>();
  readonly flippers: Flipper[];
  readonly tracks = new Map<string, Track>();
  readonly events: PhysicsEvent[] = [];
  readonly spinners: { def: SpinnerDef; angle: number; omega: number; turns: number }[];
  time = 0;
  /** Extra pull on the plunger, 0 to 1. */
  pull = 0;
  plungerY: number;
  plungerV = 0;
  private plungerFree = false;
  gx = 0;
  gy = 0;
  gz = 0;
  /** Cabinet sway from nudging, and the tilt bob hanging inside it. */
  readonly cab = { x: 0, y: 0, vx: 0, vy: 0 };
  readonly bob = { x: 0, y: 0, vx: 0, vy: 0 };
  tiltLimit = 15;
  private bobCool = 0;
  readonly contacts: { x: number; y: number; z: number; nx: number; ny: number; nz: number; t: number }[] = [];
  recordContacts = false;
  private readonly grid: Collider[][];
  private readonly gw: number;
  private readonly gh: number;
  private stamp = 0;
  private readonly smp = newSample();
  private readonly fn = { nx: 0, ny: 0 };

  constructor(readonly def: WorldDef, ballCount: number) {
    for (let i = 0; i < ballCount; i++) this.balls.push(new Ball(i));
    this.setSlope(def.slope);
    this.flippers = def.flippers.map((f) => new Flipper(f));
    for (const t of def.tracks) this.tracks.set(t.id, new Track(t));
    this.spinners = def.spinners.map((d) => ({ def: d, angle: 0, omega: 0, turns: 0 }));
    this.plungerY = def.plunger.y;
    const b = def.bounds;
    this.gw = Math.ceil((b.x1 - b.x0) / CELL) + 1;
    this.gh = Math.ceil((b.y1 - b.y0) / CELL) + 1;
    this.grid = Array.from({ length: this.gw * this.gh }, () => []);
    for (const d of def.colliders) this.addCollider(d);
  }

  setSlope(deg: number) {
    const a = (deg * Math.PI) / 180;
    this.gy = -GRAVITY * Math.sin(a);
    this.gz = -GRAVITY * Math.cos(a);
  }

  private addCollider(def: ColliderDef) {
    const c: Collider = {
      def, id: def.id ?? '', r: def.r ?? 1.5, z0: def.z0 ?? 0, z1: def.z1 ?? 40,
      enabled: def.enabled ?? true, cooldown: 0, mark: 0,
    };
    this.colliders.push(c);
    if (def.id) {
      const l = this.byId.get(def.id) ?? [];
      l.push(c);
      this.byId.set(def.id, l);
    }
    const reach = BALL_R + c.r + 5;
    const b = this.def.bounds;
    for (let j = 0; j < this.gh; j++)
      for (let i = 0; i < this.gw; i++) {
        const cx = b.x0 + (i + 0.5) * CELL;
        const cy = b.y0 + (j + 0.5) * CELL;
        if (shapeDistance(def, cx, cy) < reach + CELL * 0.71) this.grid[j * this.gw + i].push(c);
      }
  }

  enable(id: string, on: boolean) {
    for (const c of this.byId.get(id) ?? []) c.enabled = on;
  }

  nudge(dx: number, dy: number) {
    // The player shoves the cabinet; it springs back on its legs.
    this.cab.vx += dx;
    this.cab.vy += dy;
  }

  releasePlunger() {
    if (this.pull <= 0.01) {
      this.pull = 0;
      return;
    }
    this.plungerFree = true;
    this.plungerV = 0;
  }

  /** Advance by exactly one fixed step. */
  step() {
    const dt = DT;
    this.time += dt;
    this.stepCabinet(dt);
    for (const f of this.flippers) {
      f.step(dt);
      if (f.stopHit) this.events.push({ type: 'flipperStop', side: f.def.side, up: f.stopHit.up, speed: f.stopHit.speed });
    }
    this.stepPlunger(dt);
    for (const s of this.spinners) {
      if (s.omega === 0) continue;
      s.angle += s.omega * dt;
      s.omega *= 1 - 0.85 * dt;
      // The blade is slightly bottom-heavy, so it settles hanging down.
      s.omega -= Math.sin(s.angle) * 60 * dt;
      const t = Math.floor(s.angle / Math.PI + 0.5);
      if (t !== s.turns) {
        s.turns = t;
        this.events.push({ type: 'spin', id: s.def.id });
      }
      if (Math.abs(s.omega) < 0.6 && Math.abs(Math.sin(s.angle)) < 0.06) s.omega = 0;
    }
    for (const b of this.balls) if (b.state === 'free') this.stepBall(b, dt);
    this.collideBalls();
  }

  private ax = 0;
  private ay = 0;
  private stepCabinet(dt: number) {
    const c = this.cab;
    // Spring of about 7 Hz, well damped.
    const ax = -1950 * c.x - 34 * c.vx;
    const ay = -1950 * c.y - 34 * c.vy;
    c.vx += ax * dt;
    c.vy += ay * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    // Balls live in the cabinet's frame, so they feel its acceleration in reverse,
    // including the shove itself, which arrives as a jump in cabinet speed.
    this.ax = -(c.vx - this.lastCabVx) / dt;
    this.ay = -(c.vy - this.lastCabVy) / dt;
    this.lastCabVx = c.vx;
    this.lastCabVy = c.vy;
    const p = this.bob;
    p.vx += (-62 * p.x - 2.6 * p.vx + this.ax) * dt;
    p.vy += (-62 * p.y - 2.6 * p.vy + this.ay) * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    this.bobCool = Math.max(0, this.bobCool - dt);
    const swing = Math.hypot(p.x, p.y);
    if (swing > this.tiltLimit && this.bobCool === 0) {
      this.bobCool = 0.7;
      this.events.push(swing > this.tiltLimit * 2.4 ? { type: 'slamTilt' } : { type: 'tiltWarning' });
    }
  }
  private lastCabVx = 0;
  private lastCabVy = 0;

  private stepPlunger(dt: number) {
    const d = this.def.plunger;
    if (!this.plungerFree) {
      const want = d.y - this.pull * d.travel;
      this.plungerV = 0;
      this.plungerY = want;
      return;
    }
    // Released: a stiff spring drives the rod forward until it meets its rubber stop.
    const k = 2900;
    this.plungerV += (d.y + 6 - this.plungerY) * k * dt;
    this.plungerY += this.plungerV * dt;
    if (this.plungerY >= d.y + 5) {
      this.events.push({ type: 'plunge', speed: this.plungerV });
      this.plungerY = d.y;
      this.plungerV = 0;
      this.plungerFree = false;
      this.pull = 0;
    }
  }

  private stepBall(b: Ball, dt: number) {
    b.vx += (this.gx + this.ax) * dt;
    b.vy += (this.gy + this.ay) * dt;
    b.vz += this.gz * dt;
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    if (sp > MAX_SPEED) {
      const k = MAX_SPEED / sp;
      b.vx *= k; b.vy *= k; b.vz *= k;
    }
    const ox = b.x;
    const oy = b.y;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.idle = sp < 18 ? b.idle + dt : 0;
    if (b.track) {
      this.onTrack(b, dt);
    } else {
      this.enterTracks(b, ox, oy);
      if (!b.track) this.onPlayfield(b, dt, ox, oy);
    }
    this.spinOrientation(b, dt);
  }

  private spinOrientation(b: Ball, dt: number) {
    const [x, y, z, w] = b.q;
    const h = dt / 2;
    const nx = x + h * (b.wx * w + b.wy * z - b.wz * y);
    const ny = y + h * (b.wy * w + b.wz * x - b.wx * z);
    const nz = z + h * (b.wz * w + b.wx * y - b.wy * x);
    const nw = w - h * (b.wx * x + b.wy * y + b.wz * z);
    const l = Math.hypot(nx, ny, nz, nw) || 1;
    b.q[0] = nx / l; b.q[1] = ny / l; b.q[2] = nz / l; b.q[3] = nw / l;
  }

  private enterTracks(b: Ball, ox: number, oy: number) {
    if (b.z > BALL_R + 14) return;
    for (const t of this.tracks.values()) {
      if (!t.def.open) continue;
      const m = t.sample(0, this.smp);
      const l = Math.hypot(m.tx, m.ty);
      const tx = m.tx / l;
      const ty = m.ty / l;
      const was = (ox - m.px) * tx + (oy - m.py) * ty;
      const now = (b.x - m.px) * tx + (b.y - m.py) * ty;
      if (was < 0 && now >= 0) {
        const lat = (b.x - m.px) * ty - (b.y - m.py) * tx;
        if (Math.abs(lat) < t.def.halfWidth) {
          b.track = t;
          b.s = now;
          return;
        }
      }
    }
  }

  private onTrack(b: Ball, dt: number) {
    const t = b.track!;
    const m = this.smp;
    const prev = b.s;
    for (let i = 0; i < 2; i++) {
      t.sample(b.s, m);
      b.s += (b.x - m.px) * m.tx + (b.y - m.py) * m.ty + (b.z - m.pz) * m.tz;
    }
    if (b.s < 0 && t.def.open) {
      b.track = null;
      return;
    }
    if (b.s < 0) b.s = 0;
    if (b.s > t.length) {
      const over = b.s - t.length;
      b.track = null;
      if (t.def.next) {
        b.track = this.tracks.get(t.def.next.track)!;
        b.s = t.def.next.at + over;
      }
      return;
    }
    for (const s of t.def.sensors)
      if (prev < s.at && b.s >= s.at) this.events.push({ type: 'switch', id: s.id, ball: b.id, speed: b.speed, dir: 1 });
    t.sample(b.s, m);
    const dx = b.x - m.px;
    const dy = b.y - m.py;
    const dz = b.z - m.pz;
    const lat = dx * m.bx + dy * m.by + dz * m.bz;
    const h = dx * m.nx + dy * m.ny + dz * m.nz;
    const mat = t.material(b.s);
    if (b.s >= t.def.wireFrom) {
      // Wireform: the ball is caged, and rides the wires up the outside of a bend.
      const rad = WIRE_R;
      const v = h - rad;
      const d = Math.hypot(lat, v);
      const pen = d - (rad - BALL_R);
      if (pen > 0) {
        const kl = -lat / d;
        const kv = -v / d;
        this.contact(b, m.bx * kl + m.nx * kv, m.by * kl + m.ny * kv, m.bz * kl + m.nz * kv, pen, mat, 0, 0, 0);
        this.roll(b, dt, 0.006);
      }
    } else {
      if (h < BALL_R) {
        this.contact(b, m.nx, m.ny, m.nz, BALL_R - h, mat, 0, 0, 0);
        this.roll(b, dt, 0.005);
      }
      const w = t.widthAt(b.s);
      if (lat > w - BALL_R) this.contact(b, -m.bx, -m.by, -m.bz, lat - w + BALL_R, mat, 0, 0, 0);
      else if (lat < BALL_R - w) this.contact(b, m.bx, m.by, m.bz, BALL_R - w - lat, mat, 0, 0, 0);
      // A clear cover stops fast balls leaving the ramp.
      if (h > 46) this.contact(b, -m.nx, -m.ny, -m.nz, h - 46, mat, 0, 0, 0);
    }
  }

  private onPlayfield(b: Ball, dt: number, ox: number, oy: number) {
    const d = this.def;
    // Playfield surface, with real holes in it.
    let floor = b.z < BALL_R;
    for (const h of d.holes) {
      const hx = b.x - h.x;
      const hy = b.y - h.y;
      const q = Math.hypot(hx, hy);
      if (q >= h.r) continue;
      floor = false;
      const edge = h.r - q;
      const l = Math.hypot(edge, b.z);
      if (l < BALL_R && b.z > -BALL_R && q > 0.01) {
        const nx = (-hx / q) * (edge / l);
        const ny = (-hy / q) * (edge / l);
        this.contact(b, nx, ny, b.z / l, BALL_R - l, MATERIALS.playfield, 0, 0, 0);
      }
      if (b.z < -BALL_R) {
        b.state = 'held';
        this.events.push({ type: 'capture', id: h.id, ball: b.id });
        return;
      }
    }
    if (floor) {
      this.contact(b, 0, 0, 1, BALL_R - b.z, MATERIALS.playfield, 0, 0, 0);
      this.roll(b, dt, 0.0035);
    }
    if (b.z > d.glass - BALL_R) this.contact(b, 0, 0, -1, b.z - d.glass + BALL_R, MATERIALS.plastic, 0, 0, 0);

    // Fixed parts.
    const bo = d.bounds;
    const gi = Math.floor((b.x - bo.x0) / CELL);
    const gj = Math.floor((b.y - bo.y0) / CELL);
    if (gi >= 0 && gj >= 0 && gi < this.gw && gj < this.gh) {
      this.stamp++;
      for (const c of this.grid[gj * this.gw + gi]) if (c.enabled) this.hitCollider(b, c);
    }

    for (const f of this.flippers) this.hitFlipper(b, f);

    // Plunger rod.
    const p = d.plunger;
    if (Math.abs(b.x - p.x) < p.halfWidth) {
      const pen = this.plungerY + BALL_R - b.y;
      if (pen > 0 && pen < BALL_R * 1.6) this.contact(b, 0, 1, 0, pen, MATERIALS.rubber, 0, this.plungerV, 0, 1 / 0.16);
    }

    for (const s of d.sensors) {
      if (b.z > (s.zMax ?? 30)) continue;
      const dir = crosses(ox, oy, b.x, b.y, s.a, s.b);
      if (dir) this.events.push({ type: 'switch', id: s.id, ball: b.id, speed: b.speed, dir });
    }
    for (const s of this.spinners) {
      if (b.z > 30) continue;
      const dir = crosses(ox, oy, b.x, b.y, s.def.a, s.def.b);
      if (dir) {
        const v = Math.hypot(b.vx, b.vy);
        s.omega = dir * Math.max(Math.abs(s.omega) * 0.3, v / 28);
        b.vx *= 0.95;
        b.vy *= 0.95;
        this.events.push({ type: 'switch', id: s.def.id, ball: b.id, speed: v, dir });
      }
    }
    if (b.y < d.drainY) {
      b.state = 'out';
      this.events.push({ type: 'drain', ball: b.id });
    }
  }

  private hitCollider(b: Ball, c: Collider) {
    const d = c.def;
    let px: number;
    let py: number;
    let r = c.r;
    let inside = 1;
    if (d.kind === 'seg') {
      const ex = d.b[0] - d.a[0];
      const ey = d.b[1] - d.a[1];
      const k = Math.min(1, Math.max(0, ((b.x - d.a[0]) * ex + (b.y - d.a[1]) * ey) / (ex * ex + ey * ey)));
      px = d.a[0] + ex * k;
      py = d.a[1] + ey * k;
      inside = ex * (b.y - d.a[1]) - ey * (b.x - d.a[0]) >= 0 ? 1 : -1;
    } else if (d.kind === 'post') {
      px = d.c[0];
      py = d.c[1];
      r = d.rad;
    } else {
      const dx = b.x - d.c[0];
      const dy = b.y - d.c[1];
      const l = Math.hypot(dx, dy) || 1e-9;
      let a = (Math.atan2(dy, dx) * 180) / Math.PI;
      while (a < d.from) a += 360;
      if (a <= d.to) {
        px = d.c[0] + (dx / l) * d.rad;
        py = d.c[1] + (dy / l) * d.rad;
      } else {
        const e = a - d.to < d.from + 360 - a ? d.to : d.from;
        px = d.c[0] + Math.cos((e * Math.PI) / 180) * d.rad;
        py = d.c[1] + Math.sin((e * Math.PI) / 180) * d.rad;
      }
      inside = l < d.rad ? 1 : -1;
    }
    const pz = Math.min(c.z1, Math.max(c.z0, b.z));
    const dx = b.x - px;
    const dy = b.y - py;
    const dz = b.z - pz;
    const l = Math.hypot(dx, dy, dz);
    const pen = BALL_R + r - l;
    if (pen <= 0 || l < 1e-6) return;
    const nx = dx / l;
    const ny = dy / l;
    const nz = dz / l;
    if (d.oneWay) {
      if (inside !== d.oneWay) return;
      if (b.vx * nx + b.vy * ny > 0) return;
    }
    const mat = MATERIALS[d.mat ?? 'metal'];
    const hit = this.contact(b, nx, ny, nz, pen, mat, 0, 0, 0);
    if (hit <= 0) return;
    if (d.kick && hit > d.kick.at && this.time > c.cooldown) {
      c.cooldown = this.time + 0.06;
      let v = d.kick.speed;
      if (d.kind === 'seg') {
        // The sling arm meets the rubber in the middle, so the middle kicks hardest.
        const k = Math.hypot(px - d.a[0], py - d.a[1]) / Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
        v *= 0.45 + 0.55 * Math.sin(Math.PI * k);
      }
      const now = b.vx * nx + b.vy * ny;
      if (now < v) {
        b.vx += nx * (v - now);
        b.vy += ny * (v - now);
      }
      this.events.push({ type: 'kick', id: c.id, kind: d.kick.kind, x: px, y: py });
    } else if (d.switchAt !== undefined && hit > d.switchAt && this.time > c.cooldown) {
      c.cooldown = this.time + 0.12;
      this.events.push({ type: 'switch', id: c.id, ball: b.id, speed: hit, dir: 1 });
    }
  }

  private hitFlipper(b: Ball, f: Flipper) {
    const { x, y, length, baseR } = f.def;
    const reach = length + baseR + BALL_R + 4;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy > reach * reach || b.z > 40) return;
    const pen = BALL_R - f.distance(b.x, b.y, this.fn);
    if (pen <= 0) return;
    const { nx, ny } = this.fn;
    const rx = b.x - nx * BALL_R - x;
    const ry = b.y - ny * BALL_R - y;
    const arm = rx * ny - ry * nx;
    // The ball pushes back on the bat. A bat pressed against its stop can't give way.
    const inv = f.blocked(-arm) ? 0 : (arm * arm) / f.inertia;
    const rubber = MATERIALS.flipper;
    const mat = f.sinceStop < LIVE_CATCH && f.lift > 0.9 ? { ...rubber, e: 0.14 } : rubber;
    const before = b.vx * nx + b.vy * ny;
    const hit = this.contact(b, nx, ny, 0, pen, mat, -f.omega * ry, f.omega * rx, 0, inv);
    if (hit > 0 && inv > 0) {
      const j = (b.vx * nx + b.vy * ny - before) * BALL_M;
      f.omega -= (arm * j) / f.inertia;
    }
  }

  /**
   * Resolve one contact: push the ball out, apply the rebound along the normal, then
   * friction at the contact patch, which is what turns sliding into spin and spin into motion.
   * Returns the impact speed.
   */
  private contact(
    b: Ball, nx: number, ny: number, nz: number, pen: number,
    mat: { e: number; falloff: number; mu: number; sound: string },
    sx: number, sy: number, sz: number, invOther = 0,
  ): number {
    b.x += nx * pen;
    b.y += ny * pen;
    b.z += nz * pen;
    const vn = (b.vx - sx) * nx + (b.vy - sy) * ny + (b.vz - sz) * nz;
    if (vn >= 0) return 0;
    const hit = -vn;
    const e = hit < 35 ? 0 : mat.e / (1 + mat.falloff * (hit / 1000));
    const jn = ((1 + e) * hit) / (INV_M + invOther);
    b.vx += nx * jn * INV_M;
    b.vy += ny * jn * INV_M;
    b.vz += nz * jn * INV_M;
    // Slip velocity at the contact patch: v + w x (-R n).
    const rx = -nx * BALL_R;
    const ry = -ny * BALL_R;
    const rz = -nz * BALL_R;
    let ux = b.vx - sx + b.wy * rz - b.wz * ry;
    let uy = b.vy - sy + b.wz * rx - b.wx * rz;
    let uz = b.vz - sz + b.wx * ry - b.wy * rx;
    const un = ux * nx + uy * ny + uz * nz;
    ux -= un * nx;
    uy -= un * ny;
    uz -= un * nz;
    const u = Math.hypot(ux, uy, uz);
    if (u > 1e-6) {
      const j = Math.min(mat.mu * jn, u / (INV_M * 3.5));
      const fx = (-ux / u) * j;
      const fy = (-uy / u) * j;
      const fz = (-uz / u) * j;
      b.vx += fx * INV_M;
      b.vy += fy * INV_M;
      b.vz += fz * INV_M;
      b.wx += (ry * fz - rz * fy) * INV_I;
      b.wy += (rz * fx - rx * fz) * INV_I;
      b.wz += (rx * fy - ry * fx) * INV_I;
    }
    if (hit > 70) {
      this.events.push({ type: 'impact', sound: mat.sound as 'rubber', speed: hit, x: b.x, y: b.y, z: b.z, ball: b.id });
      if (this.recordContacts) {
        this.contacts.push({ x: b.x - nx * BALL_R, y: b.y - ny * BALL_R, z: b.z - nz * BALL_R, nx, ny, nz, t: this.time });
        if (this.contacts.length > 60) this.contacts.shift();
      }
    }
    return hit;
  }

  private roll(b: Ball, dt: number, c: number) {
    const v = Math.hypot(b.vx, b.vy, b.vz);
    if (v < 1e-3) return;
    const k = Math.max(0, 1 - (c * GRAVITY * dt) / v);
    b.vx *= k;
    b.vy *= k;
    b.wx *= k;
    b.wy *= k;
    b.wz *= 1 - 0.6 * dt;
  }

  private collideBalls() {
    const bs = this.balls;
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      if (a.state !== 'free') continue;
      for (let j = i + 1; j < bs.length; j++) {
        const b = bs[j];
        if (b.state !== 'free') continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= 4 * BALL_R * BALL_R || d2 < 1e-9) continue;
        const l = Math.sqrt(d2);
        const nx = dx / l;
        const ny = dy / l;
        const nz = dz / l;
        const pen = (2 * BALL_R - l) / 2;
        a.x -= nx * pen; a.y -= ny * pen; a.z -= nz * pen;
        b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
        if (vn >= 0) continue;
        // Steel on steel barely loses any energy.
        const e = -vn < 30 ? 0 : 0.93;
        const jv = (-(1 + e) * vn) / 2;
        a.vx -= nx * jv; a.vy -= ny * jv; a.vz -= nz * jv;
        b.vx += nx * jv; b.vy += ny * jv; b.vz += nz * jv;
        if (-vn > 60)
          this.events.push({ type: 'impact', sound: 'ball', speed: -vn, x: a.x, y: a.y, z: a.z, ball: a.id });
      }
    }
  }
}

/** Does the path (ox,oy)->(x,y) cross segment ab? Returns +1/-1 for the direction, 0 for no. */
function crosses(ox: number, oy: number, x: number, y: number, a: [number, number], b: [number, number]): number {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const s0 = ex * (oy - a[1]) - ey * (ox - a[0]);
  const s1 = ex * (y - a[1]) - ey * (x - a[0]);
  if (s0 > 0 === s1 > 0) return 0;
  const k = ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey);
  if (k < 0 || k > 1) return 0;
  return s1 > 0 ? 1 : -1;
}

function shapeDistance(d: ColliderDef, x: number, y: number): number {
  if (d.kind === 'post') return Math.max(0, Math.hypot(x - d.c[0], y - d.c[1]) - d.rad);
  if (d.kind === 'arc') {
    // Conservative: distance to the full circle.
    return Math.abs(Math.hypot(x - d.c[0], y - d.c[1]) - d.rad);
  }
  const ex = d.b[0] - d.a[0];
  const ey = d.b[1] - d.a[1];
  const k = Math.min(1, Math.max(0, ((x - d.a[0]) * ex + (y - d.a[1]) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(x - d.a[0] - ex * k, y - d.a[1] - ey * k);
}
