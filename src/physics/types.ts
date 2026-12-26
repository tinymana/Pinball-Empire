/**
 * Physics units: millimetres, seconds, kilograms, radians.
 * x runs left to right, y runs up the playfield away from the player,
 * z points out of the playfield towards the glass.
 */
export const BALL_R = 13.5; // a 27 mm steel ball
export const BALL_M = 0.08; // 80 g
export const GRAVITY = 9810;

export interface Material {
  /** Restitution at very low impact speed. */
  e: number;
  /** How quickly restitution falls away with impact speed (per m/s). */
  falloff: number;
  /** Coulomb friction coefficient. */
  mu: number;
  sound: 'rubber' | 'metal' | 'wood' | 'plastic';
}

export const MATERIALS = {
  rubber: { e: 0.82, falloff: 0.2, mu: 0.55, sound: 'rubber' },
  flipper: { e: 0.78, falloff: 0.13, mu: 0.6, sound: 'rubber' },
  metal: { e: 0.42, falloff: 0.12, mu: 0.12, sound: 'metal' },
  wood: { e: 0.32, falloff: 0.12, mu: 0.25, sound: 'wood' },
  plastic: { e: 0.4, falloff: 0.15, mu: 0.2, sound: 'plastic' },
  target: { e: 0.46, falloff: 0.14, mu: 0.25, sound: 'plastic' },
  /** Padded back wall of a scoop: it swallows the ball's speed so it drops in the hole. */
  pad: { e: 0.08, falloff: 0.1, mu: 0.6, sound: 'wood' },
  playfield: { e: 0.28, falloff: 0.15, mu: 0.2, sound: 'wood' },
  wire: { e: 0.2, falloff: 0.1, mu: 0.14, sound: 'metal' },
  acrylic: { e: 0.22, falloff: 0.1, mu: 0.16, sound: 'plastic' },
} satisfies Record<string, Material>;
export type MaterialName = keyof typeof MATERIALS;

export type PhysicsEvent =
  /** A switch closed: a target, lane, gate, hole or ramp sensor. */
  | { type: 'switch'; id: string; ball: number; speed: number; dir: number }
  /** Any audible contact. */
  | { type: 'impact'; sound: Material['sound'] | 'ball'; speed: number; x: number; y: number; z: number; ball: number }
  | { type: 'kick'; id: string; kind: 'bumper' | 'sling'; x: number; y: number }
  | { type: 'spin'; id: string }
  | { type: 'capture'; id: string; ball: number }
  | { type: 'drain'; ball: number }
  | { type: 'flipperStop'; side: 'left' | 'right'; up: boolean; speed: number }
  | { type: 'plunge'; speed: number }
  | { type: 'tiltWarning' }
  | { type: 'slamTilt' };
