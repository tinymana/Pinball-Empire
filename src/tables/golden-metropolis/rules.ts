import type { Game } from '../../game/game';
import type { LampColor, Objective, TableRules } from '../../game/types';
import { MISSIONS, type MissionId } from './missions';
import type { MetropolisMechanisms } from './mechanisms';

export type Shot = 'orbitL' | 'rampL' | 'bank' | 'rampR' | 'orbitR';
export const SHOTS: Shot[] = ['orbitL', 'rampL', 'bank', 'rampR', 'orbitR'];

/** One player's progress. Plain data, so it can be saved. */
export interface MetropolisState {
  bonusX: number;
  city: boolean[];
  power: boolean[];
  powerBanks: number;
  bridgeHits: number;
  bridgeNeed: number;
  vaultOpen: boolean;
  locks: number;
  vaultMultiballs: number;
  kickback: boolean;
  done: MissionId[];
  active: { id: MissionId; time: number; progress: number; shots: Shot[] } | null;
  selected: MissionId;
  /** Progress carried over when a mission timed out. */
  carried: Partial<Record<MissionId, { progress: number; shots: Shot[] }>>;
  extraBallLit: boolean;
  extraBallsWon: number;
  floors: number;
  empireNights: number;
  ramps: number;
  skillShots: number;
  spins: number;
  popLevel: number;
  bestCombo: number;
  missionsWon: number;
}

type Mode = 'none' | 'vault' | 'empire';
const BRIDGE_MISSIONS: MissionId[] = ['bank', 'bridge'];

export class MetropolisRules implements TableRules {
  s!: MetropolisState;
  mode: Mode = 'none';
  /** Shots with a jackpot waiting, in multiball. */
  jackpots = new Set<Shot>();
  superLit = false;
  jackpotValue = 0;
  collected = 0;
  private modeTotal = 0;
  private grace = 0;
  private skillLane = -1;
  private superSkill = 0;
  private holdingSuper = false;
  private combo = 0;
  private comboTime = 0;
  private lastOrbit = { side: '', at: -9, top: -9 };
  private bonusHits = 0;
  private ballRamps = 0;
  private ballFloors = 0;
  private ballMissions = 0;
  private clock = 0;
  private plunged = false;
  private empireQueue = 0;
  private empireTimer = 0;

  constructor(private readonly g: Game, private readonly m: MetropolisMechanisms) {}

  newState(): MetropolisState {
    return {
      bonusX: 1, city: [false, false, false, false], power: [false, false, false], powerBanks: 0,
      bridgeHits: 0, bridgeNeed: 2, vaultOpen: false, locks: 0, vaultMultiballs: 0, kickback: true,
      done: [], active: null, selected: 'finance', carried: {}, extraBallLit: false, extraBallsWon: 0,
      floors: 0, empireNights: 0, ramps: 0, skillShots: 0, spins: 0, popLevel: 0, bestCombo: 0, missionsWon: 0,
    };
  }

  load(state: unknown) {
    this.s = state as MetropolisState;
  }

  startBall() {
    this.mode = 'none';
    this.jackpots.clear();
    this.superLit = false;
    this.combo = this.comboTime = 0;
    this.bonusHits = this.ballRamps = this.ballFloors = this.ballMissions = 0;
    this.plunged = false;
    this.fromSkyway = 0;
    this.dropSkillPost = 0;
    this.grace = 0;
    this.superSkill = 0;
    this.holdingSuper = false;
    this.empireQueue = 0;
    this.s.bonusX = 1;
    this.s.city = [false, false, false, false];
    this.m.syncVault(this.s.locks);
    this.m.resetDrops(0.05);
    this.m.setKickback(this.s.kickback);
    this.skillLane = Math.floor(this.g.random() * 4);
    this.g.world.enable('skillPost', true);
    this.placeBridge();
    this.lamps();
  }

