import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Track } from '../physics/track';
import { newSample } from '../physics/track';

export type P2 = [number, number];
export type P3 = [number, number, number];
type Geo = THREE.BufferGeometry;

/** Collects geometry by material so a whole table draws in a few dozen calls. */
export class Batch {
  private readonly parts = new Map<THREE.Material, Geo[]>();
  add(mat: THREE.Material, ...geos: Geo[]) {
    const l = this.parts.get(mat) ?? [];
    for (const g of geos) {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
      l.push(n);
    }
    this.parts.set(mat, l);
  }
  build(parent: THREE.Object3D, o: { cast?: boolean; receive?: boolean } = {}) {
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(mergeGeometries(list, false)!, mat);
      m.castShadow = o.cast ?? !(mat as THREE.MeshStandardMaterial).transparent;
      m.receiveShadow = o.receive ?? true;
      parent.add(m);
    }
    this.parts.clear();
  }
}

/** Box standing on z0, with texture coordinates in millimetres so windows keep their size. */
export function box(x: number, y: number, z0: number, w: number, d: number, h: number, uvScale = 0): Geo {
  const g = new THREE.BoxGeometry(w, d, h);
  g.translate(x, y, z0 + h / 2);
  if (uvScale) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const nx = Math.abs(n.getX(i));
      const nz = Math.abs(n.getZ(i));
      if (nz > 0.5) uv.setXY(i, 0.002, 0.002);
      else uv.setXY(i, ((nx > 0.5 ? p.getY(i) - y : p.getX(i) - x) + 200) / uvScale, (p.getZ(i) - z0) / uvScale);
    }
  }
  return g;
}
export function cyl(x: number, y: number, z0: number, r0: number, r1: number, h: number, seg = 24, open = false): Geo {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, open);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z0 + h / 2);
  return g;
}
/** Turned part: profile is [radius, z] from bottom to top. */
export function lathe(x: number, y: number, z0: number, profile: P2[], seg = 32): Geo {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z0);
  return g;
}
export function torus(x: number, y: number, z: number, r: number, t: number, seg = 28): Geo {
  const g = new THREE.TorusGeometry(r, t, 8, seg);
  g.translate(x, y, z);
  return g;
}
export function sphere(x: number, y: number, z: number, r: number, seg = 16): Geo {
  const g = new THREE.SphereGeometry(r, seg, Math.ceil(seg / 2));
  g.translate(x, y, z);
  return g;
}

/** Flat plate with rounded edges, cut from an outline and raised to a height. */
export function plate(outline: P2[], z0: number, h: number, bevel = 0.8, holes: P2[][] = []): Geo {
  const s = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const o of holes) s.holes.push(new THREE.Path(o.map(([x, y]) => new THREE.Vector2(x, y))));
  const b = Math.min(bevel, h / 2.2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, h - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, z0 + b);
  return g;
}
/** Outline of a thick line with round ends. */
export function capsule(a: P2, b: P2, r: number, n = 8): P2[] {
  const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const k = t - Math.PI / 2 + (Math.PI * i) / n;
    out.push([b[0] + Math.cos(k) * r, b[1] + Math.sin(k) * r]);
  }
  for (let i = 0; i <= n; i++) {
    const k = t + Math.PI / 2 + (Math.PI * i) / n;
    out.push([a[0] + Math.cos(k) * r, a[1] + Math.sin(k) * r]);
  }
  return out;
}
/** Outline of a band between two radii. */
export function band(c: P2, r0: number, r1: number, a0: number, a1: number, n = 40): P2[] {
  const out: P2[] = [];
  const f = Math.PI / 180;
  for (let i = 0; i <= n; i++) {
    const a = (a0 + ((a1 - a0) * i) / n) * f;
    out.push([c[0] + Math.cos(a) * r1, c[1] + Math.sin(a) * r1]);
  }
  for (let i = n; i >= 0; i--) {
    const a = (a0 + ((a1 - a0) * i) / n) * f;
    out.push([c[0] + Math.cos(a) * r0, c[1] + Math.sin(a) * r0]);
  }
  return out;
}

