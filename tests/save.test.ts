import { describe, expect, it } from 'vitest';
import { migrate, newProfile } from '../src/core/save';

describe('saves', () => {
  it('round-trips through a backup file', () => {
    const p = newProfile();
    p.scores.t = [{ name: 'IAN', score: 5, difficulty: 'casual', date: '2026-12-26' }];
    p.settings.nudge = 1.2;
    expect(migrate(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  it('fills in settings an older save didn’t have', () => {
    const p = JSON.parse(JSON.stringify(newProfile()));
    delete p.settings.split;
    delete p.settings.volume.music;
    const m = migrate(p)!;
    expect(m.settings.split).toBe(0.5);
    expect(m.settings.volume.music).toBe(0.5);
  });
  it('survives damage without losing the good parts', () => {
    const p = JSON.parse(JSON.stringify(newProfile()));
    p.settings.nudge = 'loud';
    p.scores.t = [{ name: 'A', score: NaN }, { name: 'B', score: 9, difficulty: '??' }, null];
    const m = migrate(p)!;
    expect(m.settings.nudge).toBe(1);
    expect(m.scores.t).toEqual([{ name: 'B', score: 9, difficulty: 'standard', date: '' }]);
  });
  it('rejects files that aren’t saves', () => {
    for (const x of [null, 3, 'x', [], {}, { version: 'one' }]) expect(migrate(x)).toBeNull();
  });
});