  // ---------------------------------------------------------------- switches
  onSwitch(id: string, speed: number, dir: number) {
    const g = this.g;
    if (id !== 'shooter' && id !== 'launched') this.bonusHits++;
    if (this.plunged && !/^(top|lane\d|orbit[LR]|launched|shooter|spinner)$/.test(id)) g.playfieldValid();

    if (id.startsWith('lane')) return this.lane(+id[4] - 1);
    if (id.startsWith('drop')) return this.drop(+id[4] - 1);
    if (id.startsWith('power')) return this.powerTarget(+id[5] - 1);
    switch (id) {
      case 'shooter':
        if (dir > 0 && !this.plunged) {
          this.plunged = true;
          this.holdingSuper = g.world.flippers.some((f) => f.def.side === 'left' && f.pressed);
          if (this.holdingSuper) {
            this.skillLane = -1;
            this.superSkill = 14;
            g.message('SUPER SKILL SHOT', 'Hit the drawbridge', 2200);
          }
        }
        break;
      case 'top':
        this.lastOrbit.top = this.clock;
        break;
      case 'orbitL':
      case 'orbitR':
        this.orbit(id, dir);
        break;
      case 'rampLMade':
        this.ramp('rampL');
        break;
      case 'skywayOut':
        this.fromSkyway++;
        break;
      case 'rampRMade':
        // Balls coming off the skyway pass this switch too, but nobody shot them there.
        if (this.fromSkyway > 0) this.fromSkyway--;
        else this.ramp('rampR');
        break;
      case 'rampLEnter':
      case 'rampREnter':
        g.sound('rampEnter');
        break;
      case 'bridge':
        this.bridgeHit(speed);
        break;
      case 'inlaneL':
      case 'inlaneR':
        if (dir < 0) {
          g.score(2_000);
          g.sound('lane');
        }
        break;
      case 'outlaneL':
      case 'outlaneR':
        if (dir < 0) {
          g.score(10_000);
          if (id === 'outlaneL' && this.s.kickback) this.fireKickback();
          else g.sound('outlane');
        }
        break;
      case 'spinner':
        if (dir > 0) g.sound('lane');
        break;
    }
  }

  private fireKickback() {
    this.g.message('KICKBACK', 'Back in business', 1300);
    this.kickbackOff = 1.4;
  }
  private kickbackOff = 0;

  onKick(id: string) {
    const g = this.g;
    this.bonusHits++;
    if (id.startsWith('pop')) {
      g.score(1_000 + this.s.popLevel * 500);
      g.sound('bumper');
      g.cue({ type: 'flash', at: id, color: 'red' });
      this.mission('floor', 1);
      if (!this.s.active && this.mode === 'none') this.cycleMission();
    } else if (id.startsWith('sling')) {
      g.score(500);
      g.sound('sling');
      g.cue({ type: 'flash', at: id, color: 'gold' });
      if (this.plunged) g.playfieldValid();
    } else if (id === 'kickback') g.sound('kickback');
  }

  onSpin() {
    this.g.score(1_000 + this.s.powerBanks * 250);
    this.g.sound('spinner');
    this.s.spins++;
    this.mission('floor', 1);
  }

  onFlipper(side: 'left' | 'right') {
    // Flippers carry the lit CITY letters across the lanes.
    const c = this.s.city;
    if (side === 'left') c.push(c.shift()!);
    else c.unshift(c.pop()!);
  }

  // ---------------------------------------------------------------- shots
  private lane(i: number) {
    const g = this.g;
    const s = this.s;
    g.sound('lane');
    g.score(3_000);
    if (this.skillLane >= 0) {
      if (i === this.skillLane) {
        s.skillShots++;
        const v = 150_000 + s.skillShots * 50_000;
        g.score(v);
        g.message('SKILL SHOT', points(v), 2000, true);
        g.sound('jackpot', 0.8);
        g.cue({ type: 'show', id: 'skill' });
      }
      this.skillLane = -1;
    }
    this.dropSkillPost = 0.5;
    if (!s.city[i]) {
      s.city[i] = true;
      if (s.city.every(Boolean)) {
        s.city = [false, false, false, false];
        s.bonusX = Math.min(6, s.bonusX + 1);
        g.score(25_000);
        g.message('CITY LIGHTS', `Bonus x${s.bonusX}`, 1800);
        g.sound('complete');
      }
    }
  }
  private dropSkillPost = 0;
  private fromSkyway = 0;

