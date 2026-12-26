import type { Settings } from './save';

export interface InputTarget {
  flipper(side: 'left' | 'right', down: boolean): void;
  nudge(dir: 'left' | 'right' | 'up', strength: number): void;
  pull(amount: number): void;
  launch(): void;
  action(): void;
  camera(): void;
  pause(): void;
  /** Is a ball waiting on the plunger? */
  readonly waiting: boolean;
  /** Is the table taking input (not paused or in a menu)? */
  readonly live: boolean;
}

const LEFT = ['ShiftLeft', 'KeyZ', 'ArrowLeft'];
const RIGHT = ['ShiftRight', 'Slash', 'ArrowRight'];
/** How far a finger drags for a full pull, in CSS pixels. */
const DRAG = 170;

/** Keyboard, touch, controller and motion, all turned into the same few actions. */
export class Input {
  private keys = new Set<string>();
  private space = 0;
  private touches = new Map<number, { side: 'left' | 'right'; y: number; pulling: boolean }>();
  private pad = { left: false, right: false, buttons: [] as boolean[], stick: '', pull: 0 };
  private motionAt = 0;

  constructor(private readonly area: HTMLElement, private readonly t: InputTarget, private readonly s: () => Settings) {
    addEventListener('keydown', (e) => this.key(e, true));
    addEventListener('keyup', (e) => this.key(e, false));
    addEventListener('blur', () => this.release());
    area.addEventListener('pointerdown', (e) => this.down(e));
    area.addEventListener('pointermove', (e) => this.move(e));
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) area.addEventListener(n, (e) => this.up(e));
    // Stop the page scrolling, zooming or selecting text under a fast thumb.
    for (const n of ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'dblclick']) area.addEventListener(n, (e) => {
        // Cancelling a touch also cancels its click, so leave the buttons alone.
        if (!(e.target as HTMLElement).closest('button')) e.preventDefault();
      }, { passive: false });
    addEventListener('devicemotion', (e) => this.motion(e));
  }

  /** Let go of everything: used when pausing or losing focus. */
  release() {
    this.keys.clear();
    this.touches.clear();
    this.space = 0;
    this.pad.left = this.pad.right = false;
    this.t.pull(0);
    this.t.flipper('left', false);
    this.t.flipper('right', false);
  }

  private sync() {
    const held = (k: string[]) => k.some((x) => this.keys.has(x));
    const touch = (s: string) => [...this.touches.values()].some((p) => p.side === s && !p.pulling);
    this.t.flipper('left', held(LEFT) || touch('left') || this.pad.left);
    this.t.flipper('right', held(RIGHT) || touch('right') || this.pad.right);
  }

  private key(e: KeyboardEvent, down: boolean) {
    const el = e.target as HTMLElement | null;
    if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
    if (e.code === 'Escape' && down && !e.repeat) return this.t.pause();
    if (!this.t.live) return;
    if ([...LEFT, ...RIGHT, 'Space', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (down) {
      this.keys.add(e.code);
      const n = this.s().nudge;
      if (e.code === 'KeyA') this.t.nudge('left', n);
      if (e.code === 'KeyD') this.t.nudge('right', n);
      if (e.code === 'KeyW' || e.code === 'ArrowUp') this.t.nudge('up', n);
      if (e.code === 'KeyE') this.t.action();
      if (e.code === 'KeyC') this.t.camera();
    } else {
      this.keys.delete(e.code);
      if ((e.code === 'Space' || e.code === 'ArrowDown' || e.code === 'Enter') && this.space > 0) {
        this.space = 0;
        this.t.launch();
      }
    }
    // Some systems lose a Shift key-up when both are held; the event says which are really down.
    if (!e.shiftKey) {
      this.keys.delete('ShiftLeft');
      this.keys.delete('ShiftRight');
    }
    this.sync();
  }

  private down(e: PointerEvent) {
    if (!this.t.live || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const r = this.area.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const side = e.pointerType === 'mouse' ? (e.button === 2 ? 'right' : x < 0.5 ? 'left' : 'right') : x < this.s().split ? 'left' : 'right';
    try {
      this.area.setPointerCapture(e.pointerId);
    } catch {
      /* The pointer has already gone. */
    }
    this.touches.set(e.pointerId, { side, y: e.clientY, pulling: false });
    this.sync();
  }
  private move(e: PointerEvent) {
    const p = this.touches.get(e.pointerId);
    if (!p || !this.t.live) return;
    const dy = e.clientY - p.y;
    if (!p.pulling && this.t.waiting && dy > 14) {
      p.pulling = true;
      this.sync();
    }
    if (p.pulling) this.t.pull(Math.max(0, Math.min(1, (dy - 14) / DRAG)));
  }
  private up(e: PointerEvent) {
    const p = this.touches.get(e.pointerId);
    if (!p) return;
    this.touches.delete(e.pointerId);
    if (p.pulling) this.t.launch();
    this.sync();
  }

  private motion(e: DeviceMotionEvent) {
    if (!this.s().motionNudge || !this.t.live || !e.acceleration) return;
    const now = performance.now();
    const x = e.acceleration.x ?? 0;
    const y = e.acceleration.y ?? 0;
    if (now - this.motionAt < 260 || Math.hypot(x, y) < 5.5) return;
    this.motionAt = now;
    const k = Math.min(1.3, Math.hypot(x, y) / 11) * this.s().nudge;
    if (Math.abs(y) > Math.abs(x) * 1.3) this.t.nudge('up', k);
    else this.t.nudge(x > 0 ? 'right' : 'left', k);
  }

  /** Call once a frame: the held spring and the controller. */
  poll(dt: number) {
    if (this.t.live && this.t.waiting && ['Space', 'ArrowDown', 'Enter'].some((k) => this.keys.has(k))) {
      this.space = Math.min(1, this.space + dt / 1.25);
      this.t.pull(this.space);
    }
    const pads = navigator.getGamepads?.() ?? [];
    const g = [...pads].find((p) => p && p.connected);
    if (!g) return;
    const b = g.buttons.map((x) => x.pressed);
    const was = this.pad.buttons;
    const hit = (i: number) => b[i] && !was[i];
    this.pad.buttons = b;
    if (hit(9)) this.t.pause();
    if (!this.t.live) return;
    const l = !!(b[4] || b[6]);
    const r = !!(b[5] || b[7]);
    if (l !== this.pad.left || r !== this.pad.right) {
      this.pad.left = l;
      this.pad.right = r;
      this.sync();
    }
    if (hit(0)) this.t.action();
    if (hit(3)) this.t.camera();
    const [ax = 0, ay = 0, , ry = 0] = g.axes;
    const stick = ax < -0.65 ? 'left' : ax > 0.65 ? 'right' : ay < -0.65 ? 'up' : '';
    if (stick && stick !== this.pad.stick) this.t.nudge(stick as 'left', this.s().nudge);
    this.pad.stick = stick;
    // Right stick is the plunger: ease it back, let it spring forward to launch.
    if (this.t.waiting) {
      const pull = ry > 0.12 ? (ry - 0.12) / 0.88 : 0;
      if (pull > 0) {
        this.t.pull(pull);
        if (this.pad.pull - pull > 0.35) {
          this.t.pull(this.pad.pull);
          this.t.launch();
          this.pad.pull = 0;
        } else this.pad.pull = pull;
      } else if (this.pad.pull > 0.05) {
        this.t.pull(this.pad.pull);
        this.t.launch();
        this.pad.pull = 0;
      }
    }
  }
}

/** iPhones only share motion after the player agrees to a system prompt, which must follow a tap. */
export async function askForMotion(): Promise<boolean> {
  const D = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (!D) return false;
  if (!D.requestPermission) return true;
  try {
    return (await D.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}
