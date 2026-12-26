import type { CameraMode, CameraTuning, Quality } from '../render/stage';

/** Everything kept between visits. Bump VERSION and add a step to `migrate` when the shape changes. */
export const VERSION = 1;
export type Difficulty = 'casual' | 'standard' | 'tournament';
export interface ScoreEntry {
  name: string;
  score: number;
  difficulty: Difficulty;
  date: string;
}
export interface TableStats {
  games: number;
  balls: number;
  time: number;
  best: number;
  total: number;
  longestBall: number;
  ramps: number;
  jackpots: number;
  multiballs: number;
  missions: number;
  wizardModes: number;
  tilts: number;
  drains: number;
}
export interface Settings {
  volume: { music: number; effects: number; mechanical: number; ambience: number };
  quality: Quality | 'auto';
  camera: CameraMode;
  tuning: CameraTuning;
  difficulty: Difficulty;
  players: number;
  nudge: number;
  touchNudge: boolean;
  motionNudge: boolean;
  leftHanded: boolean;
  /** Share of the screen width given to the left flipper, 0.35 to 0.65. */
  split: number;
  vibration: boolean;
  reduceFlashing: boolean;
  trails: boolean;
  lastName: string;
}
export interface Profile {
  version: number;
  settings: Settings;
  scores: Record<string, ScoreEntry[]>;
  stats: Record<string, TableStats>;
}

export const newStats = (): TableStats => ({
  games: 0, balls: 0, time: 0, best: 0, total: 0, longestBall: 0, ramps: 0, jackpots: 0, multiballs: 0, missions: 0, wizardModes: 0, tilts: 0, drains: 0,
});
export const newProfile = (): Profile => ({
  version: VERSION,
  settings: {
    volume: { music: 0.5, effects: 0.8, mechanical: 0.9, ambience: 0.35 },
    quality: 'auto', camera: 'classic', tuning: { fov: 0, height: 0, zoom: 1, motion: 1 },
    difficulty: 'standard', players: 1, nudge: 1, touchNudge: true, motionNudge: false, leftHanded: false,
    split: 0.5, vibration: true, reduceFlashing: false, trails: true, lastName: '',
  },
  scores: {},
  stats: {},
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Fill gaps from the defaults and drop anything of the wrong type, so an old or damaged save can't break the game. */
function merge<T>(base: T, from: unknown): T {
  if (!isObj(base) || !isObj(from)) return typeof from === typeof base && from !== null ? (from as T) : base;
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(base)) if (k in from) out[k] = merge((base as Record<string, unknown>)[k], from[k]);
  return out as T;
}
/** Read a save from any version. Returns null if it isn't one of ours. */
export function migrate(raw: unknown): Profile | null {
  if (!isObj(raw) || typeof raw.version !== 'number' || !isObj(raw.settings)) return null;
  const p = newProfile();
  p.settings = merge(p.settings, raw.settings);
  if (isObj(raw.scores))
    for (const [t, l] of Object.entries(raw.scores))
      if (Array.isArray(l))
        p.scores[t] = l
          .filter((e): e is ScoreEntry => isObj(e) && Number.isFinite(e.score) && typeof e.name === 'string')
          .map((e) => ({ name: e.name.slice(0, 12), score: e.score, difficulty: (['casual', 'standard', 'tournament'] as const).find((d) => d === e.difficulty) ?? 'standard', date: String(e.date ?? '') }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 10);
  if (isObj(raw.stats)) for (const [t, s] of Object.entries(raw.stats)) p.stats[t] = merge(newStats(), s);
  return p;
}

const DB = 'pinball-empire';
const STORE = 'saves';
function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(STORE, mode);
      const r = f(t.objectStore(STORE));
      t.oncomplete = () => ok(r.result as T);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally {
    db.close();
  }
}

export class SaveFile {
  profile = newProfile();
  /** False when the browser won't let us store anything, for example in a private window. */
  persistent = true;
  private timer = 0;

  async load() {
    try {
      const main = migrate(await idb('readonly', (s) => s.get('profile')));
      const saved = main ?? migrate(await idb('readonly', (s) => s.get('backup')));
      if (saved) this.profile = saved;
    } catch {
      this.persistent = false;
      try {
        const raw = localStorage.getItem(DB);
        const p = raw ? migrate(JSON.parse(raw)) : null;
        if (p) this.profile = p;
        this.persistent = true;
      } catch {
        /* Play on without saving. */
      }
    }
  }
  /** Save soon. Several quick changes become one write. */
  touch() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.write(), 400);
  }
  async write() {
    const data = JSON.parse(JSON.stringify(this.profile)) as Profile;
    try {
      // The last good save becomes the backup before it's replaced.
      const old = await idb('readonly', (s) => s.get('profile'));
      if (migrate(old)) await idb('readwrite', (s) => s.put(old, 'backup'));
      await idb('readwrite', (s) => s.put(data, 'profile'));
    } catch {
      try {
        localStorage.setItem(DB, JSON.stringify(data));
      } catch {
        this.persistent = false;
      }
    }
  }
  stats(table: string) {
    return (this.profile.stats[table] ??= newStats());
  }
  scores(table: string) {
    return (this.profile.scores[table] ??= []);
  }
  /** Where a score would rank, 1 to 10, or 0 if it doesn't make the list. */
  rank(table: string, score: number) {
    if (score <= 0) return 0;
    const r = this.scores(table).filter((e) => e.score >= score).length + 1;
    return r <= 10 ? r : 0;
  }
  addScore(table: string, e: ScoreEntry) {
    const l = this.scores(table);
    l.push(e);
    l.sort((a, b) => b.score - a.score);
    l.length = Math.min(l.length, 10);
    this.touch();
  }
}