  private drop(i: number) {
    const g = this.g;
    if (!this.m.dropHit(i)) return;
    g.score(5_000);
    g.sound('drop');
    this.mission('roof', 1);
    if (this.m.dropUp.every((u) => !u)) {
      g.score(30_000);
      this.build(10);
      if (this.s.active?.id !== 'finance') g.message('ROOFTOPS CLEARED', '+10 floors', 1600);
      g.sound('complete');
      this.m.resetDrops(1);
    }
  }

  private powerTarget(i: number) {
    const g = this.g;
    const s = this.s;
    g.sound('target');
    g.cue({ type: 'flash', at: `power${i + 1}`, color: 'cyan' });
    // Hitting one that's already lit restores the next dark one, so no shot is wasted.
    if (s.power[i]) i = s.power.findIndex((p) => !p);
    s.power[i] = true;
    g.score(8_000);
    this.mission('power', 1);
    if (s.power.every(Boolean)) {
      s.power = [false, false, false];
      s.powerBanks++;
      s.popLevel = Math.min(8, s.popLevel + 1);
      g.score(40_000);
      g.sound('complete');
      if (!s.kickback) {
        s.kickback = true;
        this.m.setKickback(true);
        g.message('GRID ONLINE', 'Kickback is lit', 1700);
      } else g.message('GRID ONLINE', 'Bumpers worth more', 1700);
    }
  }

  private orbit(id: 'orbitL' | 'orbitR', dir: number) {
    // A full orbit is up one side, across the top and down the other.
    const o = this.lastOrbit;
    if (dir > 0) {
      o.side = id;
      o.at = this.clock;
      return;
    }
    if (o.side && o.side !== id && o.top > o.at && this.clock - o.at < 3.5) {
      const shot = o.side as Shot;
      o.side = '';
      this.g.score(20_000);
      this.g.sound('orbit');
      this.madeShot(shot);
    }
  }

  private ramp(shot: 'rampL' | 'rampR') {
    const g = this.g;
    this.s.ramps++;
    this.ballRamps++;
    g.score(25_000);
    g.sound('ramp');
    this.build(2);
    this.mission('floor', 8);
    if (shot === 'rampR' && this.s.extraBallLit) {
      this.s.extraBallLit = false;
      this.s.extraBallsWon++;
      g.awardExtraBall();
    }
    this.madeShot(shot);
  }

  private bridgeHit(speed: number) {
    const g = this.g;
    const s = this.s;
    g.sound('bridgeHit', Math.min(1, speed / 2500));
    g.score(7_500);
    if (this.superSkill > 0) {
      this.superSkill = 0;
      s.skillShots++;
      g.score(750_000);
      g.message('SUPER SKILL SHOT', points(750_000), 2400, true);
      g.sound('jackpot');
      g.cue({ type: 'show', id: 'skill' });
    }
    if (s.active?.id === 'bank' && this.mode === 'none') return this.mission('bridgeHit', 1);
    if (this.mode !== 'none' || s.active?.id === 'bridge' || s.vaultOpen) return;
    s.bridgeHits++;
    if (s.bridgeHits >= s.bridgeNeed) {
      s.bridgeHits = 0;
      s.vaultOpen = true;
      this.placeBridge();
      g.message('BRIDGE DOWN', 'Shoot the vault to lock a ball', 2200);
      g.sound('complete');
    } else {
      const n = s.bridgeNeed - s.bridgeHits;
      g.message('DRAWBRIDGE', `${n} more to lower it`, 1400);
    }
  }

