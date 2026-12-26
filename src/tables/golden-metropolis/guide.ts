import type { TableGuideEntry } from '../../game/types';

export const GUIDE: TableGuideEntry[] = [
  { title: 'Skill shot', text: 'Plunge the ball into the flashing CITY lane. How far you pull decides which lane you reach. For a super skill shot, hold the left flipper as you launch, then hit the raised drawbridge.', lamps: ['lane1', 'lane2', 'lane3', 'lane4'] },
  { title: 'Missions', text: 'Shoot the railway station, the scoop left of the left ramp, to start the flashing mission. Bumpers change which one is next. Run out of time and your progress is kept for the next try.', lamps: ['station'] },
  { title: 'Drawbridge and vault', text: 'Hit the raised drawbridge up the middle to lower it. Then shoot through to the vault to lock a ball. Three balls start Vault Multiball.', lamps: ['bridge1', 'bridge2', 'bridge3', 'lock'] },
  { title: 'Vault Multiball', text: 'Ramps and orbits score jackpots. Collect two and the bridge drops for the super jackpot in the vault.', lamps: ['arrow-rampL', 'arrow-rampR', 'arrow-orbitL', 'arrow-orbitR'] },
  { title: 'Rooftop targets', text: 'The four gold targets either side of the bridge. Clear them all to add floors to your tower.', lamps: ['drop1', 'drop2', 'drop3', 'drop4'] },
  { title: 'Power bank', text: 'Three targets right of the right ramp. Light all three to relight the kickback and make the bumpers worth more.', lamps: ['power1', 'power2', 'power3'] },
  { title: 'Combos', text: 'Ramps feed the opposite flipper’s inlane. Make ramps and orbits back to back, within six seconds, and each one is worth more.', lamps: ['arrow-rampL', 'arrow-rampR'] },
  { title: 'CITY lanes', text: 'Roll through all four top lanes to raise the end-of-ball bonus. Flippers move the lit letters.', lamps: ['lane1', 'lane2', 'lane3', 'lane4'] },
  { title: 'Kickback', text: 'When it’s lit, the left outlane fires the ball back into play. It works once, until the power bank relights it.', lamps: ['kickback'] },
  { title: 'Extra ball', text: 'Finish three missions, then five, to light an extra ball on the right ramp.', lamps: ['extraBall'] },
  { title: 'Empire Night', text: 'Finish all seven missions, then shoot the station. Five balls, and every shot is a jackpot. Make all five shots to light the super jackpot in the vault.', lamps: ['empire'] },
];