interface Frame {
  p: P3;
  /** Two axes spanning the cross-section. */
  u: P3;
  v: P3;
}
/** Sweep a closed or open cross-section along a list of frames. */
function sweep(frames: Frame[], section: (i: number) => P2[], closed: boolean): Geo {
  const n = section(0).length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  frames.forEach((f, i) => {
    section(i).forEach(([a, b], j) => {
      pos.push(f.p[0] + f.u[0] * a + f.v[0] * b, f.p[1] + f.u[1] * a + f.v[1] * b, f.p[2] + f.u[2] * a + f.v[2] * b);
      uv.push(i / (frames.length - 1), closed ? j / n : j / (n - 1));
    });
  });
  const m = closed ? n : n - 1;
  for (let i = 0; i < frames.length - 1; i++)
    for (let j = 0; j < m; j++) {
      const a = i * n + j;
      const b = i * n + ((j + 1) % n);
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const circle = (r: number, n: number, ox = 0, oy = 0): P2[] =>
  Array.from({ length: n }, (_, i) => [ox + Math.cos((-i / n) * Math.PI * 2) * r, oy + Math.sin((-i / n) * Math.PI * 2) * r]);

/** Round bar through a list of points. */
export function rod(points: P3[], r: number, seg = 8): Geo {
  const frames: Frame[] = points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const t = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const up = Math.abs(t.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const u = new THREE.Vector3().crossVectors(t, up).normalize();
    const v = new THREE.Vector3().crossVectors(u, t).normalize();
    return { p, u: u.toArray() as P3, v: v.toArray() as P3 };
  });
  const c = circle(r, seg);
  return sweep(frames, () => c, true);
}

function trackFrames(t: Track, s0: number, s1: number, step: number): (Frame & { s: number })[] {
  const out: (Frame & { s: number })[] = [];
  const n = Math.max(2, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    const m = t.sample(s, newSample());
    out.push({ s, p: [m.px, m.py, m.pz], u: [m.bx, m.by, m.bz], v: [m.nx, m.ny, m.nz] });
  }
  return out;
}

/** The clear plastic part of a ramp, plus its metal edge trim. */
export function rampChannel(t: Track, wallH: number): { shell: Geo; trim: Geo[]; floor: Geo } {
  const end = Math.min(t.def.wireFrom, t.length);
  const f = trackFrames(t, 0, end, 6);
  const wall = (i: number) => wallH * Math.min(1, 0.35 + (f[i].s / 60) * 0.65);
  const w = (i: number) => t.widthAt(f[i].s) + 0.8;
  const shell = sweep(f, (i) => [[-w(i), wall(i)], [-w(i), 0], [w(i), 0], [w(i), wall(i)]], false);
  const floor = sweep(f, (i) => [[-w(i) * 0.86, 0.6], [w(i) * 0.86, 0.6]], false);
  const trim = [-1, 1].map((side) => {
    const c = circle(1.1, 6);
    return sweep(f, (i) => c.map(([a, b]) => [a + side * w(i), b + wall(i)] as P2), true);
  });
  return { shell, trim, floor };
}
/** Chrome wireform: running wires plus the hoops that hold them. */
export function wireform(t: Track, r: number, from = t.def.wireFrom, to = t.length): { wires: Geo[]; hoops: Geo[] } {
  const f = trackFrames(t, Math.max(0, from), to, 5);
  const axis = r;
  const wr = 1.7;
  const at = [-128, -52, 14, 166].map((a) => (a * Math.PI) / 180);
  const wires = at.map((a) => {
    const c = circle(wr, 7, Math.cos(a) * (r + wr), axis + Math.sin(a) * (r + wr));
    return sweep(f, () => c, true);
  });
  const hoops: Geo[] = [];
  const step = Math.round(42 / 5);
  for (let i = 1; i < f.length; i += step) {
    const pts: P3[] = [];
    for (let k = 0; k <= 14; k++) {
      const a = ((-194 + (208 * k) / 14) * Math.PI) / 180;
      const cu = Math.cos(a) * (r + wr * 2.4);
      const cv = axis + Math.sin(a) * (r + wr * 2.4);
      const q = f[i];
      pts.push([0, 1, 2].map((n) => q.p[n] + q.u[n] * cu + q.v[n] * cv) as P3);
    }
    hoops.push(rod(pts, 1.2, 6));
  }
  return { wires, hoops };
}