  /** One of the five major shots was completed. */
  private madeShot(shot: Shot) {
    const g = this.g;
    if (this.comboTime > 0) {
      this.combo++;
      this.s.bestCombo = Math.max(this.s.bestCombo, this.combo);
      const v = 25_000 * this.combo;
      g.score(v);
      if (this.mode === 'none') g.message(`COMBO x${this.combo + 1}`, points(v), 1200);
      g.sound('combo', Math.min(1, 0.5 + this.combo * 0.1));
    } else this.combo = 0;
    this.comboTime = 6;
    if (this.mode === 'none') this.mission('shot', 1, shot);
    else this.jackpot(shot);
  }

  onCapture(id: string, ball: number) {
    const g = this.g;
    if (g.tilted || g.phase !== 'play') {
      this.m.sendToRoof(ball, id as 'bank', 0.1);
      return;
    }
    g.playfieldValid();
    g.sound('scoop');
    if (id === 'station') this.station(ball);
    else this.bank(ball);
  }

  // ---------------------------------------------------------------- bank vault
  private bank(ball: number) {
    const g = this.g;
    const s = this.s;
    g.score(15_000);
    if (this.mode !== 'none') {
      this.m.sendToRoof(ball, 'bank', 0.5);
      if (this.superLit) this.superJackpot();
      else this.madeShot('bank');
      return;
    }
    const wasMission = s.active?.id === 'bank' || s.active?.id === 'bridge';
    this.madeShot('bank');
    if (wasMission || !s.vaultOpen) {
      this.m.sendToRoof(ball, 'bank', 1);
      return;
    }
    if (s.locks < 2) {
      s.locks++;
      this.m.lock(ball);
      g.score(50_000);
      g.message(`BALL ${s.locks} LOCKED`, s.locks === 2 ? 'One more starts multiball' : 'The vault holds two', 2200, true);
      g.sound('lock');
      g.serve(true);
      g.armSave(6);
      if (s.vaultMultiballs > 0) {
        // After the first multiball the bridge goes back up between locks.
        s.vaultOpen = false;
        s.bridgeNeed = Math.min(4, 2 + s.vaultMultiballs);
        this.placeBridge();
      }
      return;
    }
    this.startVault(ball);
  }

  private startVault(ball: number) {
    const g = this.g;
    const s = this.s;
    s.locks = 0;
    s.vaultMultiballs++;
    s.vaultOpen = false;
    s.bridgeHits = 0;
    s.bridgeNeed = Math.min(4, 2 + s.vaultMultiballs);
    this.mode = 'vault';
    this.jackpotValue = 150_000 + 50_000 * s.vaultMultiballs;
    this.collected = 0;
    this.modeTotal = 0;
    this.superLit = false;
    this.jackpots = new Set(['rampL', 'rampR', 'orbitL', 'orbitR']);
    this.m.sendToRoof(ball, 'bank', 2.2);
    this.m.releaseVault();
    g.armSave(20);
    g.message('VAULT MULTIBALL', 'Ramps and orbits score jackpots', 3000, true);
    g.sound('multiball');
    g.cue({ type: 'show', id: 'multiball' });
    this.placeBridge();
  }

  private jackpot(shot: Shot) {
    if (!this.jackpots.has(shot)) return;
    const g = this.g;
    this.jackpots.delete(shot);
    this.collected++;
    g.player.jackpots++;
    g.score(this.jackpotValue);
    this.modeTotal += this.jackpotValue;
    g.message('JACKPOT', points(this.jackpotValue), 1700, true);
    g.sound('jackpot');
    g.cue({ type: 'show', id: 'jackpot' });
    const need = this.mode === 'vault' ? 2 : 5;
    if (!this.superLit && (this.collected >= need || this.jackpots.size === 0)) {
      this.superLit = true;
      this.placeBridge();
      g.message('SUPER JACKPOT LIT', 'Shoot the vault', 2000);
    }
  }

  private superJackpot() {
    const g = this.g;
    const v = this.jackpotValue * (this.mode === 'empire' ? 8 : 5);
    g.score(v);
    this.modeTotal += v;
    g.player.jackpots++;
    this.collected = 0;
    this.superLit = false;
    this.jackpotValue += this.mode === 'empire' ? 100_000 : 50_000;
    this.jackpots = new Set(this.mode === 'empire' ? SHOTS : ['rampL', 'rampR', 'orbitL', 'orbitR']);
    this.build(20);
    g.message('SUPER JACKPOT', points(v), 2800, true);
    g.sound('superJackpot');
    g.cue({ type: 'show', id: 'jackpot' });
    this.placeBridge();
  }

