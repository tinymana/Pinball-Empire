import type { Game } from '../game/game';

const W = 256;
const H = 64;
const DOT = 4;
interface Msg {
  title: string;
  sub: string;
  until: number;
  from: number;
  big: boolean;
}

/** The score display: a 256 x 64 amber dot panel, shared by the backbox and the on-screen HUD. */
export class Dmd {
  readonly canvas = document.createElement('canvas');
  private readonly small = document.createElement('canvas');
  private readonly s: CanvasRenderingContext2D;
  private readonly c: CanvasRenderingContext2D;
  private readonly mask: HTMLCanvasElement;
  private msgs: Msg[] = [];
  private shown = 0;
  private clock = 0;
  private last = 0;
  dirty = true;

  constructor() {
    this.canvas.width = W * DOT;
    this.canvas.height = H * DOT;
    this.small.width = W;
    this.small.height = H;
    this.s = this.small.getContext('2d', { willReadFrequently: false })!;
    this.c = this.canvas.getContext('2d')!;
    // Dot mask: black everywhere except round holes.
    this.mask = document.createElement('canvas');
    this.mask.width = this.canvas.width;
    this.mask.height = this.canvas.height;
    const tile = document.createElement('canvas');
    tile.width = tile.height = DOT * 4;
    const t = tile.getContext('2d')!;
    t.fillStyle = '#060302';
    t.fillRect(0, 0, DOT * 4, DOT * 4);
    t.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        t.beginPath();
        t.arc((i + 0.5) * DOT, (j + 0.5) * DOT, DOT * 0.47, 0, 7);
        t.fill();
      }
    const m = this.mask.getContext('2d')!;
    m.fillStyle = m.createPattern(tile, 'repeat')!;
    m.fillRect(0, 0, this.mask.width, this.mask.height);
  }

  say(title: string, sub: string, ms: number, big: boolean) {
    // Big moments interrupt; small ones queue briefly and never pile up.
    const now = this.clock * 1000;
    if (big) this.msgs = this.msgs.filter((m) => m.big && m.from > now);
    if (this.msgs.length > 2) this.msgs.splice(1, this.msgs.length - 2);
    const tail = big ? now : Math.max(now, ...this.msgs.map((m) => (m.big ? m.until : m.from + 700)));
    for (const m of this.msgs) m.until = Math.min(m.until, Math.max(tail, m.from));
    this.msgs.push({ title: title.toUpperCase(), sub: sub.toUpperCase(), from: tail, until: tail + ms, big });
  }
  clear() {
    this.msgs = [];
    this.shown = 0;
  }

  private fit(text: string, size: number, max: number, font = '"Josefin Sans Variable"', weight = 700) {
    const s = this.s;
    s.font = `${weight} ${size}px ${font}`;
    const w = s.measureText(text).width;
    if (w > max) s.font = `${weight} ${Math.floor((size * max) / w)}px ${font}`;
  }

  update(g: Game | null, dt: number) {
    this.clock += dt;
    if (this.clock - this.last < 1 / 30) return;
    this.last = this.clock;
    this.dirty = true;
    const now = this.clock * 1000;
    const s = this.s;
    s.fillStyle = '#1c0a02';
    s.fillRect(0, 0, W, H);
    s.textAlign = 'center';
    s.textBaseline = 'middle';
    const amber = '#ffab2e';
    const hot = '#ffe6ad';
    const dim = '#b8661a';
    this.msgs = this.msgs.filter((m) => m.until > now);
    const m = this.msgs.find((x) => x.from <= now);

    if (!g) {
      s.fillStyle = hot;
      this.fit('PINBALL EMPIRE', 30, 236, 'Limelight', 400);
      s.fillText('PINBALL EMPIRE', W / 2, 27);
      s.fillStyle = amber;
      this.fit('GOLDEN METROPOLIS', 13, 230);
      s.fillText('GOLDEN METROPOLIS', W / 2, 52);
    } else {
      const p = g.player;
      const diff = p.score - this.shown;
      this.shown = diff < 0 ? p.score : this.shown + Math.ceil(diff * 0.28);
      if (g.phase === 'bonus' && g.bonusLine) {
        s.fillStyle = amber;
        this.fit(g.bonusLine.label, 17, 240);
        s.fillText(g.bonusLine.label, W / 2, 17);
        s.fillStyle = hot;
        this.fit(num(g.bonusLine.value), 32, 240);
        s.fillText(num(g.bonusLine.value), W / 2, 45);
      } else if (m) {
        const age = now - m.from;
        const flash = m.big && age < 700 && Math.floor(age / 90) % 2 === 0;
        if (flash) {
          s.fillStyle = '#7a3a08';
          s.fillRect(0, 0, W, H);
        }
        const slide = Math.max(0, 1 - age / 140) * 24;
        s.fillStyle = hot;
        this.fit(m.title, m.big ? 28 : 23, 246, m.big ? 'Limelight' : undefined, m.big ? 400 : 700);
        s.fillText(m.title, W / 2, (m.sub ? 21 : 26) - slide);
        if (m.sub) {
          s.fillStyle = amber;
          this.fit(m.sub, 17, 240);
          s.fillText(m.sub, W / 2, 43 + slide * 0.4);
        }
        s.fillStyle = dim;
        s.font = '700 10px "Josefin Sans Variable"';
        s.fillText(num(p.score), W / 2, 59);
      } else {
        s.fillStyle = hot;
        this.fit(num(this.shown), 40, 244);
        s.fillText(num(this.shown), W / 2, 27);
        s.fillStyle = amber;
        s.font = '700 12px "Josefin Sans Variable"';
        s.textAlign = 'left';
        s.fillText(`BALL ${Math.min(p.ball, g.opts.ballsPerGame)}`, 6, 57);
        s.textAlign = 'right';
        if (g.players.length > 1) s.fillText(`PLAYER ${g.current + 1}`, W - 6, 57);
        else if (g.ballSave > 0) s.fillText('BALL SAVE', W - 6, 57);
        s.textAlign = 'center';
      }
    }
    const c = this.c;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.small, 0, 0, this.canvas.width, this.canvas.height);
    c.drawImage(this.mask, 0, 0);
  }
}
const num = (n: number) => Math.round(n).toLocaleString('en-US');
