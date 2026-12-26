import type { ColliderDef, HoleDef, SensorDef, WorldDef } from '../../physics/world';
import type { FlipperDef } from '../../physics/flipper';
import type { TrackDef, V3 } from '../../physics/track';

/**
 * GOLDEN METROPOLIS: every dimension is in millimetres.
 * x = 0 is the centre line between the flippers. The main field runs from -232 to 232,
 * with the shooter lane to its right. y = 0 is the front edge, y = 1022 the top arch.
 */
type P = [number, number];
const rad = (d: number) => (d * Math.PI) / 180;

export const FIELD = { left: -232, right: 232, top: 1022, laneRight: 273, archY: 790, archR: 232 };

// ---------------------------------------------------------------- flippers
const flip = (side: 'left' | 'right'): FlipperDef => {
  const m = side === 'left' ? 1 : -1;
  return {
    side, x: -89 * m, y: 150, length: 67, baseR: 11.5, tipR: 7,
    rest: side === 'left' ? -29 : 209, up: side === 'left' ? 23 : 157,
  };
};
export const FLIPPERS = [flip('left'), flip('right')];

// ---------------------------------------------------------------- shooter arc
// The shooter lane's outer wall bends inwards and meets the arch smoothly at 50 degrees.
const JOIN = 50;
const wallR = FIELD.archR + 1.5;
const laneX = FIELD.laneRight + 1.5;
const shootR = (laneX - wallR * Math.cos(rad(JOIN))) / (1 - Math.cos(rad(JOIN)));
export const SHOOTER_ARC = {
  c: [laneX - shootR, FIELD.archY + (wallR - shootR) * Math.sin(rad(JOIN))] as P,
  rad: shootR, from: 0, to: JOIN,
};

// ---------------------------------------------------------------- shared shapes, mirrored
const mx = (p: P): P => [-p[0], p[1]];
const both = (d: ColliderDef): ColliderDef[] => {
  if (d.kind === 'seg') return [d, { ...d, id: d.id && d.id.replace('L', 'R'), a: mx(d.b), b: mx(d.a) }];
  if (d.kind === 'post') return [d, { ...d, id: d.id && d.id.replace('L', 'R'), c: mx(d.c) }];
  return [d, { ...d, c: mx(d.c), from: 180 - d.to, to: 180 - d.from }];
};
const seg = (a: P, b: P, o: Partial<ColliderDef> = {}): ColliderDef => ({ kind: 'seg', a, b, ...o }) as ColliderDef;
const post = (c: P, r: number, o: Partial<ColliderDef> = {}): ColliderDef =>
  ({ kind: 'post', c, rad: r, mat: 'rubber', ...o }) as ColliderDef;

/** Lane guide that hands the ball onto the resting flipper without a bump. */
const guide = (() => {
  const f = FLIPPERS[0];
  const a = rad(f.rest);
  // Tangent line along the top of the bat.
  const tilt = Math.asin((f.baseR - f.tipR) / f.length);
  const dir = a - tilt;
  const n: P = [-Math.sin(dir), Math.cos(dir)];
  const top: P = [f.x + n[0] * f.baseR, f.y + n[1] * f.baseR];
  const at = (d: number): P => [
    top[0] - Math.cos(dir) * d - n[0] * 2.2,
    top[1] - Math.sin(dir) * d - n[1] * 2.2,
  ];
  const near = at(15);
  const far = at((near[0] + 195) / Math.cos(dir) + 15);
  return { near, far };
})();

export const SLING = { a: [-150, 345] as P, b: [-150, 254] as P, c: [-101, 217] as P };
export const DIVIDER = { x: -195, y0: guide.far[1], y1: 332 };
export const GUIDE = guide;
export const BUMP = [[-233.5, 505], [-205, 432], [-233.5, 368]] as P[];
export const ORBIT_GUIDE = { x: 190, y0: 560, y1: 735 };
export const INNER_ARC = { r: 190, from: 4, to: 56 };
export const LANES = { xs: [-60, -20, 20, 60], walls: [-80, -40, 0, 40, 80], y0: 930, y1: 964 };
export const POPS: { id: string; x: number; y: number }[] = [
  { id: 'pop1', x: -78, y: 874 },
  { id: 'pop2', x: 78, y: 874 },
  { id: 'pop3', x: 0, y: 840 },
];
export const POP_R = 24;
export const DROPS = [-60.5, -41.5, 41.5, 60.5].map((x, i) => ({ id: `drop${i + 1}`, x, y: 655, w: 17.5 }));
export const POWER = [142, 160, 178].map((x, i) => ({ id: `power${i + 1}`, x, y: 604, w: 15.5 }));
export const BRIDGE = { y: 672, w: 30, y1: 738 };
export const HOLES: HoleDef[] = [
  { id: 'bank', x: 0, y: 748, r: 20 },
  { id: 'station', x: -160, y: 632, r: 20.5 },
];
export const PLUNGER = { x: 254, y: 92, travel: 44, halfWidth: 14 };

