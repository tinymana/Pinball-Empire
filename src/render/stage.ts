import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Cue } from '../game/types';
import type { World } from '../physics/world';
import { arcadeEnvironment, createMaterials, texture, type Materials } from './materials';
import { Trails } from './trails';

/** Things the stage needs from any table's 3D model. */
export interface TableScene {
  root: THREE.Group;
  playfield: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  balls: THREE.Mesh[];
  ballMaterial: THREE.MeshBasicMaterial;
  update(dt: number, alpha: number): void;
  onCue(c: Cue): void;
  onKick(id: string): void;
}
export type CameraMode = 'classic' | 'follow' | 'low' | 'top' | 'cabinet';
export const CAMERA_NAMES: Record<CameraMode, string> = {
  classic: 'Classic', follow: 'Follow the ball', low: 'Low angle', top: 'Top down', cabinet: 'Cabinet',
};
export type Quality = 'low' | 'medium' | 'high';
export interface CameraTuning {
  fov: number;
  height: number;
  zoom: number;
  motion: number;
}
/** Screen area left clear for the table, in CSS pixels. */
export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const QUALITY = {
  low: { dpr: 2.25, composer: false, reflect: 0, shadow: 0, cube: 0, samples: 0 },
  medium: { dpr: 3, composer: true, reflect: 0.4, shadow: 1024, cube: 40, samples: 2 },
  high: { dpr: 3, composer: true, reflect: 0.6, shadow: 2048, cube: 3, samples: 4 },
};

