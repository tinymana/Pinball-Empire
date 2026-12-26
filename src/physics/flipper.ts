/** A solenoid-driven flipper bat: a rigid tapered body turning about a pivot. */
export interface FlipperDef {
  side: 'left' | 'right';
  x: number;
  y: number;
  /** Pivot to tip centre. */
  length: number;
  baseR: number;
  tipR: number;
  /** Angles in degrees, measured anticlockwise from +x. */
  rest: number;
  up: number;
}

/** Moment of inertia of the bat, link and plunger seen at the pivot (kg mm^2). */
const INERTIA = 600;
/** Coil torque at full strength (kg mm^2/s^2). */
const COIL = 9.5e6;
/** Back-EMF: the faster the coil's plunger moves the less it pulls, so the bat reaches a top speed (rad/s). */
const TOP_SPEED = 63;
/** Once the end-of-stroke switch opens, only the weaker hold winding is powered. */
const HOLD = 0.2;
const SPRING = 0.8e6;
/** The coil current takes a few milliseconds to build. */
const COIL_RISE = 0.002;
/** For a moment after the bat hits its stop the linkage is still settling and soaks up energy: the live catch window. */
export const LIVE_CATCH = 0.014;

export class Flipper {
  readonly rest: number;
  readonly up: number;
  readonly dir: 1 | -1;
  angle: number;
  omega = 0;
  pressed = false;
  enabled = true;
  /** 0.6 weak to 1.3 strong. Lets later builds model tired coils. */
  strength = 1;
  readonly inertia = INERTIA;
  private current = 0;
  /** Seconds since the bat last arrived at its up stop. */
  sinceStop = 1;
  /** Speed (rad/s) and direction of a stop hit this step, for sound. */
  stopHit: { up: boolean; speed: number } | null = null;

  constructor(readonly def: FlipperDef) {
    this.rest = (def.rest * Math.PI) / 180;
    this.up = (def.up * Math.PI) / 180;
    this.dir = this.up > this.rest ? 1 : -1;
    this.angle = this.rest;
  }

  get active() {
    return this.pressed && this.enabled;
  }
  /** 0 at rest, 1 fully up. */
  get lift() {
    return (this.angle - this.rest) / (this.up - this.rest);
  }

  step(dt: number) {
    this.stopHit = null;
    this.sinceStop += dt;
    const target = this.active ? 1 : 0;
    this.current += (target - this.current) * Math.min(1, dt / COIL_RISE);
    const lift = this.lift;
    const emf = 1 - Math.max(0, this.dir * this.omega) / (TOP_SPEED * this.strength);
    const coil = COIL * this.strength * this.current * (lift > 0.94 ? HOLD : emf);
    const torque = coil - SPRING * (0.8 + 0.2 * lift);
    this.omega += ((this.dir * torque) / this.inertia) * dt;
    this.angle += this.omega * dt;
    const past = this.dir * (this.angle - this.up);
    const under = this.dir * (this.angle - this.rest);
    if (past >= 0) {
      const v = this.dir * this.omega;
      this.angle = this.up;
      if (v > 4) {
        this.stopHit = { up: true, speed: v };
        this.sinceStop = 0;
      }
      this.omega = v > 4 ? -this.dir * v * 0.06 : Math.min(0, v) * this.dir;
    } else if (under <= 0) {
      const v = -this.dir * this.omega;
      this.angle = this.rest;
      if (v > 4) this.stopHit = { up: false, speed: v };
      this.omega = v > 4 ? this.dir * v * 0.12 : Math.max(0, -v) * this.dir;
    }
  }

  /** Is the bat resting on the stop that a push in rotation direction `sign` would press it into? */
  blocked(sign: number) {
    if (this.dir * sign > 0) return this.dir * (this.angle - this.up) >= -1e-6;
    return this.dir * (this.angle - this.rest) <= 1e-6;
  }

  /** Closest surface to a point: writes the outward normal and returns the signed distance. */
  distance(px: number, py: number, out: { nx: number; ny: number }): number {
    const { x, y, length: h, baseR: r1, tipR: r2 } = this.def;
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const dx = px - x;
    const dy = py - y;
    const along = dx * c + dy * s;
    const lat = -dx * s + dy * c;
    const side = lat < 0 ? -1 : 1;
    const q = Math.abs(lat);
    const b = (r1 - r2) / h;
    const a = Math.sqrt(1 - b * b);
    const k = -b * q + a * along;
    let nl: number;
    let na: number;
    let d: number;
    if (k < 0) {
      const l = Math.hypot(q, along) || 1e-9;
      nl = q / l;
      na = along / l;
      d = l - r1;
    } else if (k > a * h) {
      const v = along - h;
      const l = Math.hypot(q, v) || 1e-9;
      nl = q / l;
      na = v / l;
      d = l - r2;
    } else {
      nl = a;
      na = b;
      d = q * a + along * b - r1;
    }
    nl *= side;
    out.nx = na * c - nl * s;
    out.ny = na * s + nl * c;
    return d;
  }
}
