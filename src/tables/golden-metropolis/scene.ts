import * as THREE from 'three';
import type { Game } from '../../game/game';
import type { LampColor } from '../../game/types';
import { Batch, band, box, capsule, cyl, lathe, plate, rampChannel, rod, sphere, torus, wireform, type P2, type P3 } from '../../render/geo';
import { LampField, type LampQuad } from '../../render/lampField';
import type { TableScene } from '../../render/stage';
import { texture, type Materials } from '../../render/materials';
import { WIRE_R } from '../../physics/track';
import { ART, INSERTS, drawLit, drawPlayfield, drawRoughness } from './art';
import { BRIDGE, BUMP, DROPS, FIELD, FLIPPERS, HOLES, LAYOUT, PLUNGER, POPS, POP_R, POWER, SHOOTER_ARC, SLING } from './layout';
import type { MetropolisMechanisms } from './mechanisms';

export interface SceneAssets {
  backglass: THREE.Texture;
  logo: THREE.Texture;
  dmd: THREE.Texture;
  studio: THREE.Texture;
}

const POOLS: LampQuad[] = [
  { id: 'gi-slingL', x: -122, y: 270, r: 120, pool: true },
  { id: 'gi-slingR', x: 122, y: 270, r: 120, pool: true },
  { id: 'gi-shotsL', x: -110, y: 660, r: 130, pool: true },
  { id: 'gi-shotsR', x: 110, y: 660, r: 130, pool: true },
  { id: 'gi-top', x: 0, y: 960, r: 130, pool: true },
  { id: 'gi-sideL', x: -210, y: 520, r: 90, pool: true },
  { id: 'gi-sideR', x: 210, y: 520, r: 90, pool: true },
  { id: 'gi-bank', x: 0, y: 700, r: 80, pool: true },
  ...POPS.map((p) => ({ id: p.id, x: p.x, y: p.y, r: 75, pool: true })),
];
const GI_COLOR: Record<string, LampColor> = { 'gi-sideL': 'cyan', 'gi-sideR': 'cyan', 'gi-top': 'red' };

