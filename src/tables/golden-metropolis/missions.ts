import type { Shot } from './rules';

export type MissionId = 'finance' | 'power' | 'railway' | 'bank' | 'bridge' | 'districts' | 'tower';

export interface MissionDef {
  id: MissionId;
  name: string;
  short: string;
  brief: string;
  done: string;
  time: number;
  goal: number;
  /** Shown when a step is completed. */
  steps(progress: number, shots: Shot[]): string;
  /** What to shoot now. */
  next(progress: number, shots: Shot[]): string;
}

/** The seven jobs that finish the city. Add one here, plus its lamp, and the table picks it up. */
export const MISSIONS: MissionDef[] = [
  {
    id: 'finance', name: 'Build the Financial District', short: 'Financial District',
    brief: 'Knock down 4 rooftop targets', done: 'Financial District built', time: 60, goal: 4,
    steps: () => 'Rooftop cleared', next: () => 'Hit the gold targets beside the drawbridge',
  },
  {
    id: 'power', name: 'Restore Electrical Power', short: 'Electrical Power',
    brief: 'Hit the power bank 3 times', done: 'Power restored', time: 60, goal: 3,
    steps: () => 'Circuit restored', next: () => 'Hit the power bank, right of the right ramp',
  },
  {
    id: 'railway', name: 'Complete the Railway', short: 'The Railway',
    brief: 'Both orbits, then the station', done: 'Railway complete', time: 75, goal: 3,
    steps: (p) => (p === 2 ? 'Track laid' : 'Half the track laid'),
    next: (_, s) => (s.length === 2 ? 'Bring the train in: shoot the station' : s.length === 0 ? 'Shoot the left and right orbits' : `Shoot the ${s[0] === 'orbitL' ? 'right' : 'left'} orbit`),
  },
  {
    id: 'bank', name: 'Unlock the Central Bank', short: 'Central Bank',
    brief: 'Hit the bridge twice, then the vault', done: 'Bank unlocked', time: 60, goal: 3,
    steps: (p) => (p === 2 ? 'Bridge lowered' : 'Lock turning'),
    next: (p) => (p < 2 ? 'Hit the raised drawbridge' : 'Shoot up the middle into the vault'),
  },
  {
    id: 'bridge', name: 'Raise the Drawbridge', short: 'The Drawbridge',
    brief: 'Shoot 3 ramps to crank it up', done: 'Drawbridge raised', time: 60, goal: 3,
    steps: () => 'Bridge rising', next: () => 'Shoot either ramp to turn the gears',
  },
  {
    id: 'districts', name: 'Purchase City Districts', short: 'City Districts',
    brief: 'Make 4 of the 5 flashing shots', done: 'Districts purchased', time: 80, goal: 4,
    steps: () => 'District purchased', next: () => 'Shoot any flashing arrow',
  },
  {
    id: 'tower', name: 'Construct the Tallest Skyscraper', short: 'Tallest Skyscraper',
    brief: 'Ramps, spinner and bumpers add floors', done: 'Tallest tower in the city', time: 60, goal: 50,
    steps: () => 'Floor added', next: () => 'Ramps add 8 floors. Spins and bumpers add 1',
  },
];
