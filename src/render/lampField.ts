import * as THREE from 'three';
import type { Lamp, LampColor } from '../game/types';

const COLORS: Record<LampColor, [number, number, number]> = {
  gold: [1, 0.4, 0.015], red: [1, 0.035, 0.03], cyan: [0.02, 0.62, 1], green: [0.05, 1, 0.2], white: [1, 0.9, 0.72], violet: [0.5, 0.1, 1],
};
export interface LampQuad {
  id: string;
  x: number;
  y: number;
  /** Half size of the lit patch. */
  r: number;
  /** Soft pool of light rather than a printed insert. */
  pool?: boolean;
}
const MAX = 80;

/** Every light in the playfield, drawn in one call: inserts from a texture, plus soft pools of light. */
export class LampField {
  readonly mesh: THREE.Mesh;
  private readonly ids: string[];
  private readonly level: Float32Array;
  private readonly rgb: THREE.Vector4[];
  private readonly flashes = new Map<string, { t: number; color: LampColor; power: number }>();
  private clock = 0;

  constructor(quads: LampQuad[], lit: THREE.Texture, area: { x0: number; y0: number; w: number; h: number }) {
    if (quads.length > MAX) throw new Error('Too many lamps');
    this.ids = quads.map((q) => q.id);
    this.level = new Float32Array(quads.length);
    this.rgb = Array.from({ length: MAX }, () => new THREE.Vector4());
    const pos: number[] = [];
    const uv: number[] = [];
    const loc: number[] = [];
    const lamp: number[] = [];
    const idx: number[] = [];
    quads.forEach((q, i) => {
      const r = q.pool ? q.r : q.r * 2;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = q.x + a * r;
        const y = q.y + b * r;
        pos.push(x, y, q.pool ? 0.25 : 0.4);
        uv.push((x - area.x0) / area.w, (y - area.y0) / area.h);
        loc.push(a, b);
        lamp.push(i, q.pool ? 1 : 0);
      }
      const n = i * 4;
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('loc', new THREE.Float32BufferAttribute(loc, 2));
    g.setAttribute('lamp', new THREE.Float32BufferAttribute(lamp, 2));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { tex: { value: lit }, lamps: { value: this.rgb } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `
        attribute vec2 loc; attribute vec2 lamp; uniform vec4 lamps[${MAX}];
        varying vec2 vUv; varying vec2 vLoc; varying vec3 vCol; varying float vPool;
        void main() {
          vUv = uv; vLoc = loc; vPool = lamp.y; vCol = lamps[int(lamp.x + 0.5)].rgb;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tex; varying vec2 vUv; varying vec2 vLoc; varying vec3 vCol; varying float vPool;
        void main() {
          vec3 c;
          float cover = 0.0;
          if (vPool > 0.5) {
            float d = max(0.0, 1.0 - dot(vLoc, vLoc));
            c = vCol * vec3(1.0, 0.78, 0.7) * d * d * 0.07;
          } else {
            vec2 q = texture2D(tex, vUv).rb;
            float t = q.x;
            cover = smoothstep(0.4, 0.8, q.y) * clamp(max(vCol.r, max(vCol.g, vCol.b)) * 0.75, 0.0, 1.0);
            float edge = 1.0 - smoothstep(0.86, 1.0, max(abs(vLoc.x), abs(vLoc.y)));
            c = (vCol * t + vec3(1.0) * pow(t, 6.0) * 0.05 * max(vCol.r, max(vCol.g, vCol.b))) * edge;
          }
          gl_FragColor = vec4(c, cover);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.renderOrder = 2;
    this.mesh.layers.set(1);
  }

  flash(id: string, color: LampColor, power = 2) {
    this.flashes.set(id, { t: 0.22, color, power });
  }

  update(lamps: Map<string, Lamp>, dt: number, reduceFlashing: boolean) {
    this.clock += dt;
    const t = this.clock;
    const fast = reduceFlashing ? 2.4 : 6;
    const blink = reduceFlashing ? 1.2 : 2.6;
    this.ids.forEach((id, i) => {
      const l = lamps.get(id);
      let want = 0;
      let color: LampColor = l?.color ?? 'gold';
      if (l)
        switch (l.mode) {
          case 'on': want = 1; break;
          case 'blink': want = Math.sin(t * blink * Math.PI * 2) > -0.1 ? 1.15 : 0.04; break;
          case 'fast': want = Math.sin(t * fast * Math.PI * 2) > 0 ? 1.4 : 0.05; break;
          case 'pulse': want = 0.24 + 0.2 * Math.sin(t * 3); break;
        }
      const f = this.flashes.get(id);
      if (f) {
        f.t -= dt;
        if (f.t <= 0) this.flashes.delete(id);
        else {
          want = Math.max(want, f.power);
          color = f.color;
        }
      }
      // Bulbs warm up fast and fade slowly.
      const k = want > this.level[i] ? 26 : 11;
      this.level[i] += (want - this.level[i]) * Math.min(1, dt * k);
      const c = COLORS[color];
      const p = this.level[i] * 2.3;
      this.rgb[i].set(c[0] * p, c[1] * p, c[2] * p, 0);
    });
  }
}
