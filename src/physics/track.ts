import { MATERIALS, type Material } from './types';

export type V3 = [number, number, number];

export interface TrackDef {
  id: string;
  /** Path of the track floor. The ball rolls along it under gravity alone. */
  points: V3[];
  /** Half width of the open U-shaped ramp section. */
  halfWidth: number;
  /** Arc length where the ramp starts narrowing towards the wireform. */
  taperFrom: number;
  /** Arc length at which the acrylic ramp ends and the wireform begins (0 = all wire, Infinity = all ramp). */
  wireFrom: number;
  /** Where a ball goes when it rolls off the far end: another track, or nothing (it drops). */
  next?: { track: string; at: number };
  /** Can a ball on the playfield roll in at the start? */
  open: boolean;
  /** Switches along the track, closed by a ball rolling forwards past them. */
  sensors: { id: string; at: number }[];
}

/** Inner radius of a wireform, measured from its axis to the wires. */
export const WIRE_R = 15.5;
const STEP = 3;

/** A smooth 3D path with a cross-section the ball can touch. */
export class Track {
  readonly n: number;
  readonly length: number;
  readonly p: Float64Array;
  readonly t: Float64Array;
  constructor(readonly def: TrackDef) {
    const dense = catmull(def.points, 24);
    const out: V3[] = [dense[0]];
    let acc = 0;
    for (let i = 1; i < dense.length; i++) {
      let a = dense[i - 1];
      const b = dense[i];
      let d = dist(a, b);
      while (acc + d >= STEP) {
        const k = (STEP - acc) / d;
        a = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        out.push(a);
        d = dist(a, b);
        acc = 0;
      }
      acc += d;
    }
    this.n = out.length;
    this.length = (out.length - 1) * STEP;
    this.p = new Float64Array(this.n * 3);
    this.t = new Float64Array(this.n * 3);
    out.forEach((v, i) => this.p.set(v, i * 3));
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(this.n - 1, i + 1);
      const v: V3 = [0, 1, 2].map((k) => this.p[b * 3 + k] - this.p[a * 3 + k]) as V3;
      const l = Math.hypot(...v) || 1;
      this.t.set([v[0] / l, v[1] / l, v[2] / l], i * 3);
    }
  }

  /** Position and unit tangent of the floor line at arc length s. */
  sample(s: number, out: TrackSample): TrackSample {
    const f = Math.min(Math.max(s / STEP, 0), this.n - 1.0001);
    const i = Math.floor(f);
    const k = f - i;
    const { p, t } = this;
    const a = i * 3;
    out.px = p[a] + (p[a + 3] - p[a]) * k;
    out.py = p[a + 1] + (p[a + 4] - p[a + 1]) * k;
    out.pz = p[a + 2] + (p[a + 5] - p[a + 2]) * k;
    let tx = t[a] + (t[a + 3] - t[a]) * k;
    let ty = t[a + 1] + (t[a + 4] - t[a + 1]) * k;
    let tz = t[a + 2] + (t[a + 5] - t[a + 2]) * k;
    const l = Math.hypot(tx, ty, tz) || 1;
    tx /= l;
    ty /= l;
    tz /= l;
    out.tx = tx;
    out.ty = ty;
    out.tz = tz;
    // Floor normal: straight up, made perpendicular to the direction of travel.
    let nx = -tx * tz;
    let ny = -ty * tz;
    let nz = 1 - tz * tz;
    const m = Math.hypot(nx, ny, nz) || 1;
    nx /= m;
    ny /= m;
    nz /= m;
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    // Sideways: tangent x normal.
    out.bx = ty * nz - tz * ny;
    out.by = tz * nx - tx * nz;
    out.bz = tx * ny - ty * nx;
    return out;
  }

  /** Half width of the channel at arc length s. */
  widthAt(s: number): number {
    const { halfWidth, taperFrom, wireFrom } = this.def;
    if (s <= taperFrom) return halfWidth;
    return halfWidth + (WIRE_R - halfWidth) * Math.min(1, (s - taperFrom) / (wireFrom - taperFrom));
  }

  material(s: number): Material {
    return s >= this.def.wireFrom ? MATERIALS.wire : MATERIALS.acrylic;
  }
}

export interface TrackSample {
  px: number; py: number; pz: number;
  tx: number; ty: number; tz: number;
  nx: number; ny: number; nz: number;
  bx: number; by: number; bz: number;
}
export const newSample = (): TrackSample => ({
  px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, nx: 0, ny: 0, nz: 0, bx: 0, by: 0, bz: 0,
});

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Centripetal Catmull-Rom through every control point. */
export function catmull(pts: V3[], per: number): V3[] {
  const ext = (a: V3, b: V3): V3 => [2 * a[0] - b[0], 2 * a[1] - b[1], 2 * a[2] - b[2]];
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[pts.length - 1], pts[pts.length - 2])];
  const out: V3[] = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t0 = 0;
    const t1 = t0 + Math.sqrt(dist(p0, p1));
    const t2 = t1 + Math.sqrt(dist(p1, p2));
    const t3 = t2 + Math.sqrt(dist(p2, p3));
    for (let j = 0; j < per; j++) {
      const t = t1 + ((t2 - t1) * j) / per;
      const v = [0, 1, 2].map((k) => {
        const a1 = ((t1 - t) * p0[k] + (t - t0) * p1[k]) / (t1 - t0);
        const a2 = ((t2 - t) * p1[k] + (t - t1) * p2[k]) / (t2 - t1);
        const a3 = ((t3 - t) * p2[k] + (t - t2) * p3[k]) / (t3 - t2);
        const b1 = ((t2 - t) * a1 + (t - t0) * a2) / (t2 - t0);
        const b2 = ((t3 - t) * a2 + (t - t1) * a3) / (t3 - t1);
        return ((t2 - t) * b1 + (t - t1) * b2) / (t2 - t1);
      });
      out.push(v as V3);
    }
  }
  out.push([...pts[pts.length - 1]]);
  return out;
}
