import { describe, expect, it } from 'vitest';
import type { GameOptions } from '../src/game/game';
import { createGoldenMetropolis } from '../src/tables/golden-metropolis';
import { MISSIONS } from '../src/tables/golden-metropolis/missions';
import { SHOTS } from '../src/tables/golden-metropolis/rules';
import { Bot } from './bot';

const make = (o: Partial<GameOptions> = {}) => {
  const t = createGoldenMetropolis({ players: 1, ballsPerGame: 3, ballSaveSeconds: 10, tiltWarnings: 2, seed: 5, ...o });
  t.game.start();
  return t;
};
const secs = (t: ReturnType<typeof make>, s: number, each?: () => void) => {
  for (let i = 0; i < s * 60; i++) {
    t.game.advance(33);
    t.game.cues.length = 0;
    each?.();
  }
};
/** Put the first ball in play in the middle of the table, as if it had been plunged. */
const inPlay = (t: ReturnType<typeof make>) => {
  secs(t, 1);
  t.game.pull(0.8);
  secs(t, 0.1);
  t.game.launch();
  secs(t, 1.2);
  expect(t.game.waiting).toBe(false);
};

describe('whole games', () => {
  it('play from first plunge to game over without getting stuck', () => {
    let searches = 0;
    let time = 0;
    let balls = 0;
    const scores: number[] = [];
    for (let s = 1; s <= 24; s++) {
      const t = make({ seed: s, players: s % 4 === 0 ? 2 : 1 });
      let r = s * 7919;
      const bot = new Bot(t.game, s % 2 ? 2 : 6, () => ((r = (r * 48271) % 2147483647) / 2147483647));
      let guard = 0;
      let last = 0;
      while (t.game.phase !== 'over' && guard++ < 400000) {
        bot.step(1 / 240);
        t.game.advance(8);
        t.game.cues.length = 0;
        // A score can never go down
        const total = t.game.players.reduce((a, p) => a + p.score, 0);
        expect(total).toBeGreaterThanOrEqual(last);
        last = total;
      }
      expect(t.game.phase).toBe('over');
      expect(t.game.world.balls.every((b) => Number.isFinite(b.x + b.vx))).toBe(true);
      searches += t.game.stats.searches;
      time += t.game.stats.time;
      balls += t.game.stats.balls;
      scores.push(...t.game.players.map((p) => p.score));
    }
    scores.sort((a, b) => a - b);
    console.log(`simulated ${balls} balls, ${(time / balls).toFixed(0)}s each, ${searches} ball searches, median score ${scores[scores.length >> 1].toLocaleString()}, best ${scores.at(-1)!.toLocaleString()}`);
    expect(searches / balls).toBeLessThan(0.06);
    expect(time / balls).toBeGreaterThan(20);
    expect(time / balls).toBeLessThan(120);
  });
});

describe('ball handling', () => {
  it('gives a drained ball back while ball save is on, then ends the ball', () => {
    const t = make();
    inPlay(t);
    t.game.playfieldValid();
    expect(t.game.ballSave).toBeGreaterThan(5);
    t.game.world.balls.find((b) => b.state === 'free')!.place(0, 40);
    secs(t, 3);
    expect(t.game.player.ball).toBe(1);
    expect(t.game.stats.saves).toBe(1);
    t.game.ballSave = 0;
    t.game.world.balls.find((b) => b.state === 'free')!.place(0, 40);
    secs(t, 8);
    expect(t.game.player.ball).toBe(2);
  });

  it('lets you plunge again after a weak pull', () => {
    const t = make();
    secs(t, 1);
    t.game.pull(0.25);
    t.game.launch();
    secs(t, 5);
    expect(t.game.waiting).toBe(true);
  });

  it('tilts after repeated shoves, kills the flippers and forfeits the bonus', () => {
    const t = make();
    inPlay(t);
    const nudged = make();
    inPlay(nudged);
    nudged.game.nudge('left');
    secs(nudged, 1.5);
    expect(nudged.game.warnings).toBe(0);
    for (let i = 0; i < 40 && !t.game.tilted; i++) {
      t.game.nudge(i % 2 ? 'left' : 'right', 1.3);
      secs(t, 0.18);
    }
    expect(t.game.tilted).toBe(true);
    const score = t.game.player.score;
    t.game.flipper('left', true);
    secs(t, 0.2);
    expect(t.game.world.flippers[0].lift).toBeLessThan(0.05);
    secs(t, 12);
    expect(t.game.player.score).toBe(score);
    expect(t.game.player.ball).toBe(2);
  });

  it('keeps each player’s locked balls and progress separate', () => {
    const t = make({ players: 2, ballSaveSeconds: 0 });
    inPlay(t);
    t.rules.s.vaultOpen = true;
    const b = t.game.world.balls.find((x) => x.state === 'free')!;
    b.place(0, 748, -20);
    secs(t, 5);
    expect(t.rules.s.locks).toBe(1);
    expect(t.mechs.vault.length).toBe(1);
    t.game.ballSave = 0;
    t.game.world.balls.filter((x) => x.state === 'free').forEach((x) => x.place(0, 40));
    secs(t, 8);
    expect(t.game.current).toBe(1);
    expect(t.rules.s.locks).toBe(0);
    expect(t.mechs.vault.length).toBe(0);
  });
});