  // ---------------------------------------------------------------- railway station and missions
  private station(ball: number) {
    const g = this.g;
    const s = this.s;
    g.score(10_000);
    if (this.mode !== 'none') {
      this.m.sendToRoof(ball, 'station', 0.2);
      return;
    }
    if (this.empireReady) {
      this.startEmpire(ball);
      return;
    }
    if (s.active) {
      const before = s.active.id;
      this.mission('station', 1);
      this.m.sendToRoof(ball, 'station', before === 'railway' && !s.active ? 1.6 : 0.4);
      return;
    }
    this.startMission(s.selected);
    this.m.sendToRoof(ball, 'station', 2.2);
  }

  get empireReady() {
    return this.s.done.length >= MISSIONS.length;
  }

  private cycleMission() {
    const left = MISSIONS.filter((m) => !this.s.done.includes(m.id));
    if (left.length < 2) return;
    const i = left.findIndex((m) => m.id === this.s.selected);
    this.s.selected = left[(i + 1) % left.length].id;
  }

  /** The player's choice of next mission, from the action button. */
  chooseMission(): boolean {
    if (this.g.phase !== 'play' || this.mode !== 'none' || this.s.active || this.empireReady) return false;
    const was = this.s.selected;
    this.cycleMission();
    if (was === this.s.selected) return false;
    this.g.message('NEXT MISSION', MISSIONS.find((m) => m.id === this.s.selected)!.short, 1300);
    return true;
  }

  startMission(id: MissionId) {
    const g = this.g;
    const def = MISSIONS.find((m) => m.id === id)!;
    const c = this.s.carried[id];
    this.s.active = { id, time: def.time, progress: c?.progress ?? 0, shots: c?.shots ?? [] };
    if (id === 'finance') this.m.resetDrops(0.3);
    this.placeBridge();
    g.armSave(8);
    g.message(def.name, def.brief, 3200, true);
    g.sound('missionStart');
    g.cue({ type: 'show', id: 'mission' });
  }

  /** Report something that happened; the active mission decides whether it counts. */
  private mission(event: 'roof' | 'power' | 'shot' | 'station' | 'bridgeHit' | 'floor', n: number, shot?: Shot) {
    const a = this.s.active;
    if (!a || this.mode !== 'none') return;
    const g = this.g;
    const def = MISSIONS.find((m) => m.id === a.id)!;
    const before = a.progress;
    switch (a.id) {
      case 'finance':
        if (event === 'roof') a.progress += n;
        break;
      case 'power':
        if (event === 'power') a.progress += n;
        break;
      case 'railway':
        if (event === 'shot' && (shot === 'orbitL' || shot === 'orbitR') && !a.shots.includes(shot)) {
          a.shots.push(shot);
          a.progress++;
        } else if (event === 'station' && a.shots.length === 2) a.progress++;
        break;
      case 'bank':
        if (event === 'bridgeHit' && a.progress < 2) {
          a.progress++;
          if (a.progress === 2) this.placeBridge();
        } else if (event === 'shot' && shot === 'bank' && a.progress >= 2) a.progress++;
        break;
      case 'bridge':
        if (event === 'shot' && (shot === 'rampL' || shot === 'rampR')) {
          a.progress++;
          this.placeBridge();
        }
        break;
      case 'districts':
        if (event === 'shot' && shot && !a.shots.includes(shot)) {
          a.shots.push(shot);
          a.progress++;
        }
        break;
      case 'tower':
        if (event === 'floor') {
          a.progress += n;
          this.build(n, true);
        }
        break;
    }
    if (a.progress === before) return;
    if (a.progress >= def.goal) this.completeMission(a.id);
    else if (a.id !== 'tower') {
      g.message(def.steps(a.progress, a.shots), `${a.progress} of ${def.goal}`, 1500);
      g.sound('progress');
      g.score(25_000);
    }
  }