export function buildScene(game: Game, mechs: MetropolisMechanisms, mat: Materials, assets: SceneAssets, detail: { texture: number }): TableScene {
  const root = new THREE.Group();
  const b = new Batch();
  const world = game.world;

  // ------------------------------------------------------------ playfield
  const art = texture(drawPlayfield(detail.texture));
  art.wrapS = art.wrapT = THREE.ClampToEdgeWrapping;
  const rough = texture(drawRoughness(512), false);
  rough.repeat.set(2, 4);
  const pfGeo = new THREE.PlaneGeometry(ART.w + 14, ART.h + 22);
  pfGeo.translate(ART.x0 + ART.w / 2, ART.y0 + ART.h / 2, 0);
  {
    const p = pfGeo.attributes.position;
    const uv = pfGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - ART.x0) / ART.w, (p.getY(i) - ART.y0) / ART.h);
  }
  const pfMat = new THREE.MeshStandardMaterial({ map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: 0.34, metalness: 0.12, roughness: 0.9, roughnessMap: rough });
  const playfield = new THREE.Mesh(pfGeo, pfMat);
  playfield.receiveShadow = true;
  root.add(playfield);

  const lit = texture(drawLit(Math.min(1024, detail.texture)));
  const lamps = new LampField([...POOLS, ...INSERTS.map((i) => ({ id: i.id, x: i.x, y: i.y, r: i.r }))], lit, ART);
  root.add(lamps.mesh);
  for (const p of POOLS) if (p.id.startsWith('gi')) game.lamp(p.id, 'on', GI_COLOR[p.id] ?? 'gold');

  // Holes stay black whatever light falls round them
  const pit = new THREE.MeshBasicMaterial({ color: 0x010102, transparent: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  for (const q of HOLES) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(q.r, 40), pit);
    disc.position.set(q.x, q.y, 0.5);
    disc.renderOrder = 3;
    root.add(disc);
    b.add(mat.gold, torus(q.x, q.y, 0.6, q.r + 1.4, 1.5, 40));
  }

  // ------------------------------------------------------------ cabinet and outer walls
  const X0 = -252;
  const X1 = 292;
  const Y1 = 1052;
  const arch: P2[] = [];
  for (let i = 0; i <= 44; i++) {
    const a = ((180 - (130 * i) / 44) * Math.PI) / 180;
    arch.push([Math.cos(a) * 233, FIELD.archY + Math.sin(a) * 233]);
  }
  const sh = SHOOTER_ARC;
  for (let i = 1; i <= 16; i++) {
    const a = ((50 - (50 * i) / 16) * Math.PI) / 180;
    arch.push([sh.c[0] + Math.cos(a) * sh.rad, sh.c[1] + Math.sin(a) * sh.rad]);
  }
  b.add(mat.navy, plate([[X0, FIELD.archY], ...arch, [X1, sh.c[1]], [X1, Y1], [X0, Y1]], 0, 34, 0.6));
  const rim = arch.map(([x, y]): P3 => [x, y, 34.6]);
  b.add(mat.gold, rod([[-233, 115, 34.6], [-233, 370, 34.6]], 1.5), rod(rim, 1.6), rod([[-233, 505, 34.6], ...rim.slice(0, 1)], 1.6));
  b.add(mat.gold, rod([[laneRight(), 60, 34.6], [laneRight(), sh.c[1], 34.6]], 1.6));
  b.add(mat.navy, box((X0 - 233) / 2, 440, 0, 19, 740, 34), box((X1 + laneRight()) / 2, 375, 0, X1 - laneRight(), 640, 34));
  // Chrome ball guide on the inside of the arch
  b.add(mat.chrome, plate(band([0, FIELD.archY], 232, 234.5, 50, 180), 0, 24, 0.3), plate(band(sh.c, sh.rad - 1.5, sh.rad + 1, 0, 50, 18), 0, 24, 0.3));
  b.add(mat.chrome, plate(capsule([233.5, 60], [233.5, 766], 1.5), 0, 26, 0.4));
  // Side bumpers above the outlanes
  for (const m of [-1, 1]) {
    const tri = BUMP.map(([x, y]): P2 => [x * -m, y]);
    b.add(mat.gold, plate(tri, 0, 25, 0.8));
    b.add(mat.enamel, plate(shrink(tri, 0.72), 25, 2, 0.5));
    b.add(mat.cyanGlow, rod(tri.map(([x, y]): P3 => [x, y, 27]), 0.9, 6));
  }

  // Cabinet body, seen from outside the glass
  const body = new Batch();
  body.add(mat.navy, box(X0 - 9, 510, -330, 18, 1100, 392), box(X1 + 9, 510, -330, 18, 1100, 392), box(20, -46, -330, 562, 18, 374), box(20, 1070, -330, 562, 18, 392));
  body.add(mat.rail, box(X0 - 7, 510, 62, 26, 1100, 9), box(X1 + 7, 510, 62, 26, 1100, 9));
  body.add(mat.rail, plate([[X0 - 22, -62], [X1 + 22, -62], [X1 + 22, -18], [X0 - 22, -18]], 56, 15, 4));
  body.add(mat.gold, box(20, -56, -60, 520, 3, 5), box(20, -56, -300, 520, 3, 5));
  for (const x of [X0 + 16, X1 - 16]) body.add(mat.gold, box(x, -56, -300, 5, 3, 240));
  body.add(mat.steel, box(20, -57, -230, 130, 5, 150));
  body.add(mat.enamel, box(20, -60, -222, 118, 3, 134));
  for (const x of [-14, 54]) body.add(mat.redGlow, box(x, -62, -140, 20, 2, 26));
  // Flipper buttons
  for (const [x, s] of [[X0 - 20, -1], [X1 + 20, 1]] as const) {
    const g = new THREE.CylinderGeometry(12, 12, 6, 24);
    g.rotateZ(Math.PI / 2);
    g.translate(x + s * 2, 48, 14);
    body.add(mat.redRubber, g);
  }
  for (const [x, y] of [[X0 - 4, -40], [X1 + 4, -40], [X0 - 4, 1060], [X1 + 4, 1060]]) body.add(mat.chrome, cyl(x, y, -900, 9, 20, 860, 4));
  body.build(root);

  // Backbox: the supplied artwork behind glass, and the score display
  const back = new THREE.Group();
  back.position.set(20, 1088, 70);
  back.rotation.x = -(LAYOUT.slope * Math.PI) / 180;
  root.add(back);
  const bb = new Batch();
  bb.add(mat.navy, box(0, 44, 0, 640, 88, 560));
  for (const [x, z, w, h] of [[0, 536, 640, 22], [0, 0, 640, 18], [0, 150, 640, 12], [-313, 0, 14, 556], [313, 0, 14, 556]]) bb.add(mat.gold, box(x, -4, z, w, 10, h));
  bb.build(back);
  const glassGeo = new THREE.PlaneGeometry(608, 372);
  glassGeo.rotateX(Math.PI / 2);
  const cover = assets.backglass;
  cover.repeat.set((608 / 372) / (1672 / 941), 1);
  cover.offset.set((1 - cover.repeat.x) / 2, 0);
  const glass = new THREE.Mesh(glassGeo, new THREE.MeshBasicMaterial({ map: cover }));
  glass.position.set(0, -1.5, 349);
  back.add(glass);
  const dmdGeo = new THREE.PlaneGeometry(520, 130);
  dmdGeo.rotateX(Math.PI / 2);
  const dmd = new THREE.Mesh(dmdGeo, new THREE.MeshBasicMaterial({ map: assets.dmd }));
  dmd.position.set(0, -1.5, 84);
  back.add(dmd);

  // ------------------------------------------------------------ metal guides, straight from the physics layout
  for (const c of LAYOUT.colliders) {
    if (c.id) continue;
    if (c.kind === 'seg') {
      const outer = Math.abs(c.a[0]) > 231 || Math.abs(c.b[0]) > 231;
      if (outer || c.mat === 'wood') continue;
      const lane = c.r === 3;
      const m = c.mat === 'plastic' || c.mat === 'pad' ? mat.gold : c.mat === 'rubber' ? (lane ? mat.gold : null) : mat.chrome;
      if (!m) continue;
      b.add(m, plate(capsule(c.a, c.b, c.r ?? 1.5), 0, lane ? 20 : 24, 0.4));
      if (lane) b.add(mat.redGlow, plate(capsule(c.a, c.b, 1.4), 20, 1.6, 0.3));
    } else if (c.kind === 'arc' && c.rad < 200) b.add(mat.chrome, plate(band(c.c, c.rad - 1.5, c.rad + 1.5, c.from, c.to), 0, 24, 0.4));
    else if (c.kind === 'post') {
      const [x, y] = c.c;
      b.add(mat.redRubber, torus(x, y, 13, c.rad - 2, 2.4, 18), torus(x, y, 18.5, c.rad - 2, 2.4, 18));
      b.add(mat.gold, cyl(x, y, 0, Math.max(1.8, c.rad - 1.4), Math.max(1.6, c.rad - 1.8), 25, 14), sphere(x, y, 26, Math.max(2.4, c.rad * 0.66), 12));
    }
  }
  // Skill post and one-way gate
  b.add(mat.chrome, rod([[236, 772, 26], [210, 800, 26]], 1.2), rod([[212, 798, 26], [212, 798, 8]], 1.2));
  const skillPost = new THREE.Group();
  {
    const s = new Batch();
    s.add(mat.redRubber, plate(capsule([-107, 951], [-128, 984], 3), 0, 22, 1));
    s.add(mat.gold, plate(capsule([-107, 951], [-128, 984], 1.6), 22, 3, 0.6));
    s.build(skillPost);
    root.add(skillPost);
  }

  // ------------------------------------------------------------ slingshots
  for (const m of [-1, 1]) {
    const f = ([x, y]: P2): P2 => [x * -m, y];
    const tri = [f(SLING.a), f(SLING.b), f(SLING.c)];
    const loop: P3[] = [];
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3;
    const cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
    for (let i = 0; i <= 3; i++) {
      const [x, y] = tri[i % 3];
      const d = Math.hypot(x - cx, y - cy);
      loop.push([x + ((x - cx) / d) * 4.5, y + ((y - cy) / d) * 4.5, 14]);
    }
    b.add(mat.redRubber, rod(loop, 2.6));
    const big = grow(tri, 5);
    b.add(mat.crimson, plate(big, 27, 3, 0.8));
    b.add(mat.gold, rod([...big, big[0]].map(([x, y]): P3 => [x, y, 30]), 1.2, 6));
    // Art Deco fan on the plastic
    const o = tri[1];
    for (let i = 1; i < 6; i++) {
      const k = i / 6;
      const e: P2 = [tri[0][0] + (tri[2][0] - tri[0][0]) * k, tri[0][1] + (tri[2][1] - tri[0][1]) * k];
      const s: P2 = [o[0] + (e[0] - o[0]) * 0.18, o[1] + (e[1] - o[1]) * 0.18];
      b.add(mat.gold, rod([[s[0], s[1], 30.4], [e[0], e[1], 30.4]], 1.3, 5));
    }
    b.add(mat.warmGlow, cyl(cx, cy, 1, 5, 5, 20, 12));
  }

  // ------------------------------------------------------------ the city
  const U = 26;
  const tower = (x: number, y: number, w: number, d: number, h: number, spire = 0) => {
    b.add(mat.brass, box(x, y, 0, w + 3, d + 3, 5));
    b.add(mat.tower, box(x, y, 5, w, d, h * 0.62, U), box(x, y, 5 + h * 0.62, w * 0.76, d * 0.76, h * 0.24, U), box(x, y, 5 + h * 0.86, w * 0.5, d * 0.5, h * 0.14, U));
    b.add(mat.gold, box(x, y, 4 + h * 0.62, w + 1.6, d + 1.6, 1.8), box(x, y, 4 + h * 0.86, w * 0.76 + 1.4, d * 0.76 + 1.4, 1.6), box(x, y, 5 + h, w * 0.5 + 1.4, d * 0.5 + 1.4, 1.6));
    for (const a of [-1, 1]) for (const e of [-1, 1]) b.add(mat.gold, box(x + (a * w) / 2, y + (e * d) / 2, 5, 1.8, 1.8, h * 0.66));
    if (spire) b.add(mat.gold, cyl(x, y, 6 + h, 2.6, 0.4, spire, 8));
  };
  for (const m of [-1, 1]) {
    tower(m * 53, 690, 26, 22, 58, 16);
    tower(m * 52, 722, 28, 26, 78, 22);
    tower(m * 58, 754, 24, 22, 52, 10);
    tower(m * 163, 676, 24, 20, 40, 8);
    tower(m * 160, 703, 30, 22, 26);
    tower(m * 178, 712, 14, 14, 44, 8);
    // Skyline standing on the corners outside the arch
    const cx = m < 0 ? -1 : 1;
    const ex = cx > 0 ? 34 : 0;
    for (const [x, y, w, h, s] of [[232, 1030, 26, 88, 26], [206, 1036, 20, 62, 14], [237, 1002, 18, 58, 12], [176, 1040, 18, 46, 8], [150, 1042, 14, 30, 0]])
      { const px = cx * x + ex; b.add(mat.brass, box(px, y, 34, w + 3, 20, 3)); b.add(mat.tower, box(px, y, 36, w, 17, h * 0.7, U), box(px, y, 36 + h * 0.7, w * 0.62, 12, h * 0.3, U)); b.add(mat.gold, box(px, y, 35 + h * 0.7, w + 1.6, 18.5, 1.8), box(px, y, 36 + h, w * 0.62 + 1.4, 13, 1.6)); if (s) b.add(mat.gold, cyl(px, y, 37 + h, 2.4, 0.4, s, 8)); }
  }
  // Central Bank tower, built over the vault
  for (const m of [-1, 1]) {
    b.add(mat.tower, box(m * 40, 756, 0, 14, 40, 78, U));
    b.add(mat.gold, box(m * 32.5, 737, 0, 2.4, 2.4, 52), box(m * 47, 737, 0, 2.4, 2.4, 82));
  }
  const vaultArch: P3[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (Math.PI * i) / 14;
    vaultArch.push([Math.cos(a) * 31, 737, 28 + Math.sin(a) * 20]);
  }
  b.add(mat.gold, rod(vaultArch, 1.8));
  b.add(mat.tower, box(0, 760, 50, 90, 38, 32, U), box(0, 762, 82, 60, 30, 16, U));
  b.add(mat.gold, box(0, 760, 81, 93, 41, 2.2), box(0, 762, 97, 63, 33, 2.2), box(0, 760, 49, 93, 41, 2));
  b.add(mat.tower, box(-12, 764, 98, 26, 20, 20, U));
  b.add(mat.gold, plate([[2, 758], [28, 758], [28, 778], [2, 778]], 102, 3, 0.8), cyl(5, 761, 98, 1.6, 1.6, 6, 8), cyl(25, 761, 98, 1.6, 1.6, 6, 8), cyl(25, 775, 98, 1.6, 1.6, 6, 8));
  b.add(mat.gold, box(-12, 764, 118, 29, 23, 2), cyl(-12, 764, 120, 5, 0.5, 42, 10), sphere(-12, 764, 126, 4));
  b.add(mat.warmGlow, box(0, 774, 1, 56, 1.5, 44));
  // Vault cradles
  for (const x of [-24, 24]) b.add(mat.gold, lathe(x, 734, 47, [[0, 0], [9, 1], [14.6, 6], [15.6, 6], [10, -1], [0, -2]], 20), rod([[x, 742, 47], [x, 736, 47]], 2.4));
  // Bridge pylons and gears
  for (const m of [-1, 1]) {
    b.add(mat.tower, box(m * 38, 676, 0, 9, 16, 46, U));
    b.add(mat.gold, box(m * 38, 676, 46, 11.5, 18.5, 2.4), sphere(m * 38, 676, 52, 3.4));
    const gear = new THREE.CylinderGeometry(9, 9, 3, 12);
    gear.rotateZ(Math.PI / 2);
    gear.translate(m * 32, 676, 16);
    b.add(mat.brass, gear);
  }
  // Elevated railway along the ridge
  b.add(mat.darkGold, plate([[-186, 727], [-186, 733], [-46, 775], [-46, 769]], 27, 3, 0.4));

  // Station canopy over the left scoop
  b.add(mat.gold, plate([[-189, 640], [-136, 640], [-138, 668], [-189, 668]], 34, 2.4, 0.6));
  b.add(mat.warmGlow, box(-162, 655, 6, 44, 1.2, 24));
  b.add(mat.cyanGlow, rod([[-188, 640, 37], [-137, 640, 37]], 1.1, 6));
  for (const x of [-187, -139]) b.add(mat.gold, cyl(x, 642, 0, 1.8, 1.8, 34, 10));

  // ------------------------------------------------------------ ramps and wireforms
  for (const t of world.tracks.values()) {
    if (t.def.wireFrom > 0) {
      const r = rampChannel(t, 34);
      b.add(mat.acrylic, r.shell);
      b.add(mat.acrylicGold, r.floor);
      b.add(mat.gold, ...r.trim);
      const m = t.sample(0, { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, nx: 0, ny: 0, nz: 0, bx: 0, by: 0, bz: 0 });
      b.add(mat.steel, plate([[m.px - 27, m.py - 7], [m.px + 27, m.py - 7], [m.px + 27, m.py + 8], [m.px - 27, m.py + 8]], 0, 0.5, 0));
    }
    const w = wireform(t, WIRE_R, Math.max(0, t.def.wireFrom - 4), t.def.next ? t.length - 14 : t.length);
    b.add(mat.chrome, ...w.wires, ...w.hoops);
  }
  for (const m of [-1, 1])
    for (const [x, y, z, tx, ty] of [[190, 700, 60, 184, 696], [190, 562, 46, 209, 570], [207, 440, 36, 186, 452], [195, 336, 22, 176, 372]]) {
      b.add(mat.gold, cyl(m * x, y, 20, 2.2, 2.2, z - 24, 10), rod([[m * x, y, z - 4], [m * tx, ty, z - 3]], 1.6, 6));
    }

  // ------------------------------------------------------------ targets, spinner, plunger, apron
  for (const p of POWER) {
    b.add(mat.redGlow, box(p.x, p.y - 2.4, 5, p.w - 4, 0.6, 18));
    b.add(mat.gold, box(p.x, p.y, 2, p.w, 3.6, 24));
  }
  b.add(mat.gold, box(158, 614, 24, 62, 12, 3));

  const apron = (pts: P2[]) => b.add(mat.enamel, plate(pts, 24, 5, 1));
  apron([[-235, -14], [-52, -14], [-52, 33], [-235, 110]]);
  apron([[52, -14], [234, -14], [234, 110], [52, 33]]);
  apron([[-53, -14], [53, -14], [53, 26], [-53, 26]]);
  b.add(mat.gold, rod([[-233, 109, 29.4], [-52, 33, 29.4], [-52, 27, 29.4], [52, 27, 29.4], [52, 33, 29.4], [233, 109, 29.4]], 1.5));
  b.add(mat.enamel, box(255, 30, 0, 40, 60, 34));
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(118, 60), new THREE.MeshBasicMaterial({ map: assets.logo, transparent: true }));
  logo.position.set(-150, 26, 30.4);
  root.add(logo);
  const card = new THREE.Mesh(new THREE.PlaneGeometry(124, 58), new THREE.MeshBasicMaterial({ map: texture(drawCard(assets.studio.image as CanvasImageSource)), transparent: true }));
  card.position.set(150, 26, 30.4);
  root.add(card);

  // Red beacons from the key art
  const beacon = new THREE.MeshStandardMaterial().copy(mat.lampGlass);
  for (const [x, y, z] of [[-222, 118, 29], [222, 118, 29], [-236, 966, 34], [272, 966, 34]]) {
    b.add(mat.gold, lathe(x, y, z, [[0, 0], [11, 0], [11, 3], [8.6, 4]], 24), lathe(x, y, z + 25, [[8, 0], [8, 3], [5, 5], [5, 8], [0, 9]], 24));
    b.add(beacon, cyl(x, y, z + 4, 7.6, 7.6, 21, 20));
    b.add(mat.warmGlow, cyl(x, y, z + 4, 2.4, 2.4, 19, 10));
  }

  // ------------------------------------------------------------ bumpers
  const pops = POPS.map((p) => {
    const g = new THREE.Group();
    g.position.set(p.x, p.y, 0);
    const s = new Batch();
    const cap = new THREE.MeshStandardMaterial().copy(mat.ruby);
    const glow = new THREE.MeshStandardMaterial().copy(mat.warmGlow);
    s.add(mat.gold, lathe(0, 0, 0, [[0, 0.2], [POP_R + 9, 0.2], [POP_R + 9, 2], [POP_R + 4, 3.5], [POP_R - 1, 4.4], [0, 4.4]], 40));
    s.add(mat.brass, torus(0, 0, 4, POP_R + 5, 1.2, 40));
    s.add(glow, cyl(0, 0, 4, POP_R - 4, POP_R - 5, 30, 28));
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      s.add(mat.gold, cyl(Math.cos(a) * (POP_R - 3.6), Math.sin(a) * (POP_R - 3.6), 4, 1, 1, 30, 5));
    }
    const jewel = new THREE.CylinderGeometry(17, 33, 9, 12, 2);
    jewel.rotateX(Math.PI / 2);
    jewel.translate(0, 0, 41);
    const under = new THREE.CylinderGeometry(33, 23, 5, 12, 1);
    under.rotateX(Math.PI / 2);
    under.translate(0, 0, 35);
    s.add(cap, jewel, under);
    s.build(g);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(POP_R - 1, 2.2, 8, 36), mat.chrome);
    ring.position.z = 24;
    g.add(ring);
    root.add(g);
    return { id: p.id, cap, glow, ring, t: 0 };
  });

  b.build(root);

  // ------------------------------------------------------------ moving parts
  const flippers = FLIPPERS.map((f) => {
    const g = new THREE.Group();
    g.position.set(f.x, f.y, 0);
    const s = new Batch();
    const out = taper(f.length, f.baseR, f.tipR);
    const inn = taper(f.length, f.baseR - 2.4, f.tipR - 2.2);
    s.add(mat.gold, plate(taper(f.length, f.baseR - 1, f.tipR - 1), 3, 7, 0.8));
    s.add(mat.redRubber, plate(out, 9, 11, 1.6));
    s.add(mat.redRubber, plate(inn, 20, 3, 1.2));
    s.add(mat.chrome, cyl(0, 0, 23, 6, 5.4, 2, 20));
    s.add(mat.steel, cyl(0, 0, 25, 3, 3, 0.8, 6));
    s.build(g);
    root.add(g);
    return g;
  });

  const drops = DROPS.map((d) => {
    const g = new THREE.Group();
    g.position.set(d.x, d.y, 0);
    const s = new Batch();
    s.add(mat.gold, box(0, 1, 0, d.w, 3, 28));
    s.add(mat.redGlow, box(0, -0.9, 5, 3, 1, 17), box(-4.6, -0.9, 5, 2.4, 1, 12), box(4.6, -0.9, 5, 2.4, 1, 12));
    s.build(g);
    root.add(g);
    return g;
  });

  const bridge = new THREE.Group();
  bridge.position.set(0, BRIDGE.y + 5, 2);
  {
    // Modelled lying flat with the hinge at the origin, then swung up.
    const s = new Batch();
    s.add(mat.deck, box(0, 27, -2, 56, 54, 3));
    s.add(mat.gold, box(-27, 27, -2.4, 3, 54, 5), box(27, 27, -2.4, 3, 54, 5), box(0, 53, -2.4, 57, 3, 5.4), box(0, 1, -2.4, 57, 3, 5));
    for (let i = -4; i <= 4; i++) s.add(mat.gold, rod([[i * 1.2, 3, 1.3], [i * 6.2, 51, 1.3]], 1, 5));
    for (const x of [-20, 0, 20]) s.add(mat.redGlow, sphere(x, 47, 2, 2.2, 8));
    s.build(bridge);
  }
  root.add(bridge);

  const spinner = new THREE.Group();
  spinner.position.set(-211, 642, 24);
  {
    const s = new Batch();
    s.add(mat.gold, box(0, 0, -20, 35, 1.4, 22));
    s.add(mat.redGlow, box(0, 0, -15, 25, 1.9, 5));
    s.add(mat.chrome, rod([[-20, 0, 0], [20, 0, 0]], 1, 6));
    s.build(spinner);
  }
  root.add(spinner);

  const plunger = new THREE.Group();
  plunger.position.set(PLUNGER.x, PLUNGER.y, 13.5);
  {
    const s = new Batch();
    const coil: P3[] = [];
    for (let i = 0; i <= 150; i++) coil.push([Math.cos(i * 0.55) * 7, -8 - i * 0.24, Math.sin(i * 0.55) * 7]);
    const shaft = new THREE.CylinderGeometry(4, 4, 90, 14);
    shaft.translate(0, -50, 0);
    const tip = new THREE.CylinderGeometry(6.5, 6.5, 8, 18);
    tip.translate(0, -4, 0);
    s.add(mat.chrome, shaft, rod(coil, 1, 5));
    s.add(mat.redRubber, tip);
    s.build(plunger);
  }
  root.add(plunger);

  const train = new THREE.Group();
  {
    const s = new Batch();
    for (let i = 0; i < 3; i++) {
      s.add(mat.gold, box(-i * 23, 0, 2, 21, 9, 10));
      s.add(mat.warmGlow, box(-i * 23, 0, 6, 17, 9.6, 3.4));
      s.add(mat.redRubber, box(-i * 23, 0, 12, 20, 7, 1.4));
    }
    s.build(train);
    train.visible = false;
    root.add(train);
  }

  const kick = new THREE.Mesh(box(-214, 240, 0, 28, 5, 14), mat.redRubber);
  root.add(kick);

  // ------------------------------------------------------------ balls
  const ballGeo = new THREE.SphereGeometry(13.5, 40, 28);
  const scuff = texture(drawScuffs());
  const ballMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.52, 1.58), map: scuff });
  // Polished steel: mostly mirror, with a soft sheen from the room and a bright rim so it never gets lost.
  ballMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vV;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vN; varying vec3 vV;')
      .replace('#include <opaque_fragment>', `
        float nv = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        float top = clamp(normalize(vN).y * 0.5 + 0.5, 0.0, 1.0);
        outgoingLight += vec3(0.62, 0.7, 0.82) * (0.03 + 0.16 * top * top) + vec3(0.75, 0.92, 1.0) * pow(1.0 - nv, 4.0) * 0.5;
        #include <opaque_fragment>`);
  };
  const shade = texture(drawShade());
  const shadowMat = new THREE.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const shadowGeo = new THREE.PlaneGeometry(40, 40);
  const balls = world.balls.map(() => {
    const m = new THREE.Mesh(ballGeo, ballMat);
    m.castShadow = true;
    m.visible = false;
    root.add(m);
    return m;
  });
  const shadows = world.balls.map(() => {
    const m = new THREE.Mesh(shadowGeo, shadowMat);
    m.renderOrder = 1;
    root.add(m);
    return m;
  });

  let clock = 0;
  let beaconPower = 0;
  return {
    root, playfield, balls, ballMaterial: ballMat,
    onKick(id) {
      const p = pops.find((x) => x.id === id);
      if (p) p.t = 1;
    },
    onCue(c) {
      if (c.type === 'flash') lamps.flash(c.at, c.color);
      if (c.type === 'show') {
        beaconPower = c.id === 'skill' ? 1.2 : 3;
        const col: LampColor = c.id === 'multiball' || c.id === 'tilt' ? 'red' : c.id === 'wizard' ? 'violet' : c.id === 'jackpot' ? 'white' : 'cyan';
        for (const p of POOLS) lamps.flash(p.id, col, 1.5);
      }
    },
    update(dt, alpha) {
      clock += dt;
      world.flippers.forEach((f, i) => (flippers[i].rotation.z = f.angle));
      world.balls.forEach((x, i) => {
        const m = balls[i];
        m.visible = x.state !== 'out' && x.z > -14;
        shadows[i].visible = m.visible && x.z < 60 && !x.track;
        if (!m.visible) return;
        const lead = x.state === 'free' ? alpha : 0;
        m.position.set(x.x + x.vx * lead, x.y + x.vy * lead, x.z + x.vz * lead);
        m.quaternion.set(...x.q);
        shadows[i].position.set(m.position.x, m.position.y - 1, 0.6);
        const s = 1 + Math.max(0, x.z - 13.5) * 0.02;
        shadows[i].scale.set(s, s, 1);
      });
      drops.forEach((d, i) => (d.position.z = -27.5 * (1 - mechs.dropPos[i])));
      bridge.rotation.x = mechs.bridge * (Math.PI / 2) * 0.98;
      spinner.rotation.x = world.spinners[0].angle;
      plunger.position.y = world.plungerY;
      skillPost.position.z += ((world.byId.get('skillPost')![0].enabled ? 0 : -26) - skillPost.position.z) * Math.min(1, dt * 14);
      kick.position.z = mechs.kickbackUp ? 0 : -15;
      train.visible = mechs.train >= 0;
      if (train.visible) {
        const k = mechs.train;
        train.position.set(-176 + 128 * k, 733 + 39 * k, 30);
        train.rotation.z = Math.atan2(39, 128);
      }
      for (const p of pops) {
        p.t = Math.max(0, p.t - dt * 7);
        p.ring.position.z = 24 - p.t * 14;
        p.cap.emissiveIntensity = 0.28 + p.t * 3.2;
        p.glow.emissiveIntensity = 1.0 + p.t * 4;
      }
      beaconPower = Math.max(0, beaconPower - dt * 1.6);
      beacon.emissiveIntensity = 0.55 + beaconPower * (1 + Math.sin(clock * 22) * 0.6);
      lamps.update(game.lamps, dt, reduceFlashing.value);
    },
  };
}
/** Shared switch, set from the player's settings. */
export const reduceFlashing = { value: false };