describe('Golden Metropolis rules', () => {
  /** Drop a ball straight into a hole. */
  const sink = (t: ReturnType<typeof make>, x: number, y: number) => {
    // The ball may be on its way back from a save
    for (let i = 0; i < 200 && !t.game.world.balls.some((v) => v.state === 'free'); i++) secs(t, 0.05);
    const b = t.game.world.balls.find((v) => v.state === 'free')!;
    b.place(x, y, -20);
    secs(t, 0.1);
  };
  const keepAlive = (t: ReturnType<typeof make>) => (t.game.ballSave = 30);

  it('counts one switch once', () => {
    const t = make();
    inPlay(t);
    const b = t.game.world.balls.find((v) => v.state === 'free')!;
    const before = t.game.player.score;
    b.place(160, 575, 13.5, 0, 1200);
    secs(t, 0.1);
    expect(t.rules.s.power.filter(Boolean).length).toBe(1);
    expect(t.game.player.score - before).toBe(8000);
  });

  it('scores a real ramp shot and returns the ball to the inlane', () => {
    const t = make();
    inPlay(t);
    keepAlive(t);
    const b = t.game.world.balls.find((v) => v.state === 'free')!;
    b.place(-88, 560, 13.5, -650, 2600);
    let inlane = false;
    secs(t, 3, () => {
      if (b.x < -150 && b.x > -194 && b.y < 330 && b.y > 230) inlane = true;
    });
    expect(t.rules.s.ramps).toBe(1);
    expect(inlane).toBe(true);
  });

  it('doesn’t count a ball from the skyway as a ramp shot', () => {
    const t = make();
    inPlay(t);
    keepAlive(t);
    sink(t, -160, 632);
    secs(t, 9);
    expect(t.rules.s.ramps).toBe(0);
    expect(t.game.world.balls.filter((b) => b.state === 'held').length).toBe(0);
  });

  it('can finish every mission, and seven of them light Empire Night', () => {
    const t = make();
    inPlay(t);
    const r = t.rules;
    for (const m of MISSIONS) {
      r.s.selected = m.id;
      keepAlive(t);
      sink(t, -160, 632);
      expect(r.s.active?.id).toBe(m.id);
      const fire: Record<string, () => void> = {
        finance: () => [1, 2, 3, 4].forEach((i) => r.onSwitch(`drop${i}`, 900, 1)),
        power: () => [1, 2, 3].forEach((i) => r.onSwitch(`power${i}`, 900, 1)),
        railway: () => {
          for (const [a, b] of [['orbitL', 'orbitR'], ['orbitR', 'orbitL']]) {
            r.onSwitch(a, 900, 1);
            r.tick(0.1);
            r.onSwitch('top', 900, 1);
            r.onSwitch(b, 900, -1);
          }
          secs(t, 6);
          keepAlive(t);
          sink(t, -160, 632);
        },
        bank: () => {
          r.onSwitch('bridge', 900, 1);
          r.onSwitch('bridge', 900, 1);
          secs(t, 6);
          expect(t.mechs.bridge).toBe(0);
          keepAlive(t);
          sink(t, 0, 748);
        },
        bridge: () => {
          for (let i = 0; i < 3; i++) r.onSwitch(i % 2 ? 'rampLMade' : 'rampRMade', 900, 1);
        },
        districts: () => {
          r.onSwitch('rampLMade', 900, 1);
          r.onSwitch('rampRMade', 900, 1);
          for (const [a, b] of [['orbitL', 'orbitR'], ['orbitR', 'orbitL']]) {
            r.onSwitch(a, 900, 1);
            r.tick(0.1);
            r.onSwitch('top', 900, 1);
            r.onSwitch(b, 900, -1);
          }
        },
        tower: () => {
          for (let i = 0; i < 7; i++) r.onSwitch('rampLMade', 900, 1);
        },
      };
      if (m.id === 'finance') secs(t, 0.5);
      fire[m.id]();
      expect(r.s.done, m.id).toContain(m.id);
      keepAlive(t);
      secs(t, 7);
    }
    expect(r.empireReady).toBe(true);
    keepAlive(t);
    sink(t, -160, 632);
    expect(r.mode).toBe('empire');
    let most = 0;
    secs(t, 14, () => {
      keepAlive(t);
      most = Math.max(most, t.game.world.balls.filter((b) => b.state === 'free').length);
    });
    expect(most).toBe(5);
    for (const s of SHOTS) if (s !== 'bank' && r.jackpots.has(s)) r['madeShot' as 'tick'](s as never);
    expect(r.jackpots.has('rampL')).toBe(false);
    // Drain down to one ball: the mode ends and the city starts again
    t.game.ballSave = 0;
    const live = t.game.world.balls.filter((b) => b.state === 'free');
    live.slice(1).forEach((b) => b.place(0, 40));
    live[0].place(0, 560);
    secs(t, 0.5);
    for (let i = 0; i < 40 && r.mode !== 'none'; i++) {
      live[0].place(0, 560);
      secs(t, 0.1);
    }
    expect(r.mode).toBe('none');
    expect(r.s.done.length).toBe(0);
  });

  it('locks two balls, starts multiball on the third and sends all three back out', () => {
    const t = make();
    inPlay(t);
    for (let i = 0; i < 3; i++) {
      t.rules.s.vaultOpen = true;
      t.rules.placeBridge();
      sink(t, 0, 748);
      if (i < 2) secs(t, 4);
    }
    expect(t.rules.mode).toBe('vault');
    let most = 0;
    secs(t, 12, () => {
      keepAlive(t);
      most = Math.max(most, t.game.world.balls.filter((b) => b.state === 'free').length);
    });
    expect(most).toBe(3);
    expect(t.mechs.vault.length).toBe(0);
  });

  it('stops the mission clock while the ball is in the subway', () => {
    const t = make();
    inPlay(t);
    keepAlive(t);
    sink(t, -160, 632);
    const before = t.rules.s.active!.time;
    secs(t, 2);
    expect(t.rules.s.active!.time).toBe(before);
  });
});
