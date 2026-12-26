import * as THREE from 'three';
import { Audio } from '../core/audio';
import { Input, askForMotion, type InputTarget } from '../core/input';
import { SaveFile, migrate, type Difficulty, type Settings } from '../core/save';
import type { Game } from '../game/game';
import type { Cue } from '../game/types';
import { DT } from '../physics/world';
import { DebugView } from '../render/debug';
import { Dmd } from '../render/dmd';
import { CAMERA_NAMES, Stage, type CameraMode, type Quality } from '../render/stage';
import { createGoldenMetropolis, GOLDEN_METROPOLIS } from '../tables/golden-metropolis';
import { INSERTS, ART, drawPlayfield } from '../tables/golden-metropolis/art';
import { buildScene, reduceFlashing } from '../tables/golden-metropolis/scene';
import { clock, h, num } from './dom';

const TABLE = GOLDEN_METROPOLIS;
/** Hosted as a standalone preview, where there's no website beside the game and downloads are blocked. */
const FRAMED = document.documentElement.dataset.preview === 'yes';
export const DIFFICULTY: Record<Difficulty, { name: string; text: string; save: number; warnings: number; slope: number }> = {
  casual: { name: 'Casual', text: '25-second ball save, 3 tilt warnings, gentler slope', save: 25, warnings: 3, slope: 5.8 },
  standard: { name: 'Standard', text: '12-second ball save, 2 tilt warnings', save: 12, warnings: 2, slope: 6.5 },
  tournament: { name: 'Tournament', text: 'No ball save, 1 tilt warning, steeper slope', save: 0, warnings: 1, slope: 6.8 },
};
type Built = ReturnType<typeof createGoldenMetropolis>;
type ScreenName = 'title' | 'game' | 'pause' | 'over' | 'inspect';

export class App {
  readonly save = new SaveFile();
  readonly audio = new Audio();
  readonly dmd = new Dmd();
  stage!: Stage;
  current: Built | null = null;
  private input!: Input;
  private screen: ScreenName = 'title';
  private readonly view = h('div', { class: 'view' });
  private readonly canvas = h('canvas', { class: 'stage', 'aria-label': 'Pinball table' });
  private readonly hud = h('div', { class: 'hud', hidden: true });
  private readonly layer = h('div', { class: 'layer' });
  private readonly pads = h('div', { class: 'pads', hidden: true });
  private readonly objTitle = h('b', {});
  private readonly objText = h('span', { class: 'say' });
  private readonly objTime = h('span', { class: 'time' });
  private readonly objPips = h('span', { class: 'pips' });
  private readonly board = h('ol', { class: 'players' });
  private readonly gauge = h('div', { class: 'gauge', hidden: true }, h('i', {}), h('span', {}, 'Pull down to launch'));
  private readonly liveText = h('div', { class: 'sr', 'aria-live': 'polite' });
  private readonly dmdTex = new THREE.CanvasTexture(this.dmd.canvas);
  private logo!: THREE.Texture;
  private glass!: THREE.Texture;
  private studio!: THREE.Texture;
  private debug: DebugView | null = null;
  private last = 0;
  private acc = 0;
  private hudKey = '';
  private padsLast = 0;
  private lock: { release(): Promise<void> } | null = null;
  private tally = { multiballs: 0, missions: 0, wizard: 0 };
  /** Set by tests to drive the clock by hand. */
  manual = false;

  constructor(private readonly root: HTMLElement) {}

  get settings() {
    return this.save.profile.settings;
  }
  get game(): Game | null {
    return this.current?.game ?? null;
  }

