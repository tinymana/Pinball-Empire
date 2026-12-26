import { BRIDGE, DROPS, FIELD, HOLES, LANES, POPS, POWER, SLING } from './layout';
import { MISSIONS } from './missions';

/** The area of the playfield covered by the artwork, in mm. Twice as tall as it is wide. */
export const ART = { x0: -236, y0: -1, w: 512, h: 1024 };

type C = CanvasRenderingContext2D;
type P = [number, number];
export interface Insert {
  id: string;
  shape: 'arrow' | 'round' | 'rect' | 'chevron' | 'star';
  x: number;
  y: number;
  /** Size in mm, and heading in degrees (90 = up the table). */
  r: number;
  dir?: number;
  label?: string;
  labelAt?: P;
}

const round = (id: string, x: number, y: number, r: number, label?: string): Insert => ({ id, shape: 'round', x, y, r, label });
export const INSERTS: Insert[] = [
  { id: 'arrow-orbitL', shape: 'arrow', x: -187, y: 530, r: 17, dir: 107 },
  { id: 'station', shape: 'star', x: -147, y: 566, r: 13, label: 'STATION', labelAt: [-147, 546] },
  { id: 'arrow-rampL', shape: 'arrow', x: -88, y: 560, r: 19, dir: 104 },
  { id: 'arrow-bank', shape: 'arrow', x: 0, y: 488, r: 20, dir: 90 },
  { id: 'bridge1', shape: 'chevron', x: 0, y: 532, r: 21, dir: 90 },
  { id: 'bridge2', shape: 'chevron', x: 0, y: 561, r: 18, dir: 90 },
  { id: 'bridge3', shape: 'chevron', x: 0, y: 587, r: 15, dir: 90 },
  { id: 'lock', shape: 'round', x: 0, y: 620, r: 12, label: 'LOCK' },
  { id: 'arrow-rampR', shape: 'arrow', x: 88, y: 560, r: 19, dir: 76 },
  { id: 'extraBall', shape: 'round', x: 78, y: 516, r: 14, label: 'EXTRA|BALL' },
  { id: 'arrow-orbitR', shape: 'arrow', x: 187, y: 530, r: 17, dir: 73 },
  ...DROPS.map((d): Insert => ({ id: d.id, shape: 'rect', x: d.x, y: 637, r: 6.5 })),
  ...POWER.map((d): Insert => ({ id: d.id, shape: 'rect', x: d.x, y: 584, r: 6.5 })),
  ...LANES.xs.map((x, i) => round(`lane${i + 1}`, x, 976, 11.5, 'CITY'[i])),
  ...MISSIONS.map((m, i): Insert => {
    const a = ((210 - i * 40) * Math.PI) / 180;
    return { id: `mission-${m.id}`, shape: 'round', x: Math.cos(a) * 76, y: 378 + Math.sin(a) * 76, r: 13.5, label: ['FIN|ANCE', 'POWER', 'RAIL', 'BANK', 'BRIDGE', 'LAND', 'TOWER'][i] };
  }),
  { id: 'empire', shape: 'star', x: 0, y: 378, r: 32, label: 'EMPIRE|NIGHT' },
  ...[2, 3, 4, 5, 6].map((n, i) => {
    const a = ((132 - i * 21) * Math.PI) / 180;
    return round(`bonus${n}`, Math.cos(a) * 118, 156 + Math.sin(a) * 118, 9.5, `${n}X`);
  }),
  { id: 'shootAgain', shape: 'round', x: 0, y: 104, r: 15, label: 'SHOOT|AGAIN' },
  { id: 'kickback', shape: 'arrow', x: -214, y: 334, r: 11, dir: 90 },
  { id: 'special', shape: 'round', x: 214, y: 330, r: 10, label: '10K' },
];