/** Crisps up edges and lettering, easing off where there's already strong contrast so nothing gets a halo. */
const SHARPEN = {
  uniforms: { tDiffuse: { value: null }, px: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 px; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 a = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb, b = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
      vec3 d = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb, e = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
      vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
      vec3 w = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 0.001), 0.0, 1.0)) * -0.17;
      gl_FragColor = vec4(clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), 0.0, 1.0), 1.0);
    }`,
};

interface View {
  /** Elevation above the playfield, degrees. */
  e: number;
  fov: number;
  box: { x0: number; x1: number; y0: number; y1: number; z1: number };
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 20, 9000);
  readonly materials: Materials;
  readonly tilt: number;
  mode: CameraMode = 'classic';
  tuning: CameraTuning = { fov: 0, height: 0, zoom: 1, motion: 1 };
  insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  quality: Quality = 'medium';
  drawCalls = 0;
  /** The full 3D arcade, shown when the camera is low enough to see it. */
  private readonly room = new THREE.Group();
  private readonly backdrop: THREE.Texture;
  private readonly dark = new THREE.Color(0x03040a);
  private table: TableScene | null = null;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private sharpen: ShaderPass | null = null;
  private readonly reflectRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  private readonly reflectCam = new THREE.PerspectiveCamera();
  private readonly reflectU = { tRefl: { value: this.reflectRT.texture }, mRefl: { value: new THREE.Matrix4() }, kRefl: { value: 0 } };
  private readonly cubeRT = new THREE.WebGLCubeRenderTarget(192, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly cube = new THREE.CubeCamera(8, 6000, this.cubeRT);
  private readonly key: THREE.DirectionalLight;
  private trails: Trails | null = null;
  private frame = 0;
  private cubeFrame = -1000;
  private view: View | null = null;
  private controls: OrbitControls | null = null;
  private w = 1;
  private h = 1;

  constructor(readonly canvas: HTMLCanvasElement, slope: number, hall: THREE.Texture) {
    this.tilt = -Math.PI / 2 + (slope * Math.PI) / 180;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.materials = createMaterials();
    this.scene.environment = arcadeEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.7;
    this.scene.background = new THREE.Color(0x03040a);
    this.camera.layers.enable(1);
    this.cube.layers.enable(1);
    this.cube.layers.enable(2);
    for (const c of this.cube.children) {
      c.layers.enable(1);
      c.layers.enable(2);
    }

    this.key = new THREE.DirectionalLight(0xffe2b4, 0.9);
    this.key.position.set(-260, 1400, 260);
    this.key.target.position.set(20, 0, -520);
    const sc = this.key.shadow.camera;
    sc.left = -420; sc.right = 420; sc.top = 720; sc.bottom = -720; sc.near = 500; sc.far = 2300;
    this.key.shadow.bias = -0.0012;
    this.key.shadow.normalBias = 1.2;
    const red = new THREE.DirectionalLight(0xff2038, 0.5);
    red.position.set(-900, 300, -300);
    const cyan = new THREE.DirectionalLight(0x20d0ff, 0.5);
    cyan.position.set(900, 300, -300);
    // Warm light from the player's side, so the front of the city isn't left in the dark.
    const front = new THREE.DirectionalLight(0xffc27a, 1.1);
    front.position.set(0, 420, 900);
    this.scene.add(this.key, this.key.target, red, cyan, front, new THREE.HemisphereLight(0x6f86c8, 0x1a0f06, 0.5));

    // The arcade: the supplied hall painting behind the machine, and a polished floor.
    hall.colorSpace = THREE.SRGBColorSpace;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(6200, 3490 * 0.64), new THREE.MeshBasicMaterial({ map: hall, color: 0x8c8c98 }));
    // The painting's own floor is cropped away so its machines stand on ours.
    hall.repeat.set(1, 0.64);
    hall.offset.set(0, 0.36);
    wall.position.set(0, -905 + 3490 * 0.32, -2600);
    this.room.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 7000), new THREE.MeshBasicMaterial({ map: texture(drawFloor()) }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -905, 400);
    this.room.add(floor);
    this.scene.add(this.room);
    this.backdrop = texture(blurred(hall.image as CanvasImageSource));
    this.backdrop.wrapS = this.backdrop.wrapT = THREE.ClampToEdgeWrapping;
    // Overhead lamps that only the ball can see, for crisp highlights in the chrome.
    for (const [x, y, z, w, d, c, k] of [[-120, 1000, -150, 520, 260, 0xfff0d4, 3.2], [260, 900, -900, 900, 60, 0xff2840, 3], [-900, 420, -500, 40, 1700, 0xff2840, 3], [900, 420, -500, 40, 1700, 0x20d8ff, 3]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 20, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
      m.position.set(x, y, z);
      m.layers.set(2);
      this.scene.add(m);
    }
  }

  setTable(t: TableScene) {
    if (this.table) this.scene.remove(this.table.root);
    this.table = t;
    t.root.rotation.x = this.tilt;
    this.scene.add(t.root);
    t.root.updateMatrixWorld(true);
    t.ballMaterial.envMap = this.cubeRT.texture;
    t.ballMaterial.needsUpdate = true;
    this.trails = new Trails(t.balls.length);
    t.root.add(this.trails.mesh);
    this.cubeFrame = -1000;
    this.patchPlayfield(t.playfield.material);
    this.setQuality(this.quality);
  }

  /** Let the lacquered playfield mirror what stands on it. */
  private patchPlayfield(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.reflectU);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 mRefl; varying vec4 vRefl;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRefl = mRefl * modelMatrix * vec4(position, 1.0);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tRefl; uniform float kRefl; varying vec4 vRefl;')
        .replace('#include <opaque_fragment>', `
          if (kRefl > 0.0) {
            vec2 q = vRefl.xy / vRefl.w;
            vec3 r = texture2D(tRefl, q).rgb * 0.4;
            r += texture2D(tRefl, q + vec2(0.0022, 0.0015)).rgb * 0.15 + texture2D(tRefl, q + vec2(-0.0022, 0.0015)).rgb * 0.15;
            r += texture2D(tRefl, q + vec2(0.0, 0.004)).rgb * 0.15 + texture2D(tRefl, q + vec2(0.0, -0.003)).rgb * 0.15;
            float f = 0.2 + 0.55 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.0);
            outgoingLight += min(r, vec3(1.4)) * f * kRefl;
          }
          #include <opaque_fragment>`);
    };
    m.needsUpdate = true;
  }

  /** Most pixels to draw per CSS pixel. Lowered only as a last resort, because it's what keeps the artwork sharp. */
  maxDpr = 3;

  setQuality(q: Quality, maxDpr = 3) {
    this.quality = q;
    this.maxDpr = maxDpr;
    const o = QUALITY[q];
    const r = this.renderer;
    const screen = window.devicePixelRatio || 1;
    // An ordinary monitor gets extra detail from drawing larger and scaling down.
    r.setPixelRatio(Math.min(q === 'high' ? Math.max(screen, 1.5) : screen, o.dpr, maxDpr));
    const shadows = o.shadow > 0;
    if (r.shadowMap.enabled !== shadows) {
      r.shadowMap.enabled = shadows;
      this.scene.traverse((x) => {
        const m = (x as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
    this.key.castShadow = shadows;
    if (shadows && this.key.shadow.mapSize.x !== o.shadow) {
      this.key.shadow.mapSize.set(o.shadow, o.shadow);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.reflectU.kRefl.value = o.reflect > 0 ? 0.75 : 0;
    this.composer?.dispose();
    this.composer = null;
    if (o.composer) {
      const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: o.samples });
      this.composer = new EffectComposer(r, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.22, 0.5, 1);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.sharpen = new ShaderPass(SHARPEN);
      this.composer.addPass(this.sharpen);
    }
    this.resize();
  }

  resize() {
    const p = this.canvas.parentElement!;
    this.w = Math.max(1, p.clientWidth);
    this.h = Math.max(1, p.clientHeight);
    this.renderer.setSize(this.w, this.h, false);
    const pr = this.renderer.getPixelRatio();
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(this.w, this.h);
    this.bloom?.resolution.set((this.w * pr) / 2, (this.h * pr) / 2);
    this.sharpen?.uniforms.px.value.set(1 / (this.w * pr), 1 / (this.h * pr));
    const k = QUALITY[this.quality].reflect;
    if (k) this.reflectRT.setSize(Math.round(this.w * pr * k), Math.round(this.h * pr * k));
    this.camera.aspect = this.w / this.h;
    this.view = null;
    // Cover the screen with the backdrop whatever its shape.
    const k2 = this.w / this.h / (16 / 9);
    this.backdrop.repeat.set(Math.min(1, k2), Math.min(1, 1 / k2));
    this.backdrop.offset.set((1 - this.backdrop.repeat.x) / 2, (1 - this.backdrop.repeat.y) / 2);
  }
  get portrait() {
    return this.w / this.h < 0.8;
  }

  // ------------------------------------------------------------------ cameras
  private wanted(world: World | null): View {
    const p = this.portrait;
    const full = { x0: -262, x1: 302, y0: -30, y1: 1040, z1: 30 };
    const t = this.tuning;
    let v: View;
    switch (this.mode) {
      case 'top':
        v = { e: 88, fov: 26, box: full };
        break;
      case 'low':
        v = { e: p ? 44 : 31, fov: 46, box: p ? { ...full, x0: -240, x1: 280 } : { ...full, y1: 1000 } };
        break;
      case 'cabinet':
        v = { e: p ? 34 : 24, fov: 40, box: { x0: -330, x1: 370, y0: -60, y1: 1100, z1: 640 } };
        break;
      case 'follow': {
        // Always keeps the flippers in shot; opens up as the ball climbs or when there are several.
        const free = world?.balls.filter((b) => b.state === 'free' && b.x < 234) ?? [];
        const many = free.length > 1;
        const top = free.reduce((a, b) => Math.max(a, b.y), 0);
        const bx = free.length === 1 ? free[0].x : 0;
        const y1 = many ? 1040 : Math.min(1040, Math.max(640, top + 190));
        const half = many || y1 > 900 ? 282 : p ? 205 + (y1 - 640) * 0.29 : 282;
        const cx = many ? 20 : Math.max(-45, Math.min(70, bx * 0.3 + 8));
        v = { e: p ? 58 : 46, fov: 38, box: { x0: cx - half, x1: cx + half, y0: -30, y1, z1: 30 } };
        break;
      }
      default:
        v = { e: p ? 63 : 50, fov: p ? 34 : 38, box: full };
    }
    v.e = Math.max(15, Math.min(89, v.e + t.height));
    v.fov = Math.max(18, Math.min(75, v.fov + t.fov));
    return v;
  }

  private aim(world: World | null, dt: number, shake: { x: number; y: number }) {
    const want = this.wanted(world);
    const v = this.view;
    if (!v) this.view = want;
    else {
      const k = 1 - Math.exp(-dt * (this.mode === 'follow' ? 3.2 * this.tuning.motion : 6));
      v.e += (want.e - v.e) * k;
      v.fov += (want.fov - v.fov) * k;
      for (const n of ['x0', 'x1', 'y0', 'y1', 'z1'] as const) v.box[n] += (want.box[n] - v.box[n]) * k;
    }
    const { e, fov, box } = this.view!;
    const a = (e * Math.PI) / 180;
    const dir = new THREE.Vector3(0, Math.cos(a), -Math.sin(a));
    const up = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
    const th = Math.tan((fov * Math.PI) / 360);
    const { top, bottom, left, right } = this.insets;
    // The part of the screen the table may use, in normalised device coordinates.
    const ny1 = 1 - (2 * top) / this.h;
    const ny0 = -1 + (2 * bottom) / this.h;
    const nx0 = -1 + (2 * left) / this.w;
    const nx1 = 1 - (2 * right) / this.w;
    const pts: [number, number, number][] = [];
    for (const x of [box.x0, box.x1]) for (const y of [box.y0, box.y1]) pts.push([x, y, 0]);
    for (const x of [box.x0, box.x1]) pts.push([x, box.y1, box.z1]);
    const asp = this.w / this.h;
    // For a given distance, slide along the table until the view is centred, then see whether it fits.
    const solve = (d: number) => {
      let cy = (box.y0 + box.y1) / 2;
      let lo = 0;
      let hi = 0;
      let half = 0;
      let behind = false;
      for (let i = 0; i < 18; i++) {
        behind = false;
        lo = 9; hi = -9; half = 0;
        for (const [x, y, z] of pts) {
          const ry = y - cy;
          const depth = Math.max(60, d + ry * dir.y + z * dir.z);
          if (depth === 60) behind = true;
          const vy = (ry * up.y + z * up.z) / (depth * th);
          lo = Math.min(lo, vy);
          hi = Math.max(hi, vy);
          half = Math.max(half, Math.abs(x - (box.x0 + box.x1) / 2) / (depth * th * asp));
        }
        cy += (((lo + hi) / 2 - (ny0 + ny1) / 2) * d * th) / up.y;
      }
      return { cy, fits: !behind && hi - lo <= ny1 - ny0 && half * 2 <= nx1 - nx0 };
    };
    let a0 = 200;
    let a1 = 8000;
    for (let i = 0; i < 18; i++) {
      const mid = (a0 + a1) / 2;
      if (solve(mid).fits) a1 = mid;
      else a0 = mid;
    }
    const d = a1 / this.tuning.zoom;
    const { cy } = solve(d);
    const cx = (box.x0 + box.x1) / 2;
    // Slide the picture sideways, without skewing the perspective, if something covers one side.
    const slide = -((nx0 + nx1) / 4) * this.w;
    if (Math.abs(slide) > 1) this.camera.setViewOffset(this.w, this.h, slide, 0, this.w, this.h);
    else this.camera.clearViewOffset();
    const m = this.tuning.motion;
    const target = new THREE.Vector3(cx - shake.x * 1.6 * m, cy - shake.y * 1.6 * m, 0);
    const pos = target.clone().addScaledVector(dir, -d);
    const rot = new THREE.Matrix4().makeRotationX(this.tilt);
    this.camera.fov = fov;
    this.camera.near = Math.max(20, d * 0.12);
    this.camera.updateProjectionMatrix();
    this.camera.up.copy(up.applyMatrix4(rot));
    this.camera.position.copy(pos.applyMatrix4(rot));
    this.camera.lookAt(target.applyMatrix4(rot));
  }

  /** Free camera for looking over the machine while paused. */
  inspect(on: boolean) {
    if (on && !this.controls) {
      this.controls = new OrbitControls(this.camera, this.canvas);
      this.camera.up.set(0, 1, 0);
      this.camera.clearViewOffset();
      this.controls.target.copy(new THREE.Vector3(10, 520, 30).applyMatrix4(new THREE.Matrix4().makeRotationX(this.tilt)));
      this.controls.minDistance = 160;
      this.controls.maxDistance = 2600;
      this.controls.maxPolarAngle = 1.5;
      this.controls.enableDamping = true;
      this.controls.update();
    } else if (!on && this.controls) {
      this.controls.dispose();
      this.controls = null;
      this.view = null;
    }
  }
  get inspecting() {
    return this.controls !== null;
  }

  // ------------------------------------------------------------------ frame
  render(world: World | null, dt: number, alpha: number) {
    const t = this.table;
    if (!t) return;
    this.frame++;
    this.renderer.info.reset();
    t.update(dt, alpha);
    this.trails?.update(world, dt);
    if (this.controls) this.controls.update();
    else this.aim(world, dt, world ? world.cab : { x: 0, y: 0 });
    const wide = this.mode === 'cabinet' || this.inspecting;
    this.room.visible = wide;
    this.scene.background = wide ? this.dark : this.backdrop;
    this.scene.updateMatrixWorld();
    this.captureBall(t, world);
    if (this.reflectU.kRefl.value) this.captureReflection(t);
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.drawCalls = this.renderer.info.render.calls;
  }

  private captureBall(t: TableScene, world: World | null) {
    const every = QUALITY[this.quality].cube;
    const first = this.cubeFrame < 0;
    if (!first && (every === 0 || this.frame - this.cubeFrame < every)) return;
    this.cubeFrame = this.frame;
    const b = world?.balls.find((x) => x.state === 'free' && x.x < 230);
    const at = new THREE.Vector3(b ? b.x : 0, b ? b.y : 420, b ? Math.max(b.z, 13.5) + 4 : 24);
    this.cube.position.copy(at.applyMatrix4(t.root.matrixWorld));
    this.cube.updateMatrixWorld();
    const roomWas = this.room.visible;
    this.room.visible = true;
    this.scene.background = this.dark;
    for (const m of t.balls) m.layers.set(3);
    const k = this.reflectU.kRefl.value;
    this.reflectU.kRefl.value = 0;
    const sh = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = first;
    this.cube.update(this.renderer, this.scene);
    this.renderer.shadowMap.autoUpdate = sh;
    this.reflectU.kRefl.value = k;
    for (const m of t.balls) m.layers.set(0);
    this.room.visible = roomWas;
    this.scene.background = roomWas ? this.dark : this.backdrop;
  }

  private captureReflection(t: TableScene) {
    const cam = this.camera;
    const v = this.reflectCam;
    const n = new THREE.Vector3(0, 0, 1).transformDirection(t.root.matrixWorld);
    const p = new THREE.Vector3().setFromMatrixPosition(t.root.matrixWorld);
    const mirror = (q: THREE.Vector3) => q.sub(n.clone().multiplyScalar(2 * q.clone().sub(p).dot(n)));
    const eye = mirror(cam.position.clone());
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld);
    const upv = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld);
    const reflectDir = (q: THREE.Vector3) => q.sub(n.clone().multiplyScalar(2 * q.dot(n)));
    v.position.copy(eye);
    v.up.copy(reflectDir(upv));
    v.lookAt(eye.clone().add(reflectDir(fwd)));
    v.updateMatrixWorld();
    v.projectionMatrix.copy(cam.projectionMatrix);
    v.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    this.reflectU.mRefl.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // Clip at the playfield surface so nothing beneath it shows up in the mirror.
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p.clone().addScaledVector(n, 0.8)).applyMatrix4(v.matrixWorldInverse);
    const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1;
    e[14] = c.w;
    const r = this.renderer;
    const was = r.getRenderTarget();
    const sh = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    t.playfield.visible = false;
    const bg = this.scene.background;
    this.scene.background = this.dark;
    r.setRenderTarget(this.reflectRT);
    r.clear();
    r.render(this.scene, v);
    r.setRenderTarget(was);
    t.playfield.visible = true;
    this.scene.background = bg;
    r.shadowMap.autoUpdate = sh;
  }
}