  private completeMission(id: MissionId) {
    const g = this.g;
    const s = this.s;
    s.done.push(id);
    s.missionsWon++;
    delete s.carried[id];
    s.active = null;
    this.ballMissions++;
    this.build(15);
    const v = 400_000 + 100_000 * s.done.length;
    g.score(v);
    const def = MISSIONS.find((m) => m.id === id)!;
    g.message(def.done, points(v), 2800, true);
    g.sound('missionComplete');
    g.cue({ type: 'show', id: 'mission' });
    if (id === 'finance') this.m.resetDrops(1);
    if ((s.done.length === 3 || s.done.length === 5) && s.extraBallsWon < 2) s.extraBallLit = true;
    this.cycleMission();
    if (s.done.includes(s.selected)) s.selected = MISSIONS.find((m) => !s.done.includes(m.id))?.id ?? 'finance';
    if (this.empireReady) g.message('THE CITY IS COMPLETE', 'Station starts Empire Night', 3600, true);
    this.placeBridge();
  }

  private startEmpire(ball: number) {
    const g = this.g;
    this.mode = 'empire';
    this.s.empireNights++;
    this.modeTotal = 0;
    this.collected = 0;
    this.superLit = false;
    this.jackpotValue = 400_000 + 100_000 * this.s.empireNights;
    this.jackpots = new Set(SHOTS);
    this.m.sendToRoof(ball, 'station', 3);
    // Every ball in the machine: those waiting in the vault, plus the trough.
    this.s.locks = 0;
    this.s.vaultOpen = false;
    this.m.releaseVault();
    this.empireQueue = g.world.balls.filter((b) => b.state === 'out').length;
    this.empireTimer = 3;
    g.armSave(40);
    g.message('EMPIRE NIGHT', 'Five balls. Every shot is a jackpot', 4000, true);
    g.sound('wizard');
    g.cue({ type: 'show', id: 'wizard' });
    this.placeBridge();
  }

  ballsChanged(left: number) {
    if (this.mode !== 'none' && left <= 1 && this.empireQueue === 0) this.grace = 2.5;
  }

  private endMode() {
    const g = this.g;
    const was = this.mode;
    this.mode = 'none';
    this.jackpots.clear();
    this.superLit = false;
    g.message(was === 'empire' ? 'EMPIRE NIGHT TOTAL' : 'MULTIBALL TOTAL', points(this.modeTotal), 2600, true);
    if (was === 'empire') {
      // The city is rebuilt from the ground up, and everything is worth more next time.
      this.s.done = [];
      this.s.carried = {};
      this.s.selected = 'finance';
    }
    this.placeBridge();
  }

  /** The drawbridge follows from what's happening, so it can never be left in the wrong place. */
  placeBridge() {
    const s = this.s;
    if (this.mode !== 'none') return this.m.setBridge(!(this.superLit || this.jackpots.has('bank')));
    const a = s.active;
    if (a && BRIDGE_MISSIONS.includes(a.id)) {
      if (a.id === 'bridge') return this.m.setBridgeAngle([0.32, 0.55, 0.78, 1][Math.min(3, a.progress)]);
      return this.m.setBridge(a.progress < 2);
    }
    if (a?.id === 'districts' && !a.shots.includes('bank')) return this.m.setBridge(false);
    this.m.setBridge(!s.vaultOpen);
  }

  private build(floors: number, quiet = false) {
    this.s.floors += floors;
    this.ballFloors += floors;
    if (!quiet) this.g.cue({ type: 'flash', at: 'tower', color: 'gold' });
  }

