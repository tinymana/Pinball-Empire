import type { World, WorldDef } from '../physics/world';

export type LampMode = 'off' | 'on' | 'blink' | 'fast' | 'pulse';
export type LampColor = 'gold' | 'red' | 'cyan' | 'green' | 'white' | 'violet';
export interface Lamp {
  mode: LampMode;
  color: LampColor;
}

/** Things the presentation layer (sound, display, lights, vibration) reacts to. */
export type Cue =
  | { type: 'sound'; id: string; gain?: number }
  | { type: 'message'; title: string; sub?: string; ms: number; big?: boolean }
  | { type: 'flash'; at: string; color: LampColor }
  | { type: 'show'; id: 'multiball' | 'mission' | 'jackpot' | 'wizard' | 'tilt' | 'skill' }
  | { type: 'gameOver' }
  | { type: 'ballStart'; player: number; ball: number };

/** The objective line under the score display. There is always one. */
export interface Objective {
  title: string;
  detail: string;
  /** Seconds left, if timed. */
  time?: number;
  progress?: [number, number];
}

export interface TableRules {
  /** Fresh progress for one player. Must be plain data so it can be saved. */
  newState(): unknown;
  load(state: unknown): void;
  startBall(first: boolean): void;
  onSwitch(id: string, speed: number, dir: number): void;
  onKick(id: string): void;
  onSpin(id: string): void;
  /** A ball has dropped into a hole. */
  onCapture(id: string, ball: number): void;
  /** Called at 60 Hz. */
  tick(dt: number): void;
  ballsChanged(inPlay: number): void;
  onFlipper(side: 'left' | 'right'): void;
  /** Bonus lines to count up when the ball ends. */
  bonus(): { lines: [string, number][]; multiplier: number };
  endBall(tilted: boolean): void;
  objective(): Objective;
}

export interface TableGuideEntry {
  title: string;
  text: string;
  /** Lamp ids to highlight on the guide's table map. */
  lamps?: string[];
}

export interface TableInfo {
  id: string;
  name: string;
  tagline: string;
  layout: WorldDef;
  ballCount: number;
  shooter: { x: number; y: number; exitSwitch: string };
  guide: TableGuideEntry[];
}

export interface Mechanisms {
  tick(dt: number): void;
  reset(): void;
}
export type { World };