const RIDGE_Y = 793;

const colliders: ColliderDef[] = [
  // Cabinet walls and arch
  seg([-233.5, 505], [-233.5, 790]),
  seg([-233.5, 110], [-233.5, 368]),
  { kind: 'arc', c: [0, FIELD.archY], rad: wallR, from: JOIN, to: 180 },
  { kind: 'arc', c: [0, FIELD.archY], rad: wallR, from: 0, to: JOIN, oneWay: 1, id: 'gate' },
  seg([233.5, 60], [233.5, 766], { r: 1.5 }),
  seg([233.5, 766], [233.5, 790], { oneWay: 1, id: 'gate' }),
  seg([laneX, 60], [laneX, SHOOTER_ARC.c[1]]),
  { kind: 'arc', ...SHOOTER_ARC, to: JOIN + 2 },
  seg([233.5, 84], [laneX, 84], { r: 1, mat: 'wood' }),
  // Side bumpers above the outlanes
  ...both(seg(BUMP[0], BUMP[1], { mat: 'plastic' })),
  ...both(seg(BUMP[1], BUMP[2], { mat: 'plastic' })),
  ...both(post(BUMP[1], 4)),
  // Apron
  ...both(seg([-233.5, 110], [-52, 34], { mat: 'wood' })),
  ...both(seg([-52, 34], [-52, 0], { mat: 'wood' })),
  // Inlanes and outlanes
  ...both(seg(guide.far, guide.near, { r: 2.2 })),
  ...both(seg([DIVIDER.x, DIVIDER.y0], [DIVIDER.x, DIVIDER.y1], { r: 1.8 })),
  ...both(post([DIVIDER.x, DIVIDER.y1], 4)),
  // Slingshots
  ...both(seg(SLING.a, SLING.c, { id: 'slingL', r: 3.5, mat: 'rubber', kick: { kind: 'sling', speed: 1750, at: 330 } })),
  ...both(seg(SLING.a, SLING.b, { r: 3.5, mat: 'rubber' })),
  ...both(seg(SLING.b, SLING.c, { r: 3.5, mat: 'rubber' })),
  ...both(post(SLING.a, 5)),
  ...both(post(SLING.b, 5)),
  ...both(post(SLING.c, 5)),
  // Orbit guides
  ...both(seg([-ORBIT_GUIDE.x, ORBIT_GUIDE.y0], [-ORBIT_GUIDE.x, ORBIT_GUIDE.y1])),
  ...both(post([-ORBIT_GUIDE.x, ORBIT_GUIDE.y0], 4)),
  ...both({ kind: 'arc', c: [0, FIELD.archY], rad: INNER_ARC.r, from: 180 - INNER_ARC.to, to: 180 - INNER_ARC.from }),
  // The ridge behind the tower, which sheds balls from the bumpers out to the orbit lanes
  ...both(seg([-ORBIT_GUIDE.x, ORBIT_GUIDE.y1], [0, RIDGE_Y], { mat: 'plastic' })),
  // Ramp mouths
  ...both(seg([-129, 612], [-138, 668], { r: 1.5, mat: 'plastic' })),
  ...both(seg([-70.5, 612], [-75, 674], { r: 1.5, mat: 'plastic' })),
  ...both(post([-129, 612], 3)),
  ...both(post([-70.5, 612], 3)),
  // Station scoop back wall (left) and power bank wall (right)
  seg([-190, 657], [-136, 657], { mat: 'pad' }),
  seg([129, 610], [190, 610], { mat: 'plastic' }),
  // Wall behind the rooftop targets
  ...both(seg([-75, 674], [-32, 674], { mat: 'plastic' })),
  // Bridge road, bank vault
  ...both(seg([-31.5, 668], [-31.5, 772], { mat: 'plastic' })),
  ...both(post([-31.5, 666], 3)),
  seg([-31, 773], [31, 773], { mat: 'pad' }),
  seg([-30, BRIDGE.y], [30, BRIDGE.y], { id: 'bridge', oneWay: -1, r: 2, mat: 'target', switchAt: 220 }),
  // Top lanes
  ...LANES.walls.map((x) => seg([x, LANES.y0], [x, Math.abs(x) === 80 ? 938 : LANES.y1], { r: 3, mat: 'rubber' })),
  ...both(seg([-80, 940], [-190 * Math.cos(rad(INNER_ARC.to)), FIELD.archY + 190 * Math.sin(rad(INNER_ARC.to))])),
  // Post that drops a plunged ball into the top lanes; down for the rest of the ball
  seg([-107, 951], [-128, 984], { id: 'skillPost', enabled: false, r: 3, mat: 'rubber' }),
  // Bumpers
  ...POPS.map((p): ColliderDef => ({
    kind: 'post', c: [p.x, p.y], rad: POP_R, id: p.id, mat: 'rubber', kick: { kind: 'bumper', speed: 1650, at: 90 },
  })),
  // Targets
  ...DROPS.map((d) => seg([d.x - d.w / 2, d.y], [d.x + d.w / 2, d.y], { id: d.id, r: 2, oneWay: -1, mat: 'target', switchAt: 200, z1: 28 })),
  ...POWER.map((d) => seg([d.x - d.w / 2, d.y], [d.x + d.w / 2, d.y], { id: d.id, r: 2, mat: 'target', switchAt: 180, z1: 28 })),
  // Kickback, only raised while it's lit
  seg([-230, 246], [-198, 246], { id: 'kickback', enabled: false, r: 2, mat: 'rubber', kick: { kind: 'sling', speed: 2900, at: 20 } }),
];