  async boot() {
    this.root.append(this.view, this.layer, this.liveText);
    this.view.append(this.canvas, this.pads, this.gauge, this.hud);
    this.layer.append(h('div', { class: 'loading' }, h('img', { src: './art/logo.webp', alt: 'Pinball Empire' }), h('p', {}, 'Polishing the glass')));
    const load = new THREE.TextureLoader();
    const tex = async (u: string) => {
      const t = await load.loadAsync(u);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
    const fonts = Promise.all([document.fonts.load('40px Limelight'), document.fonts.load('700 20px "Josefin Sans Variable"')]).catch(() => undefined);
    const [hall, logo, glass, studio] = await Promise.all([tex('./art/arcade-hall.jpg'), tex('./art/logo.webp'), tex('./art/golden-metropolis.jpg'), tex('./art/tinymana.webp'), fonts, this.save.load()]);
    this.logo = logo;
    this.glass = glass;
    this.studio = studio;
    this.dmdTex.colorSpace = THREE.SRGBColorSpace;
    this.stage = new Stage(this.canvas, TABLE.layout.slope, hall);
    this.stage.quality = this.pickQuality();
    this.buildHud();
    this.input = new Input(this.view, this.target(), () => this.settings);
    this.applySettings();
    this.attract();
    addEventListener('resize', () => this.layout());
    new ResizeObserver(() => this.layout()).observe(this.view);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.screen === 'game') this.pause();
        this.audio.suspend();
        void this.save.write();
      } else if (this.screen !== 'title') this.audio.unlock();
    });
    for (const n of ['pointerdown', 'keydown']) addEventListener(n, () => this.audio.unlock());
    if (new URLSearchParams(location.search).has('debug')) this.toggleDebug();
    addEventListener('keydown', (e) => {
      if (e.code === 'F2') this.toggleDebug();
    });
    this.title();
    requestAnimationFrame((t) => this.frame(t));
  }

  private toggleDebug() {
    if (this.debug) {
      this.debug.dispose();
      this.debug = null;
    } else {
      this.debug = new DebugView(this.stage, this.root);
      if (this.game) this.debug.attach(this.game);
    }
  }

  private pickQuality(): Quality {
    const q = this.settings.quality;
    if (q !== 'auto') return q;
    const mobile = matchMedia('(pointer: coarse)').matches;
    return mobile ? 'medium' : 'high';
  }

  applySettings() {
    const s = this.settings;
    this.stage.mode = s.camera;
    this.stage.tuning = { ...s.tuning };
    if (s.quality !== 'auto' && s.quality !== this.stage.quality) this.stage.setQuality(s.quality);
    this.audio.setVolumes(s.volume);
    reduceFlashing.value = s.reduceFlashing;
    this.view.classList.toggle('lefty', s.leftHanded);
    this.pads.hidden = !(s.touchNudge && this.screen === 'game' && matchMedia('(pointer: coarse)').matches);
    this.layout();
  }

  // ------------------------------------------------------------------ games
  private make(players: number, d: Difficulty, seed = Date.now()) {
    const o = DIFFICULTY[d];
    const t = createGoldenMetropolis({ players, ballsPerGame: 3, ballSaveSeconds: o.save, tiltWarnings: o.warnings, seed, slope: o.slope });
    this.current = t;
    const scene = buildScene(t.game, t.mechs, this.stage.materials, { backglass: this.glass, logo: this.logo, dmd: this.dmdTex, studio: this.studio }, { texture: this.stage.renderer.capabilities.maxTextureSize >= 4096 ? 2048 : 1024 });
    this.scene = scene;
    this.stage.setTable(scene);
    this.debug?.attach(t.game);
    return t;
  }
  private scene: ReturnType<typeof buildScene> | null = null;

  /** The table behind the menu, with its lights running. */
  private attract() {
    const t = this.make(1, 'standard', 7);
    const ids = INSERTS.map((i) => i.id);
    ids.forEach((id, i) => t.game.lamp(id, i % 3 === 0 ? 'blink' : i % 3 === 1 ? 'pulse' : 'on', i % 5 === 0 ? 'cyan' : 'gold'));
  }

  start(players: number, difficulty: Difficulty) {
    const s = this.settings;
    s.players = players;
    s.difficulty = difficulty;
    this.save.touch();
    this.audio.unlock();
    this.audio.play('coin');
    const t = this.make(players, difficulty);
    this.dmd.clear();
    this.tally = { multiballs: 0, missions: 0, wizard: 0 };
    t.game.start();
    this.show('game');
    void this.wake(true);
  }

  private async wake(on: boolean) {
    try {
      if (on) {
        const n = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
        this.lock = (await n.wakeLock?.request('screen')) ?? null;
      } else {
        await this.lock?.release();
        this.lock = null;
      }
    } catch {
      /* The screen may dim; nothing else changes. */
    }
  }

  private target(): InputTarget {
    const app = this;
    return {
      flipper: (s, d) => app.game?.flipper(s, d),
      nudge: (d, k) => {
        app.game?.nudge(d, k);
        app.buzz(12);
      },
      pull: (a) => app.game?.pull(a),
      launch: () => app.game?.launch(),
      action: () => app.nextMission(),
      camera: () => app.cycleCamera(),
      pause: () => {
        if (app.screen === 'game') app.pause();
        else if (app.screen === 'pause') app.resume();
        else if (app.screen === 'inspect') app.endInspect();
      },
      get waiting() {
        return app.game?.waiting ?? false;
      },
      get live() {
        return app.screen === 'game';
      },
    };
  }

  /** The table's action button: pick which mission the station starts next. */
  private nextMission() {
    if (this.current?.rules.chooseMission()) this.audio.play('menu');
  }
  private cycleCamera() {
    const all = Object.keys(CAMERA_NAMES) as CameraMode[];
    const s = this.settings;
    s.camera = all[(all.indexOf(s.camera) + 1) % all.length];
    this.stage.mode = s.camera;
    this.save.touch();
    this.toast(CAMERA_NAMES[s.camera]);
  }
  private toast(text: string) {
    const t = h('div', { class: 'toast' }, text);
    this.root.append(t);
    setTimeout(() => t.remove(), 1300);
  }
  private buzz(ms: number) {
    if (this.settings.vibration) navigator.vibrate?.(ms);
  }

  pause() {
    this.input.release();
    this.show('pause');
    this.audio.mood('off');
  }
  resume() {
    this.stage.inspect(false);
    this.show('game');
  }
  private startInspect() {
    this.show('inspect');
    this.stage.inspect(true);
  }
  private endInspect() {
    this.stage.inspect(false);
    this.show('pause');
  }

  // ------------------------------------------------------------------ frame
  private frame(t: number) {
    requestAnimationFrame((n) => this.frame(n));
    if (this.manual) return;
    const raw = (t - this.last) / 1000;
    this.last = t;
    this.step(Math.min(raw, 0.1), raw);
  }

  step(dt: number, raw = dt) {
    this.input.poll(dt);
    const g = this.game;
    const playing = this.screen === 'game';
    let alpha = 0;
    if (g && playing) {
      this.acc += dt;
      const steps = Math.min(200, Math.floor(this.acc / DT));
      this.acc -= steps * DT;
      if (this.acc > 0.05) this.acc = 0;
      g.advance(steps);
      alpha = this.acc;
      this.audio.physics(g.physical);
      for (const e of g.physical) {
        if (e.type === 'kick') {
          this.scene?.onKick(e.id);
          this.buzz(e.kind === 'bumper' ? 14 : 10);
        } else if (e.type === 'flipperStop' && e.up) this.buzz(6);
      }
      for (const c of g.cues.splice(0)) this.cue(c);
      this.audio.mood(g.phase !== 'play' ? 'main' : this.current!.rules.mode !== 'none' ? 'multiball' : this.current!.rules.s.active ? 'mission' : 'main');
      this.updateHud(g);
      this.adapt(raw);
    }
    this.audio.update(g?.world ?? null, dt, playing);
    this.dmd.update(playing || this.screen === 'pause' || this.screen === 'over' ? g : null, dt);
    if (this.dmd.dirty) {
      this.dmdTex.needsUpdate = true;
      this.dmd.dirty = false;
    }
    if (this.screen === 'title' && this.titleCovers) return;
    this.stage.render(g?.world ?? null, playing || this.screen !== 'pause' ? dt : 0, alpha);
    this.debug?.update(raw);
  }
  private titleCovers = true;

  /**
   * On Auto, give up effects before sharpness if the frame rate sags. If a step down doesn't help,
   * something else is setting the pace (Low Power Mode caps phones at 30), so put the picture back and stop.
   */
  private adapt(raw: number) {
    if (this.settings.quality !== 'auto' || raw > 0.25 || this.debug || this.settled) return;
    this.frames.push(raw);
    if (this.frames.length < 150) return;
    const mid = this.frames.sort((a, b) => a - b)[75];
    this.frames = [];
    if (this.stepped) {
      const { was, quality, dpr } = this.stepped;
      this.stepped = null;
      if (mid > was * 0.86) {
        this.stage.setQuality(quality, dpr);
        this.settled = true;
        return;
      }
    }
    if (mid < 1 / 46) return;
    const { quality, maxDpr } = this.stage;
    const next: [Quality, number] | null =
      quality === 'high' ? ['medium', 3] : quality === 'medium' && maxDpr > 2.25 ? ['medium', 2.25] : quality === 'medium' ? ['low', 2.25] : maxDpr > 1.6 ? ['low', 1.6] : null;
    if (!next) {
      this.settled = true;
      return;
    }
    this.stepped = { was: mid, quality, dpr: maxDpr };
    this.stage.setQuality(...next);
  }
  private frames: number[] = [];
  private stepped: { was: number; quality: Quality; dpr: number } | null = null;
  private settled = false;

  private cue(c: Cue) {
    this.scene?.onCue(c);
    switch (c.type) {
      case 'sound':
        this.audio.play(c.id, c.gain);
        break;
      case 'message':
        this.dmd.say(c.title, c.sub ?? '', c.ms, !!c.big);
        if (c.big) this.liveText.textContent = `${c.title}. ${c.sub ?? ''}`;
        break;
      case 'show':
        if (c.id === 'multiball') this.tally.multiballs++;
        if (c.id === 'wizard') this.tally.wizard++;
        if (c.id !== 'skill' && c.id !== 'mission') this.buzz(60);
        break;
      case 'ballStart':
        if ((this.game?.players.length ?? 1) > 1) this.dmd.say(`Player ${c.player + 1}`, `Ball ${c.ball}`, 1800, true);
        break;
      case 'gameOver':
        this.finish();
        break;
    }
  }

  // ------------------------------------------------------------------ HUD
  private buildHud() {
    const icon = (d: string, label: string, f: () => void) => {
      const b = h('button', { class: 'icon', 'aria-label': label, title: label, onclick: f });
      b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
      return b;
    };
    this.dmd.canvas.className = 'dmd';
    this.dmd.canvas.setAttribute('role', 'img');
    this.dmd.canvas.setAttribute('aria-label', 'Score display');
    const obj = h('button', { class: 'objective', title: 'Change the next mission', onclick: () => this.nextMission() }, h('span', { class: 'words' }, h('span', { class: 'top' }, this.objTitle, this.objPips), this.objText), this.objTime);
    this.hud.append(
      this.dmd.canvas,
      h('div', { class: 'bar' }, obj, icon('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.4"/>', 'Change camera', () => this.cycleCamera()), icon('<path d="M8 5v14M16 5v14"/>', 'Pause', () => this.pause())),
      this.board,
    );
    const pad = (cls: string, d: 'left' | 'right' | 'up', label: string, path: string) => {
      const b = h('button', { class: `pad ${cls}`, 'aria-label': label });
      b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const now = performance.now();
        if (now - this.padsLast < 90) return;
        this.padsLast = now;
        this.game?.nudge(d, this.settings.nudge);
        this.buzz(12);
      });
      return b;
    };
    this.pads.append(
      pad('pl', 'right', 'Nudge right', 'M9 5l7 7-7 7'),
      pad('pr', 'left', 'Nudge left', 'M15 5l-7 7 7 7'),
      pad('pu', 'up', 'Nudge forward', 'M5 15l7-7 7 7'),
    );
  }

  private layout() {
    if (!this.stage) return;
    this.stage.resize();
    const W = this.view.clientWidth;
    const H = this.view.clientHeight;
    const wide = W / H > 0.72;
    this.view.classList.toggle('wide', wide);
    const inGame = this.screen !== 'title';
    if (!inGame) this.stage.insets = { top: 0, bottom: 0, left: 0, right: 0 };
    else if (wide) {
      // Side by side when there isn't room to centre the table without covering it.
      const side = this.hud.getBoundingClientRect().right;
      this.stage.insets = { top: 8, bottom: 6, left: W / H < 1.45 ? side : 0, right: 0 };
    }
    else {
      const r = this.hud.getBoundingClientRect();
      const safe = parseFloat(getComputedStyle(this.view).getPropertyValue('--safe-b')) || 0;
      this.stage.insets = { top: Math.min(H * 0.32, r.height + 4), bottom: 4 + safe, left: 0, right: 0 };
    }
  }

  private updateHud(g: Game) {
    const r = this.current!.rules;
    const o = g.phase === 'play' ? r.objective() : { title: g.phase === 'bonus' ? 'End of ball bonus' : 'Game over', detail: g.phase === 'bonus' ? 'Hold a flipper to hurry it along' : '' };
    const time = 'time' in o && o.time !== undefined ? Math.ceil(o.time) : null;
    const prog = 'progress' in o ? o.progress : undefined;
    const pull = g.waiting ? Math.round(g.world.pull * 100) : -1;
    const key = [o.title, o.detail, time, prog, pull, g.current, g.players.map((p) => p.score)].join('|');
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.objTitle.textContent = o.title;
    this.objText.textContent = o.detail;
    this.objTime.textContent = time === null ? '' : String(time);
    this.objTime.classList.toggle('low', time !== null && time <= 10);
    const [a, b] = prog ?? [0, 0];
    this.objPips.replaceChildren(...(b > 0 && b <= 7 ? Array.from({ length: b }, (_, i) => h('i', { class: i < a ? 'on' : '' })) : b ? [h('em', {}, `${a}/${b}`)] : []));
    this.gauge.hidden = pull < 0;
    if (pull >= 0) {
      (this.gauge.firstElementChild as HTMLElement).style.setProperty('--p', `${pull}%`);
      this.gauge.lastElementChild!.textContent = pull > 0 ? `${pull}%` : matchMedia('(pointer: coarse)').matches ? 'Pull down, let go' : 'Hold Space, let go';
    }
    if (this.board.hidden !== g.players.length < 2) {
      this.board.hidden = g.players.length < 2;
      this.layout();
    }
    if (g.players.length > 1) this.board.replaceChildren(...g.players.map((p, i) => h('li', { class: i === g.current ? 'on' : '' }, h('span', {}, `P${i + 1}`), num(p.score))));
  }

  // ------------------------------------------------------------------ screens
  private show(s: ScreenName) {
    const was = this.screen;
    this.screen = s;
    this.titleCovers = s === 'title';
    this.layer.replaceChildren();
    this.layer.className = `layer ${s}`;
    this.hud.hidden = s === 'title' || s === 'inspect';
    this.gauge.hidden = true;
    this.hudKey = '';
    this.applySettings();
    if (s === 'pause') this.pauseMenu();
    if (s === 'inspect') this.layer.append(h('div', { class: 'inspectbar' }, h('span', {}, 'Drag to look around. Pinch or scroll to zoom.'), h('button', { class: 'btn', onclick: () => this.endInspect() }, 'Done')));
    if (s === 'title' && was !== 'title') void this.wake(false);
  }
  private button(label: string, f: () => void, cls = 'btn') {
    return h('button', { class: cls, onclick: () => { this.audio.unlock(); this.audio.play('menu'); f(); } }, label);
  }

  title() {
    this.show('title');
    this.audio.mood('off');
    const best = this.save.scores(TABLE.id)[0];
    this.layer.append(
      h('div', { class: 'titleart', role: 'img', 'aria-label': 'Pinball Empire' }),
      h('div', { class: 'titlemenu' },
        h('img', { class: 'logo', src: './art/logo.webp', alt: 'Pinball Empire' }),
        h('nav', {},
          this.button('Play', () => this.setup(), 'btn main'),
          this.button('Table guide', () => this.guide()),
          this.button('High scores', () => this.scores()),
          this.button('Settings', () => this.options()),
        ),
        h('p', { class: 'now' }, h('b', {}, TABLE.name), best ? `Best: ${num(best.score)}` : 'Table 1 of the Empire'),
        h('footer', {}, FRAMED ? '' : h('a', { class: 'site', href: './index.html' }, 'About the game'), h('img', { class: 'studio', src: './art/tinymana.webp', alt: 'Tiny Mana Studios' })),
      ),
    );
    this.focus('.btn.main');
  }

  private panel(title: string, body: (Node | string)[], close: () => void, wide = false) {
    const p = h('div', { class: `panel${wide ? ' wide' : ''}`, role: 'dialog', 'aria-label': title, 'aria-modal': 'true' },
      h('header', {}, h('h2', {}, title), h('button', { class: 'close', 'aria-label': 'Close', onclick: () => { this.audio.play('menu'); shell.remove(); close(); } }, '\u00d7')),
      h('div', { class: 'body' }, ...body),
    );
    const shell = h('div', { class: 'shell' }, p);
    this.layer.append(shell);
    this.focus(p.querySelector('.body button') ? '.shell:last-child .body button' : '.shell:last-child .close');
    return shell;
  }
  private choice<T extends string | number>(label: string, options: [T, string][], value: T, set: (v: T) => void) {
    const row = h('div', { class: 'choice', role: 'radiogroup', 'aria-label': label });
    for (const [v, text] of options) {
      const b = h('button', { role: 'radio', 'aria-checked': String(v === value), onclick: () => {
        for (const c of row.children) c.setAttribute('aria-checked', 'false');
        b.setAttribute('aria-checked', 'true');
        this.audio.play('menu');
        set(v);
      } }, text);
      row.append(b);
    }
    return h('div', { class: 'field' }, h('label', {}, label), row);
  }

  /** Keyboard and controller players start on a sensible button. On touch it would only draw a stray outline. */
  private focus(sel: string) {
    if (!matchMedia('(pointer: coarse)').matches) (this.layer.querySelector(sel) as HTMLElement | null)?.focus({ preventScroll: true });
  }

  private setup() {
    let players = this.settings.players;
    let diff = this.settings.difficulty;
    const note = h('p', { class: 'hint' }, DIFFICULTY[diff].text);
    this.panel('Golden Metropolis', [
      this.choice('Players', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], players, (v) => (players = v)),
      this.choice('Difficulty', (Object.keys(DIFFICULTY) as Difficulty[]).map((d) => [d, DIFFICULTY[d].name]), diff, (v) => {
        diff = v;
        note.textContent = DIFFICULTY[v].text;
      }),
      note,
      h('p', { class: 'keys' }, matchMedia('(pointer: coarse)').matches ? 'Tap the left or right half of the screen to flip. Pull down to launch.' : 'Shift keys flip. Hold Space to launch. A, D and W nudge. C changes camera.'),
      this.button('Start game', () => this.start(players, diff), 'btn main'),
    ], () => undefined);
  }

  private pauseMenu() {
    this.layer.append(h('div', { class: 'shell' }, h('div', { class: 'panel', role: 'dialog', 'aria-label': 'Paused' },
      h('header', {}, h('h2', {}, 'Paused')),
      h('div', { class: 'body menu' },
        this.button('Resume', () => this.resume(), 'btn main'),
        this.button('Table guide', () => this.guide()),
        this.button('Look around the table', () => this.startInspect()),
        this.button('Settings', () => this.options()),
        this.button('End game', () => this.confirmQuit()),
      ))));
    this.focus('.btn.main');
  }
  private confirmQuit() {
    const s = this.panel('End this game?', [
      h('p', {}, 'The score so far won’t be saved to the high scores.'),
      this.button('Keep playing', () => { s.remove(); this.resume(); }, 'btn main'),
      this.button('End game', () => { this.current = null; this.attract(); this.title(); }),
    ], () => undefined);
  }

  private guide() {
    const map = h('canvas', { class: 'map', width: 360, height: 720 });
    const art = drawPlayfield(512);
    const mark = (ids: string[] = []) => {
      const c = map.getContext('2d')!;
      c.drawImage(art, 0, 0, 360, 720);
      const k = 360 / ART.w;
      c.fillStyle = 'rgba(3,4,12,.3)';
      c.fillRect(0, 0, 360, 720);
      for (const i of INSERTS.filter((x) => ids.includes(x.id))) {
        const x = (i.x - ART.x0) * k;
        const y = (ART.y0 + ART.h - i.y) * k;
        const r = Math.max(15, i.r * k * 1.35);
        c.save();
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.clip();
        c.drawImage(art, 0, 0, 360, 720);
        c.restore();
        c.beginPath();
        c.arc(x, y, r, 0, 7);
        c.strokeStyle = '#19d8ff';
        c.lineWidth = 3;
        c.stroke();
      }
    };
    const list = h('div', { class: 'guide' });
    TABLE.guide.forEach((g, i) => {
      const b = h('button', { class: 'entry', 'aria-expanded': String(i === 0), onclick: () => {
        for (const e of list.children) e.setAttribute('aria-expanded', 'false');
        b.setAttribute('aria-expanded', 'true');
        mark(g.lamps);
      } }, h('b', {}, g.title), h('span', {}, g.text));
      list.append(b);
    });
    mark(TABLE.guide[0].lamps);
    this.panel('Table guide', [h('div', { class: 'guidecols' }, map, list)], () => undefined, true);
  }

  private scores() {
    const l = this.save.scores(TABLE.id);
    const s = this.save.profile.stats[TABLE.id];
    this.panel('High scores', [
      l.length
        ? h('ol', { class: 'scores' }, ...l.map((e, i) => h('li', {}, h('i', {}, String(i + 1)), h('b', {}, e.name || 'Player'), h('small', {}, DIFFICULTY[e.difficulty].name), h('span', {}, num(e.score)))))
        : h('p', {}, 'No scores yet. Yours could be the first.'),
      ...(s && s.games ? [h('h3', {}, 'Your record'), h('dl', { class: 'stats' }, ...(
        [['Games', num(s.games)], ['Average score', num(s.total / Math.max(1, s.games))], ['Time played', clock(s.time)], ['Longest ball', clock(s.longestBall)], ['Ramps made', num(s.ramps)], ['Missions finished', num(s.missions)], ['Multiballs', num(s.multiballs)], ['Jackpots', num(s.jackpots)], ['Empire Nights', num(s.wizardModes)], ['Tilts', num(s.tilts)]] as const
      ).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))] : []),
      this.save.persistent ? '' : h('p', { class: 'hint' }, 'This browser isn’t letting the game save. Scores will be lost when you close the page.'),
    ], () => undefined);
  }

  private options() {
    const s = this.settings;
    const set = () => {
      this.applySettings();
      this.save.touch();
    };
    const slider = (label: string, get: number, min: number, max: number, step: number, fmt: (v: number) => string, f: (v: number) => void) => {
      const out = h('output', {}, fmt(get));
      const i = h('input', { type: 'range', min, max, step, value: get, 'aria-label': label, oninput: () => {
        const v = Number(i.value);
        out.textContent = fmt(v);
        f(v);
        set();
      } });
      return h('div', { class: 'field slide' }, h('label', {}, label), i, out);
    };
    const toggle = (label: string, get: boolean, f: (v: boolean) => void | Promise<void>, hint = '') => {
      const i = h('input', { type: 'checkbox', checked: get, onchange: async () => {
        await f(i.checked);
        set();
      } });
      return h('label', { class: 'field toggle' }, h('span', {}, label, hint ? h('small', {}, hint) : ''), i);
    };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      let p = null;
      try {
        p = migrate(JSON.parse(await f.text()));
      } catch {
        /* Handled below. */
      }
      if (!p) return this.toast('That isn’t a Pinball Empire save');
      this.save.profile = p;
      await this.save.write();
      this.applySettings();
      this.toast('Save loaded');
    } });
    const touch = matchMedia('(pointer: coarse)').matches;
    this.panel('Settings', [
      h('h3', {}, 'Sound'),
      ...([['Mechanical', 'mechanical'], ['Chimes and fanfares', 'effects'], ['Music', 'music'], ['Arcade ambience', 'ambience']] as const).map(([l, k]) => slider(l, s.volume[k], 0, 1, 0.05, pct, (v) => (s.volume[k] = v))),
      h('h3', {}, 'Camera'),
      this.choice('View', (Object.keys(CAMERA_NAMES) as CameraMode[]).map((c) => [c, CAMERA_NAMES[c]]), s.camera, (v) => { s.camera = v; set(); }),
      slider('Height', s.tuning.height, -14, 14, 1, (v) => (v > 0 ? `+${v}\u00b0` : `${v}\u00b0`), (v) => (s.tuning.height = v)),
      slider('Zoom', s.tuning.zoom, 0.85, 1.2, 0.01, pct, (v) => (s.tuning.zoom = v)),
      slider('Field of view', s.tuning.fov, -12, 20, 1, (v) => (v > 0 ? `+${v}\u00b0` : `${v}\u00b0`), (v) => (s.tuning.fov = v)),
      slider('Camera movement', s.tuning.motion, 0.2, 1.6, 0.1, pct, (v) => (s.tuning.motion = v)),
      h('h3', {}, 'Controls'),
      slider('Nudge strength', s.nudge, 0.5, 1.2, 0.05, pct, (v) => (s.nudge = v)),
      ...(touch ? [
        slider('Left flipper area', s.split, 0.35, 0.65, 0.01, pct, (v) => (s.split = v)),
        toggle('Nudge buttons', s.touchNudge, (v) => void (s.touchNudge = v)),
        ...(FRAMED ? [] : [toggle('Nudge by moving the phone', s.motionNudge, async (v) => {
          s.motionNudge = v && (await askForMotion());
          if (v && !s.motionNudge) this.toast('Motion access was turned down');
        })]),
        toggle('Left-handed layout', s.leftHanded, (v) => void (s.leftHanded = v), 'Moves the launch gauge and nudge buttons'),
        ...('vibrate' in navigator ? [toggle('Vibration', s.vibration, (v) => void (s.vibration = v))] : []),
      ] : []),
      h('h3', {}, 'Picture'),
      this.choice('Quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] as [Settings['quality'], string][], s.quality, (v) => {
        s.quality = v;
        this.settled = false;
        if (v === 'auto') this.stage.setQuality(this.pickQuality());
        set();
      }),
      toggle('Reduce flashing', s.reduceFlashing, (v) => void (s.reduceFlashing = v)),
      ...(FRAMED ? [] : [h('h3', {}, 'Saved data'), h('div', { class: 'row' }, this.button('Back up to a file', () => this.exportSave()), this.button('Load a backup', () => file.click()), file)]),
    ], () => undefined);
  }
  private exportSave() {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(this.save.profile, null, 2)], { type: 'application/json' })), download: 'pinball-empire-save.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  private finish() {
    const g = this.game!;
    const t = this.save.stats(TABLE.id);
    t.games++;
    t.balls += g.stats.balls;
    t.time += g.stats.time;
    t.tilts += g.stats.tilts;
    t.drains += g.stats.drains;
    t.multiballs += this.tally.multiballs;
    t.wizardModes += this.tally.wizard;
    for (const p of g.players) {
      const st = p.state as { ramps: number; missionsWon: number };
      t.ramps += st.ramps;
      t.missions += st.missionsWon;
      t.jackpots += p.jackpots;
      t.longestBall = Math.max(t.longestBall, p.longestBall);
      t.best = Math.max(t.best, p.score);
    }
    t.total += g.players.reduce((a, p) => a + p.score, 0) / g.players.length;
    this.save.touch();
    this.input.release();
    this.audio.mood('off');
    this.show('over');
    const win = Math.max(...g.players.map((p) => p.score));
    const many = g.players.length > 1;
    const entries: Node[] = g.players.map((p, i) => {
      const rank = this.save.rank(TABLE.id, p.score);
      const row = h('div', { class: `result${many && p.score === win ? ' win' : ''}` }, many ? h('span', {}, `Player ${i + 1}`) : '', h('strong', {}, num(p.score)));
      if (rank) {
        const name = h('input', { maxlength: 12, value: this.settings.lastName, placeholder: 'Your name', 'aria-label': `Name for player ${i + 1}`, autocomplete: 'off' });
        const form = h('form', { class: 'name', onsubmit: (e: Event) => {
          e.preventDefault();
          const n = name.value.trim() || `Player ${i + 1}`;
          this.settings.lastName = name.value.trim();
          this.save.addScore(TABLE.id, { name: n, score: p.score, difficulty: this.settings.difficulty, date: new Date().toISOString().slice(0, 10) });
          form.replaceWith(h('p', { class: 'hint' }, `Saved. ${n} is number ${rank}.`));
          this.audio.play('complete');
        } }, h('p', {}, rank === 1 ? 'New high score' : `Number ${rank} on the board`), h('div', { class: 'row' }, name, h('button', { class: 'btn small', type: 'submit' }, 'Save')));
        row.append(form);
      }
      return row;
    });
    this.layer.append(h('div', { class: 'shell' }, h('div', { class: 'panel', role: 'dialog', 'aria-label': 'Game over' },
      h('header', {}, h('h2', {}, 'Game over')),
      h('div', { class: 'body' }, ...entries,
        this.button('Play again', () => this.start(this.settings.players, this.settings.difficulty), 'btn main'),
        this.button('High scores', () => this.scores()),
        this.button('Main menu', () => { this.attract(); this.title(); }),
      ))));
  }
}