/** The arcade hall, out of focus and dimmed, so the table stands out against it. */
function blurred(img: CanvasImageSource) {
  const small = document.createElement('canvas');
  small.width = 96;
  small.height = 54;
  small.getContext('2d')!.drawImage(img, 0, 0, 96, 54);
  const el = document.createElement('canvas');
  el.width = 768;
  el.height = 432;
  const c = el.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  c.drawImage(small, 0, 0, 768, 432);
  // A few offset passes turn the enlarged pixels into a smooth blur on every browser.
  for (const d of [10, 5, 3]) {
    c.globalAlpha = 0.5;
    c.drawImage(el, d, d);
    c.drawImage(el, -d, -d);
    c.drawImage(el, d, -d);
    c.drawImage(el, -d, d);
  }
  c.globalAlpha = 1;
  c.fillStyle = 'rgba(3,4,12,.62)';
  c.fillRect(0, 0, 768, 432);
  return el;
}
function drawFloor() {
  const el = document.createElement('canvas');
  el.width = el.height = 1024;
  const c = el.getContext('2d')!;
  c.fillStyle = '#04050c';
  c.fillRect(0, 0, 1024, 1024);
  const glow = (x: number, y: number, rx: number, ry: number, col: string) => {
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  };
  glow(330, 420, 130, 420, 'rgba(255,30,56,.3)');
  glow(694, 420, 130, 420, 'rgba(24,200,255,.28)');
  glow(512, 260, 260, 260, 'rgba(255,160,50,.26)');
  c.strokeStyle = 'rgba(210,150,60,.22)';
  c.lineWidth = 2;
  for (let i = -8; i <= 8; i++) {
    c.beginPath();
    c.moveTo(512, 1100);
    c.lineTo(512 + i * 130, 0);
    c.stroke();
  }
  return el;
}