  // ---------------------------------------------------------------- time
  tick(dt: number) {
    const g = this.g;
    this.clock += dt;
    if (this.comboTime > 0 && (this.comboTime -= dt) <= 0) this.combo = 0;
    if (this.superSkill > 0) this.superSkill -= dt;
    if (this.dropSkillPost > 0 && (this.dropSkillPost -= dt) <= 0) g.world.enable('skillPost', false);
    if (this.plunged && g.world.balls.some((b) => b.state === 'free' && b.y < 520 && b.x < 232)) {
      g.world.enable('skillPost', false);
      this.skillLane = -1;
    }
    if (this.kickbackOff > 0 && (this.kickbackOff -= dt) <= 0) {
      this.s.kickback = false;
      this.m.setKickback(false);
    }
    // Mission clock, stopped while the ball is out of the player's hands.
    const a = this.s.active;
    const travelling = !g.world.balls.some((b) => b.state === 'free' && !(b.x > 234));
    if (a && this.mode === 'none' && !travelling && !g.waiting) {
      const was = Math.ceil(a.time);
      a.time -= dt;
      const now = Math.ceil(a.time);
      if (now !== was && now <= 10 && now > 0) g.sound('tick');
      if (a.time <= 0) {
        this.s.carried[a.id] = { progress: a.id === 'tower' ? Math.floor(a.progress / 2) : a.progress, shots: a.shots };
        this.s.active = null;
        g.message('OUT OF TIME', 'Your progress is kept', 1900);
        g.sound('fail');
        this.placeBridge();
      }
    }
    if (this.empireQueue > 0 && (this.empireTimer -= dt) <= 0) {
      this.empireTimer = 1.1;
      this.empireQueue--;
      g.serve(true);
    }
    if (this.grace > 0 && (this.grace -= dt) <= 0) {
      if (g.inPlay <= 1) this.endMode();
    }
    this.lamps();
  }

  bonus() {
    return {
      multiplier: this.s.bonusX,
      lines: [
        ['CITY TRAFFIC', this.bonusHits * 750],
        ['RAMPS', this.ballRamps * 10_000],
        ['FLOORS BUILT', this.ballFloors * 2_500],
        ['MISSIONS', this.ballMissions * 75_000],
      ] as [string, number][],
    };
  }

  endBall() {
    const a = this.s.active;
    if (a) {
      this.s.carried[a.id] = { progress: a.id === 'tower' ? Math.floor(a.progress / 2) : a.progress, shots: a.shots };
      this.s.active = null;
    }
    if (this.mode === 'empire') {
      this.s.done = [];
      this.s.carried = {};
      this.s.selected = 'finance';
    }
    this.mode = 'none';
    this.kickbackOff = 0;
  }

  // ---------------------------------------------------------------- lights and objective
  private wanted(): Shot[] {
    const a = this.s.active;
    if (this.mode !== 'none') return this.superLit ? ['bank', ...this.jackpots] : [...this.jackpots];
    if (!a) return this.s.vaultOpen ? ['bank'] : [];
    switch (a.id) {
      case 'railway':
        return (['orbitL', 'orbitR'] as Shot[]).filter((x) => !a.shots.includes(x));
      case 'bank':
        return ['bank'];
      case 'bridge':
      case 'tower':
        return ['rampL', 'rampR'];
      case 'districts':
        return SHOTS.filter((x) => !a.shots.includes(x));
      default:
        return [];
    }
  }

