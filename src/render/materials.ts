import * as THREE from 'three';

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  return el;
}
export function texture(el: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(el);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Tall lit windows between stone piers, like the towers in the key art. */
function windows() {
  const W = 256;
  const lit = canvas(W, W, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, W);
    const cols = 8;
    const cw = W / cols;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < 8; j++) {
        const y = j * 32;
        const on = 0.55 + 0.45 * Math.abs(Math.sin(i * 12.9 + j * 78.2) * 43758.5 % 1);
        const g = c.createLinearGradient(0, y, 0, y + 30);
        g.addColorStop(0, `rgba(255,214,110,${on})`);
        g.addColorStop(1, `rgba(255,150,30,${on})`);
        c.fillStyle = g;
        c.fillRect(i * cw + cw * 0.3, y + 3, cw * 0.4, 26);
      }
    c.fillStyle = '#000';
    c.fillRect(0, W - 3, 3, 3);
  });
  const albedo = canvas(W, W, (c) => {
    c.fillStyle = '#c9973c';
    c.fillRect(0, 0, W, W);
    const cw = W / 8;
    for (let i = 0; i < 8; i++) {
      c.fillStyle = '#6b4a14';
      c.fillRect(i * cw + cw * 0.24, 0, cw * 0.52, W);
      c.fillStyle = '#f0c566';
      c.fillRect(i * cw, 0, 3, W);
    }
    for (let j = 0; j < 8; j++) {
      c.fillStyle = 'rgba(50,30,4,.55)';
      c.fillRect(0, j * 32, W, 3);
    }
    c.fillStyle = '#c9973c';
    c.fillRect(0, W - 3, 3, 3);
  });
  return { lit: texture(lit), albedo: texture(albedo) };
}

/** Lighting environment: a dark arcade with warm lamps and red and cyan neon, which is what the chrome reflects. */
export function arcadeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  const add = (color: number, power: number, p: [number, number, number], size: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
    m.position.set(...p);
    s.add(m);
  };
  s.background = new THREE.Color(0x05070f);
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x0a0d18, side: THREE.BackSide }));
  s.add(room);
  add(0xffc46b, 26, [-3.2, 5.4, 1], [1.4, 0.2, 1.4]);
  add(0xffc46b, 26, [3.2, 5.4, 1], [1.4, 0.2, 1.4]);
  add(0xfff0d8, 15, [0, 5.7, -3], [5, 0.1, 1.2]);
  add(0xfff0d8, 10, [0, 5.4, 6], [6, 0.1, 0.8]);
  add(0xff1f3a, 16, [-9, 2.6, -1], [0.1, 0.35, 13]);
  add(0xff1f3a, 10, [6, 5, -8], [7, 0.25, 0.1]);
  add(0x19d8ff, 16, [9, 2.9, -1], [0.1, 0.35, 13]);
  add(0x19d8ff, 9, [-5, 3.6, -9], [6, 0.25, 0.1]);
  add(0xffa030, 5, [0, 0.4, -9.4], [9, 2.6, 0.1]);
  add(0x3a4a80, 1.4, [0, 2.2, 9.5], [14, 3, 0.1]);
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return t;
}

export function createMaterials() {
  const win = windows();
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const m = {
    chrome: std({ color: 0xe8ecf2, metalness: 1, roughness: 0.1 }),
    steel: std({ color: 0x9aa3b2, metalness: 1, roughness: 0.28 }),
    gold: std({ color: 0xffc45a, metalness: 1, roughness: 0.2 }),
    brass: std({ color: 0xc58a2c, metalness: 1, roughness: 0.34 }),
    darkGold: std({ color: 0x6e4a16, metalness: 0.9, roughness: 0.42 }),
    enamel: std({ color: 0x070a14, metalness: 0.4, roughness: 0.22 }),
    navy: std({ color: 0x0a1534, metalness: 0.35, roughness: 0.3 }),
    redRubber: std({ color: 0xd80f1c, metalness: 0, roughness: 0.42 }),
    blackRubber: std({ color: 0x15161a, metalness: 0, roughness: 0.6 }),
    ruby: std({ color: 0xc40a18, metalness: 0.15, roughness: 0.08, emissive: 0xff1020, emissiveIntensity: 0.35, flatShading: true }),
    lampGlass: std({ color: 0xff2b2b, metalness: 0, roughness: 0.12, emissive: 0xff2010, emissiveIntensity: 1.1, transparent: true, opacity: 0.88 }),
    warmGlow: std({ color: 0xffc25a, metalness: 0, roughness: 0.4, emissive: 0xffa22e, emissiveIntensity: 1.5 }),
    tower: std({ map: win.albedo, emissiveMap: win.lit, emissive: 0xffffff, emissiveIntensity: 1.25, metalness: 0.85, roughness: 0.32 }),
    acrylic: std({ color: 0xbfefff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false }),
    acrylicGold: std({ color: 0xffc860, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, emissive: 0xff9a20, emissiveIntensity: 0.18 }),
    cyanGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x18d9ff).multiplyScalar(1.7) }),
    redGlow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1c34).multiplyScalar(1.6) }),
  };
  return m;
}
export type Materials = ReturnType<typeof createMaterials>;
