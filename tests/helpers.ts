import { World } from '../src/physics/world';
import { LAYOUT } from '../src/tables/golden-metropolis/layout';
export const newWorld = (balls = 1) => new World(LAYOUT, balls);
export function run(w: World, seconds: number, each?: () => boolean | void) {
  const n = Math.round(seconds * 2000);
  for (let i = 0; i < n; i++) { w.step(); if (each?.()) return true; }
  return false;
}