  private lamps() {
    const g = this.g;
    const s = this.s;
    const a = s.active;
    const want = this.wanted();
    const hot: LampColor = this.mode === 'none' ? 'cyan' : this.mode === 'vault' ? 'red' : 'violet';
    for (const shot of SHOTS)
      g.lamp(`arrow-${shot}`, want.includes(shot) ? (this.mode === 'none' ? 'blink' : 'fast') : this.comboTime > 0 && this.mode === 'none' && shot !== 'bank' ? 'pulse' : 'off',
        shot === 'bank' && this.superLit ? 'gold' : want.includes(shot) ? hot : 'gold');
    for (let i = 0; i < 3; i++)
      g.lamp(`bridge${i + 1}`, s.vaultOpen || this.superLit ? 'fast' : i < Math.ceil((s.bridgeHits / s.bridgeNeed) * 3) ? 'on' : 'pulse', this.superLit ? 'red' : 'gold');
    g.lamp('lock', this.mode === 'none' && s.vaultOpen ? 'blink' : 'off', 'green');
    const stationHot = this.mode === 'none' && (this.empireReady || !a || (a.id === 'railway' && a.shots.length === 2));
    g.lamp('station', stationHot ? (this.empireReady ? 'fast' : 'blink') : 'off', this.empireReady ? 'violet' : 'green');
    g.lamp('extraBall', s.extraBallLit ? 'blink' : 'off', 'red');
    for (let i = 0; i < 4; i++) {
      g.lamp(`lane${i + 1}`, this.skillLane === i ? 'fast' : s.city[i] ? 'on' : 'off', this.skillLane === i ? 'cyan' : 'gold');
      g.lamp(`drop${i + 1}`, a?.id === 'finance' && this.m.dropUp[i] ? 'fast' : this.m.dropUp[i] ? 'on' : 'off', a?.id === 'finance' ? 'cyan' : 'gold');
    }
    for (let i = 0; i < 3; i++) g.lamp(`power${i + 1}`, a?.id === 'power' ? 'fast' : s.power[i] ? 'on' : 'pulse', a?.id === 'power' ? 'cyan' : 'gold');
    for (let i = 2; i <= 6; i++) g.lamp(`bonus${i}`, s.bonusX >= i ? 'on' : 'off');
    for (const m of MISSIONS)
      g.lamp(`mission-${m.id}`, s.done.includes(m.id) ? 'on' : a?.id === m.id ? 'fast' : !a && s.selected === m.id && this.mode === 'none' ? 'blink' : 'off', a?.id === m.id ? 'cyan' : 'gold');
    g.lamp('empire', this.mode === 'empire' ? 'fast' : this.empireReady ? 'blink' : 'off', 'violet');
    g.lamp('kickback', s.kickback ? 'on' : 'off', 'green');
    g.lamp('special', this.mode !== 'none' ? 'pulse' : 'off', 'red');
    g.lamp('shootAgain', g.ballSave > 0 ? (g.ballSave < 3 ? 'fast' : 'blink') : g.player.extraBalls > 0 ? 'on' : 'off', 'red');
  }

  objective(): Objective {
    const s = this.s;
    const g = this.g;
    if (g.waiting) {
      return { title: 'Skill shot', detail: this.skillLane >= 0 ? `Plunge into the flashing ${'CITY'[this.skillLane]} lane. Hold the left flipper for a super skill shot.` : 'Hit the raised drawbridge.' };
    }
    if (this.superSkill > 0) return { title: 'Super skill shot', detail: 'Hit the drawbridge', time: this.superSkill };
    if (this.mode === 'vault')
      return this.superLit
        ? { title: 'Super jackpot lit', detail: 'Shoot up the middle into the vault' }
        : { title: 'Vault multiball', detail: 'Shoot the flashing ramps and orbits', progress: [this.collected, 2] };
    if (this.mode === 'empire')
      return this.superLit
        ? { title: 'Super jackpot lit', detail: 'Shoot up the middle into the vault' }
        : { title: 'Empire Night', detail: 'Light up all five shots', progress: [this.collected, 5] };
    const a = s.active;
    if (a) {
      const def = MISSIONS.find((m) => m.id === a.id)!;
      return { title: def.name, detail: def.next(a.progress, a.shots), time: a.time, progress: [Math.min(a.progress, def.goal), def.goal] };
    }
    if (this.empireReady) return { title: 'The city is complete', detail: 'Shoot the railway station to begin Empire Night' };
    if (s.extraBallLit) return { title: 'Extra ball lit', detail: 'Shoot the right ramp' };
    if (s.vaultOpen) return { title: 'Bridge is down', detail: 'Shoot up the middle to lock a ball', progress: [s.locks, 3] };
    const sel = MISSIONS.find((m) => m.id === s.selected)!;
    return { title: 'Build the city', detail: `Shoot the railway station to start: ${sel.short}. Or hit the drawbridge to open the vault.`, progress: [s.done.length, MISSIONS.length] };
  }
}

export const points = (n: number) => Math.round(n).toLocaleString('en-US');
