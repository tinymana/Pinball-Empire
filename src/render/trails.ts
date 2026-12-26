import * as THREE from 'three';
import type { World } from '../physics/world';

const LEN = 14;

/** The streak of light behind a fast ball, so the eye can follow it on a small screen. */
export class Trails {
  readonly mesh: THREE.Mesh;
  private readonly hist: { x: number; y: number; z: number }[][];
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  enabled = true;

  constructor(private readonly n: number) {
    this.hist = Array.from({ length: n }, () => []);
    this.pos = new Float32Array(n * LEN * 2 * 3);
    this.col = new Float32Array(n * LEN * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let b = 0; b < n; b++)
      for (let i = 0; i < LEN - 1; i++) {
        const a = (b * LEN + i) * 2;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(1);
    this.mesh.renderOrder = 3;
  }

  update(world: World | null, dt: number) {
    if (!world || dt === 0) return;
    for (let b = 0; b < this.n; b++) {
      const ball = world.balls[b];
      const h = this.hist[b];
      if (ball.state !== 'free' || !this.enabled) h.length = 0;
      else h.unshift({ x: ball.x, y: ball.y, z: ball.z });
      if (h.length > LEN) h.length = LEN;
      const speed = ball.speed / 1000;
      const power = Math.max(0, Math.min(1, (speed - 0.7) / 2.4)) * 0.55;
      for (let i = 0; i < LEN; i++) {
        const o = (b * LEN + i) * 6;
        const p = h[Math.min(i, h.length - 1)];
        if (!p) {
          this.pos.fill(0, o, o + 6);
          this.col.fill(0, o, o + 6);
          continue;
        }
        const q = h[Math.min(i + 1, h.length - 1)];
        const r = h[Math.max(0, Math.min(i - 1, h.length - 1))];
        let nx = -(r.y - q.y);
        let ny = r.x - q.x;
        const l = Math.hypot(nx, ny) || 1;
        const w = 11 * (1 - i / LEN);
        nx = (nx / l) * w;
        ny = (ny / l) * w;
        this.pos.set([p.x + nx, p.y + ny, p.z - 4, p.x - nx, p.y - ny, p.z - 4], o);
        const a = power * (1 - i / (LEN - 1)) ** 1.5;
        this.col.set([a * 0.25, a * 0.95, a * 1.15, a * 0.25, a * 0.95, a * 1.15], o);
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