const sensors: SensorDef[] = [
  { id: 'outlaneL', a: [-232, 292], b: [-196, 292] },
  { id: 'inlaneL', a: [-194, 292], b: [-152, 292] },
  { id: 'inlaneR', a: [152, 292], b: [194, 292] },
  { id: 'outlaneR', a: [196, 292], b: [232, 292] },
  { id: 'orbitL', a: [-232, 700], b: [-190, 700] },
  { id: 'orbitR', a: [190, 700], b: [232, 700] },
  { id: 'top', a: [0, 966], b: [0, 1022] },
  ...LANES.xs.map((x, i) => ({ id: `lane${i + 1}`, a: [x - 19, 946] as P, b: [x + 19, 946] as P })),
  { id: 'shooter', a: [234, 420], b: [274, 420] },
  { id: 'launched', a: [100, 860], b: [232, 860] },
];

// ---------------------------------------------------------------- ramps
const LEFT_RAMP: V3[] = [
  [-99, 612, 0], [-101, 628, 0.6], [-104, 645, 5], [-110, 680, 20], [-117, 720, 38], [-125, 760, 55],
  [-131, 798, 69], [-139, 828, 77], [-156, 846, 81], [-176, 848, 81], [-196, 834, 79], [-207, 808, 76],
  [-206, 772, 72], [-193, 730, 67], [-181, 690, 62], [-184, 648, 57], [-201, 610, 52.5], [-211, 568, 48.5],
  [-205, 524, 45], [-189, 486, 41.5], [-181, 446, 38], [-179, 408, 34], [-174, 376, 28], [-171, 352, 21],
];
const flipX = (v: V3[]): V3[] => v.map(([x, y, z]) => [-x, y, z]);
const ramp = (id: string, points: V3[]): TrackDef => ({
  id, points, halfWidth: 28, taperFrom: 90, wireFrom: 165, open: true,
  sensors: [{ id: `${id}Enter`, at: 40 }, { id: `${id}Made`, at: 270 }],
});
export const TRACKS: TrackDef[] = [
  ramp('rampL', LEFT_RAMP),
  ramp('rampR', flipX(LEFT_RAMP)),
  {
    // From the rooftop, over to the right ramp's wireform
    id: 'skyway', halfWidth: 16, taperFrom: 0, wireFrom: 0, open: false,
    points: [[16, 768, 108], [48, 766, 105], [84, 776, 101], [111, 795, 95], [127, 812, 88], [139, 829, 79.5]],
    next: { track: 'rampR', at: 237 },
    sensors: [{ id: 'skywayOut', at: 100 }],
  },
];

export const LAYOUT: WorldDef = {
  slope: 6.5,
  bounds: { x0: -250, x1: 290, y0: -20, y1: 1040 },
  glass: 100,
  drainY: 12,
  colliders,
  sensors,
  spinners: [{ id: 'spinner', a: [-232, 642], b: [-191, 642] }],
  holes: HOLES,
  tracks: TRACKS,
  flippers: FLIPPERS,
  plunger: PLUNGER,
};
