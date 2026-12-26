import * as THREE from 'three';
import type { Game } from '../game/game';
import type { Stage } from './stage';

/** Developer overlay (F2 or ?debug): collision shapes, velocities, contacts, timings and switch events. */
export class DebugView {
  private readonly group = new THREE.Group();
  private readonly box = document.createElement('pre');
  private game: Game | null = null;
  private vectors: THREE.LineSegments;
  private log: string[] = [];
  private fps = 60;

  constructor(private readonly stage: Stage, root: HTMLElement) {
    this.box.className = 'debug';
    root.append(this.box);
    this.vectors = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffff00, depthTest: false }));
    this.vectors.frustumCulled = false;
    this.group.rotation.x = stage.tilt;
    this.group.renderOrder = 10;
    this.group.traverse((o) => o.layers.set(1));
    stage.scene.add(this.group);
  }
  attach(g: Game) {
    this.game = g;
    g.world.recordContacts = true;
    this.group.clear();
    const p: number[] = [];
    const line = (a: number[], b: number[], z: number) => p.push(a[0], a[1], z, b[0], b[1], z);
    const arc = (c: [number, number], r: number, from: number, to: number) => {
      const n = 28;
      for (let i = 0; i < n; i++) {
        const q = (k: number) => ((from + ((to - from) * k) / n) * Math.PI) / 180;
        line([c[0] + Math.cos(q(i)) * r, c[1] + Math.sin(q(i)) * r], [c[0] + Math.cos(q(i + 1)) * r, c[1] + Math.sin(q(i + 1)) * r], 30);
      }
    };
    for (const c of g.world.colliders) {
      const d = c.def;
      if (d.kind === 'seg') line(d.a, d.b, 30);
      else if (d.kind === 'arc') arc(d.c, d.rad, d.from, d.to);
      else arc(d.c, d.rad, 0, 360);
    }
    for (const t of g.world.tracks.values()) for (let i = 0; i + 1 < t.n; i++) p.push(...t.p.slice(i * 3, i * 3 + 6));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    this.group.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x35ff7a, depthTest: false })), this.vectors);
    this.group.traverse((o) => o.layers.set(1));
  }
  update(raw: number) {
    const g = this.game;
    if (!g) return;
    if (raw > 0) this.fps += (1 / raw - this.fps) * 0.06;
    for (const e of g.physical) if (e.type === 'switch' || e.type === 'kick' || e.type === 'capture' || e.type === 'spin') this.log.unshift(`${g.world.time.toFixed(2)} ${e.type} ${e.id}`);
    this.log.length = Math.min(this.log.length, 9);
    const v: number[] = [];
    const lines: string[] = [];
    for (const b of g.world.balls) {
      if (b.state === 'out') continue;
      v.push(b.x, b.y, b.z, b.x + b.vx * 0.06, b.y + b.vy * 0.06, b.z + b.vz * 0.06);
      lines.push(`ball ${b.id} ${b.state} ${(b.speed / 1000).toFixed(2)} m/s  spin ${Math.hypot(b.wx, b.wy, b.wz).toFixed(0)} rad/s  ${b.track ? `${b.track.def.id} ${b.s.toFixed(0)}` : `${b.x.toFixed(0)},${b.y.toFixed(0)},${b.z.toFixed(0)}`}`);
    }
    for (const c of g.world.contacts) if (g.world.time - c.t < 0.4) v.push(c.x, c.y, c.z, c.x + c.nx * 26, c.y + c.ny * 26, c.z + c.nz * 26);
    this.vectors.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.box.textContent = `${this.fps.toFixed(0)} fps  ${this.stage.quality}  ${this.stage.drawCalls} calls  physics 2000 Hz\n${lines.join('\n')}\n${this.log.join('\n')}`;
  }
  dispose() {
    this.stage.scene.remove(this.group);
    this.box.remove();
    if (this.game) this.game.world.recordContacts = false;
  }
}