const laneRight = () => FIELD.laneRight + 1;

function shrink(p: P2[], k: number): P2[] {
  const cx = p.reduce((a, q) => a + q[0], 0) / p.length;
  const cy = p.reduce((a, q) => a + q[1], 0) / p.length;
  return p.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
}
function grow(p: P2[], d: number): P2[] {
  const cx = p.reduce((a, q) => a + q[0], 0) / p.length;
  const cy = p.reduce((a, q) => a + q[1], 0) / p.length;
  return p.map(([x, y]) => {
    const l = Math.hypot(x - cx, y - cy);
    return [x + ((x - cx) / l) * d, y + ((y - cy) / l) * d];
  });
}
function taper(h: number, r1: number, r2: number): P2[] {
  const a = Math.acos((r1 - r2) / h);
  const out: P2[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = a + ((2 * Math.PI - 2 * a) * i) / 14;
    out.push([Math.cos(t) * r1, Math.sin(t) * r1]);
  }
  for (let i = 0; i <= 12; i++) {
    const t = -a + (2 * a * i) / 12;
    out.push([h + Math.cos(t) * r2, Math.sin(t) * r2]);
  }
  return out;
}
function drawCanvas(w: number, h: number, f: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  f(el.getContext('2d')!);
  return el;
}
function drawCard(studio: CanvasImageSource) {
  return drawCanvas(620, 290, (c) => {
    c.textAlign = 'center';
    const g = c.createLinearGradient(0, 0, 0, 290);
    g.addColorStop(0, '#ffe7a6');
    g.addColorStop(1, '#c98a2b');
    c.fillStyle = g;
    c.font = '64px Limelight';
    c.fillText('GOLDEN', 310, 96);
    c.fillText('METROPOLIS', 310, 160);
    c.drawImage(studio, 160, 196, 300, 77);
  });
}
function drawScuffs() {
  // Faint polish marks, so you can see the ball roll and spin.
  return drawCanvas(512, 256, (c) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = `rgba(90,96,110,${0.05 + Math.random() * 0.16})`;
      c.lineWidth = 0.6 + Math.random() * 1.6;
      c.beginPath();
      const x = Math.random() * 512;
      const y = 20 + Math.random() * 216;
      c.moveTo(x, y);
      c.lineTo(x + (Math.random() - 0.5) * 70, y + (Math.random() - 0.5) * 40);
      c.stroke();
    }
  });
}
function drawShade() {
  return drawCanvas(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,6,.9)');
    g.addColorStop(0.45, 'rgba(0,0,6,.62)');
    g.addColorStop(1, 'rgba(0,0,6,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}