function space(c: C, k: number) {
  // Canvas pixels to table millimetres, y up.
  c.setTransform(k, 0, 0, -k, -ART.x0 * k, (ART.y0 + ART.h) * k);
}
function text(c: C, s: string, x: number, y: number, size: number, font = 'Limelight', turn = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(1, -1);
  c.font = `${size}px ${font}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, 0, 0);
  c.restore();
}
function poly(c: C, pts: P[]) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}

function insertPath(c: C, i: Insert, grow = 0) {
  const r = i.r + grow;
  c.save();
  c.translate(i.x, i.y);
  c.rotate((((i.dir ?? 90) - 90) * Math.PI) / 180);
  c.beginPath();
  if (i.shape === 'round') c.arc(0, 0, r, 0, 7);
  else if (i.shape === 'rect') c.roundRect(-r, -r * 0.8, r * 2, r * 1.6, 1.6);
  else if (i.shape === 'star') {
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8 + Math.PI / 2;
      const q = k % 2 ? r * 0.8 : r;
      c.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    c.closePath();
  } else {
    const h = i.shape === 'arrow' ? 1.15 : 0.62;
    const pts: P[] = [[0, r * h], [r * 0.86, -r * h * 0.72], [-r * 0.86, -r * h * 0.72]];
    // Rounded triangle
    c.moveTo((pts[2][0] + pts[0][0]) / 2, (pts[2][1] + pts[0][1]) / 2);
    for (let k = 0; k < 3; k++) c.arcTo(pts[k][0], pts[k][1], pts[(k + 1) % 3][0], pts[(k + 1) % 3][1], r * 0.14);
    c.closePath();
  }
  c.restore();
}

/** Lit inserts on black, in shades of white. The lamp colour is applied by the shader. */
export function drawLit(size: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = size;
  el.height = size * 2;
  const c = el.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, el.width, el.height);
  space(c, size / ART.w);
  for (const i of INSERTS) {
    // Spill of light onto the surrounding artwork
    const halo = c.createRadialGradient(i.x, i.y, i.r * 0.7, i.x, i.y, i.r * 2);
    halo.addColorStop(0, 'rgba(255,255,255,.3)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = halo;
    c.fillRect(i.x - i.r * 2, i.y - i.r * 2, i.r * 4, i.r * 4);
    insertPath(c, i);
    const g = c.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * 1.15);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.45, '#c9c9c9');
    g.addColorStop(1, '#7d7d7d');
    c.fillStyle = g;
    c.fill();
    facets(c, i, 'rgba(255,255,255,.5)', 'rgba(0,0,0,.12)');
    label(c, i, 'rgba(0,0,0,.9)');
    // The blue channel marks the insert itself, so a lit one covers the unlit printing under it.
    c.globalCompositeOperation = 'lighter';
    insertPath(c, i);
    c.fillStyle = '#00f';
    c.fill();
    c.globalCompositeOperation = 'source-over';
  }
  return el;
}
function facets(c: C, i: Insert, hi: string, lo: string) {
  c.save();
  insertPath(c, i);
  c.clip();
  const n = i.shape === 'arrow' || i.shape === 'chevron' ? 14 : 20;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const b = ((k + 0.5) / n) * Math.PI * 2;
    poly(c, [[i.x, i.y], [i.x + Math.cos(a) * i.r * 1.4, i.y + Math.sin(a) * i.r * 1.4], [i.x + Math.cos(b) * i.r * 1.4, i.y + Math.sin(b) * i.r * 1.4]]);
    c.fillStyle = k % 2 ? hi : lo;
    c.globalAlpha = 0.35;
    c.fill();
  }
  c.restore();
}
function label(c: C, i: Insert, color: string) {
  if (!i.label || i.labelAt) return;
  const l = i.label.split('|');
  const longest = Math.max(...l.map((s) => s.length));
  const size = longest === 1 ? i.r * 1.5 : Math.min(i.r * 0.72, (i.r * 2.35) / longest);
  c.fillStyle = color;
  l.forEach((s, k) => text(c, s, i.x, i.y + ((l.length - 1) / 2 - k) * size * 1.02, size, longest === 1 ? 'Limelight' : '"Josefin Sans Variable"'));
}

/** The printed playfield. */
export function drawPlayfield(size: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = size;
  el.height = size * 2;
  const c = el.getContext('2d')!;
  const k = size / ART.w;
  const base = c.createLinearGradient(0, 0, 0, el.height);
  base.addColorStop(0, '#0b1230');
  base.addColorStop(0.42, '#0a1d52');
  base.addColorStop(0.72, '#081540');
  base.addColorStop(1, '#050a20');
  c.fillStyle = base;
  c.fillRect(0, 0, el.width, el.height);
  space(c, k);

  // Star field and glows
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const glow = (x: number, y: number, r: number, col: string) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  };
  glow(0, 378, 230, 'rgba(24,90,190,.42)');
  glow(0, 700, 240, 'rgba(255,150,40,.2)');
  glow(-190, 470, 130, 'rgba(0,190,230,.14)');
  glow(190, 470, 130, 'rgba(0,190,230,.14)');
  glow(0, 150, 170, 'rgba(255,140,30,.13)');
  for (let i = 0; i < 900; i++) {
    c.fillStyle = `rgba(${rnd() > 0.7 ? '255,214,140' : '150,190,255'},${0.08 + rnd() * 0.4})`;
    const r = 0.25 + rnd() * 0.55;
    c.beginPath();
    c.arc(ART.x0 + rnd() * ART.w, rnd() * 1022, r, 0, 7);
    c.fill();
  }

  const gold = (alpha = 1) => {
    const g = c.createLinearGradient(-230, 100, 230, 900);
    g.addColorStop(0, `rgba(176,118,34,${alpha})`);
    g.addColorStop(0.35, `rgba(255,214,122,${alpha})`);
    g.addColorStop(0.6, `rgba(196,136,44,${alpha})`);
    g.addColorStop(1, `rgba(255,220,140,${alpha})`);
    return g;
  };
  const line = (w: number, pts: P[], alpha = 1) => {
    c.beginPath();
    c.moveTo(...pts[0]);
    if (pts.length === 4) c.bezierCurveTo(...pts[1], ...pts[2], ...pts[3]);
    else pts.slice(1).forEach((p) => c.lineTo(...p));
    c.strokeStyle = gold(alpha);
    c.lineWidth = w;
    c.stroke();
  };

  // City street plan, very faint, behind the shots
  c.save();
  c.globalAlpha = 0.16;
  for (let x = -230; x <= 232; x += 22) line(0.5, [[x, 270], [x * 0.92, 600]]);
  for (let y = 280; y < 600; y += 22) line(0.5, [[-230, y], [230, y]]);
  c.restore();

  // Sunburst from between the flippers out to every shot
  const from: P = [0, 40];
  const rays: [P, number][] = [
    [[-211, 560], 2.2], [[-160, 600], 1.4], [[-99, 606], 2.2], [[-30, 650], 1.6], [[30, 650], 1.6], [[99, 606], 2.2], [[160, 590], 1.4], [[211, 560], 2.2],
  ];
  for (const [to, w] of rays) {
    const side = Math.sign(to[0]);
    for (const off of [-3.4, 0, 3.4])
      line(off === 0 ? w : 0.6, [[from[0] + off * 0.4, from[1]], [side * 6 + off, 230], [to[0] * 0.82 + off, 400], [to[0] + off, to[1]]], off === 0 ? 0.92 : 0.6);
  }
  // Fan at the base, as in the key art
  for (let i = -7; i <= 7; i++) {
    const a = (90 + i * 6.4) * (Math.PI / 180);
    const r1 = 118 + (Math.abs(i) % 2) * 22;
    poly(c, [[Math.cos(a - 0.012) * 40, 60 + Math.sin(a - 0.012) * 40], [Math.cos(a - 0.028) * r1, 60 + Math.sin(a - 0.028) * r1], [Math.cos(a) * (r1 + 12), 60 + Math.sin(a) * (r1 + 12)], [Math.cos(a + 0.028) * r1, 60 + Math.sin(a + 0.028) * r1], [Math.cos(a + 0.012) * 40, 60 + Math.sin(a + 0.012) * 40]]);
    c.fillStyle = gold(0.62);
    c.fill();
  }

  // Medallion
  const ring = (r: number, w: number, fill?: string) => {
    c.beginPath();
    c.arc(0, 378, r, 0, 7);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    c.strokeStyle = gold();
    c.lineWidth = w;
    c.stroke();
  };
  ring(98, 2.4, 'rgba(4,10,34,.86)');
  ring(94, 0.7);
  ring(56, 1.2);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    line(i % 4 ? 0.5 : 1.3, [[Math.cos(a) * 41, 378 + Math.sin(a) * 41], [Math.cos(a) * (i % 4 ? 50 : 55), 378 + Math.sin(a) * (i % 4 ? 50 : 55)]], 0.9);
  }
  // Bottom of the medallion: the table's name
  c.fillStyle = gold();
  text(c, 'GOLDEN', 0, 312, 11);
  text(c, 'METROPOLIS', 0, 299.5, 9);

  // Skyline printed below the shots
  const tower = (x: number, y: number, w: number, h: number) => {
    c.fillStyle = 'rgba(5,9,26,.82)';
    c.fillRect(x - w / 2, y, w, h);
    c.fillRect(x - w / 3, y + h, (w * 2) / 3, h * 0.2);
    c.fillStyle = gold(0.9);
    c.fillRect(x - 0.5, y + h * 1.2, 1, h * 0.22);
    for (let a = -w / 2 + 2; a < w / 2 - 1; a += 3.4)
      for (let b = 3; b < h - 2; b += 5)
        if (rnd() > 0.3) {
          c.fillStyle = `rgba(255,${170 + rnd() * 60},80,${0.35 + rnd() * 0.5})`;
          c.fillRect(x + a, y + b, 1.6, 3);
        }
    c.strokeStyle = gold(0.7);
    c.lineWidth = 0.7;
    c.strokeRect(x - w / 2, y, w, h);
  };
  for (const s of [-1, 1]) {
    tower(s * 206, 382, 18, 46);
    tower(s * 188, 380, 14, 68);
    tower(s * 170, 380, 18, 40);
    tower(s * 152, 380, 13, 24);
  }

  // Upper playfield: rings round the bumpers, lane stripes
  for (const p of POPS) {
    for (const [r, w, a] of [[45, 0.8, 0.7], [41, 2, 0.95], [37, 0.6, 0.7]]) {
      c.beginPath();
      c.arc(p.x, p.y, r, 0, 7);
      c.strokeStyle = gold(a);
      c.lineWidth = w;
      c.stroke();
    }
    glow(p.x, p.y, 62, 'rgba(255,40,40,.32)');
  }
  c.beginPath();
  c.arc(0, FIELD.archY, 211, 0.1, Math.PI - 0.1);
  c.strokeStyle = 'rgba(24,217,255,.55)';
  c.lineWidth = 1.6;
  c.stroke();
  for (const s of [-1, 1]) {
    line(1.4, [[s * 211, 575], [s * 211, 780]], 0.7);
    for (let y = 590; y < 780; y += 34) {
      poly(c, [[s * 211 - 7, y], [s * 211, y + 9], [s * 211 + 7, y], [s * 211, y + 3.5]]);
      c.fillStyle = 'rgba(24,217,255,.75)';
      c.fill();
    }
  }
  // Water under the drawbridge
  const river = c.createLinearGradient(0, BRIDGE.y, 0, BRIDGE.y1);
  river.addColorStop(0, '#04203c');
  river.addColorStop(0.5, '#0c5b86');
  river.addColorStop(1, '#04203c');
  c.fillStyle = river;
  c.fillRect(-30, BRIDGE.y + 2, 60, 62);
  c.strokeStyle = 'rgba(120,230,255,.5)';
  c.lineWidth = 0.7;
  for (let y = BRIDGE.y + 8; y < BRIDGE.y + 62; y += 7) {
    c.beginPath();
    for (let x = -28; x <= 28; x += 4) c.lineTo(x, y + Math.sin(x * 0.5 + y) * 1.3);
    c.stroke();
  }

  // Shooter lane
  c.fillStyle = 'rgba(2,5,16,.75)';
  c.fillRect(235, 0, 40, 780);
  for (let y = 180; y < 760; y += 46) {
    poly(c, [[254 - 8, y], [254, y + 13], [254 + 8, y], [254, y + 5]]);
    c.fillStyle = gold(0.75);
    c.fill();
  }

  // Slingshot shadows and inlane markings
  for (const s of [-1, 1]) {
    poly(c, [SLING.a, SLING.b, SLING.c].map(([x, y]): P => [x * -s, y]));
    c.fillStyle = 'rgba(200,20,30,.32)';
    c.fill();
    c.fillStyle = gold();
    text(c, 'INLANE', s * 172, 286, 6.5, '"Josefin Sans Variable"', Math.PI / 2);
  }
  c.fillStyle = gold();
  text(c, 'KICKBACK', -214, 300, 5.6, '"Josefin Sans Variable"', Math.PI / 2);

  // Labels near the shots
  const small = '"Josefin Sans Variable"';
  c.fillStyle = '#ffe3a0';
  text(c, 'POWER BANK', 160, 568, 7, small);
  text(c, 'ROOFTOPS', -51, 624, 5.6, small);
  text(c, 'ROOFTOPS', 51, 624, 5.6, small);

  // Holes
  for (const h of HOLES) {
    c.beginPath();
    c.arc(h.x, h.y, h.r + 3.4, 0, 7);
    c.fillStyle = gold();
    c.fill();
    c.beginPath();
    c.arc(h.x, h.y, h.r, 0, 7);
    c.fillStyle = '#010103';
    c.fill();
  }

  // Unlit inserts
  for (const i of INSERTS) {
    insertPath(c, i, 2.6);
    c.fillStyle = '#04060f';
    c.fill();
    insertPath(c, i, 2);
    c.strokeStyle = gold();
    c.lineWidth = 1.1;
    c.stroke();
    insertPath(c, i);
    const g = c.createRadialGradient(i.x, i.y, 0, i.x, i.y, i.r * 1.1);
    g.addColorStop(0, '#6b4a1c');
    g.addColorStop(1, '#2c1c08');
    c.fillStyle = g;
    c.fill();
    facets(c, i, 'rgba(255,220,150,.55)', 'rgba(0,0,0,.4)');
    label(c, i, 'rgba(255,226,170,.92)');
    if (i.labelAt && i.label) {
      c.fillStyle = '#ffe3a0';
      text(c, i.label, i.labelAt[0], i.labelAt[1], 7, small);
    }
  }
  return el;
}

/** Bump detail and gloss breakup, so the lacquer doesn't look like flat glass. */
export function drawRoughness(size: number): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  const c = el.getContext('2d')!;
  c.fillStyle = 'rgb(0,58,0)';
  c.fillRect(0, 0, size, size);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 160; i++) {
    c.strokeStyle = `rgba(0,${90 + rnd() * 60},0,${rnd() * 0.25})`;
    c.lineWidth = 0.4 + rnd();
    c.beginPath();
    const x = rnd() * size;
    const y = rnd() * size;
    c.moveTo(x, y);
    c.lineTo(x + (rnd() - 0.5) * 90, y + (rnd() - 0.5) * 200);
    c.stroke();
  }
  return el;
}
