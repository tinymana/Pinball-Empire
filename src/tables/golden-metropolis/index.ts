import { Game, type GameOptions } from '../../game/game';
import type { TableInfo } from '../../game/types';
import { GUIDE } from './guide';
import { LAYOUT, PLUNGER } from './layout';
import { MetropolisMechanisms } from './mechanisms';
import { MetropolisRules } from './rules';

export const GOLDEN_METROPOLIS: TableInfo = {
  id: 'golden-metropolis',
  name: 'Golden Metropolis',
  tagline: 'Build the city. Own the night.',
  layout: LAYOUT,
  ballCount: 5,
  shooter: { x: PLUNGER.x, y: PLUNGER.y + 14, exitSwitch: 'shooter' },
  guide: GUIDE,
};

export function createGoldenMetropolis(opts: GameOptions) {
  const game = new Game(GOLDEN_METROPOLIS, opts);
  const mechs = new MetropolisMechanisms(game);
  const rules = new MetropolisRules(game, mechs);
  game.mechs = mechs;
  game.rules = rules;
  mechs.reset();
  return { game, mechs, rules };
}
