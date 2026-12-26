import { test } from 'vitest';
import { createGoldenMetropolis } from '../src/tables/golden-metropolis';
import { Bot } from './bot';
test('probe', () => {
  for (const slop of [2, 6]) {
  const tally: Record<string, number> = {}; const scores: number[] = []; let time = 0, balls = 0; const msgs: Record<string, number> = {}; const agg: any = {}; const stuck: string[]=[]; const drainsVia: Record<string,number>={};
  for (let s = 1; s <= 25; s++) {
    const { game: g, rules } = createGoldenMetropolis({ players: 1, ballsPerGame: 3, ballSaveSeconds: 10, tiltWarnings: 2, seed: s });
    g.start(); let seed = s * 7919; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const bot = new Bot(g, slop, rnd); let last=''; let t=0;
    while (g.phase !== 'over' && t < 1500) {
      bot.step(1/240); const before=g.stats.searches; const pos=g.world.balls.filter(b=>b.state==='free').map(b=>`${b.x.toFixed(0)},${b.y.toFixed(0)},${b.z.toFixed(0)}${b.track?.def.id??''}`).join('|');
      g.advance(8); t += 1/240+0;
      if (g.stats.searches>before) stuck.push(pos);
      for (const e of g.physical) { if (e.type === 'switch') { tally[e.id] = (tally[e.id] ?? 0) + 1; if(/lane[LR]/.test(e.id)) last=e.id; else if(!/power/.test(e.id)||1) last = /outlane/.test(e.id)?e.id:'centre'; } if (e.type === 'capture') tally[e.id] = (tally[e.id] ?? 0) + 1; if(e.type==='kick'){tally[e.id]=(tally[e.id]??0)+1; last='centre'} if(e.type==='drain') drainsVia[last]=(drainsVia[last]??0)+1; }
      for (const c of g.cues) if (c.type === 'message') msgs[c.title] = (msgs[c.title] ?? 0) + 1; g.cues.length = 0;
    }
    scores.push(g.players[0].score); time += g.stats.time; balls += g.stats.balls; for (const k in g.stats) agg[k] = (agg[k] ?? 0) + (g.stats as any)[k];
    void rules;
  }
  scores.sort((a, b) => a - b);
  console.log('SLOP', slop, 'median', scores[12].toLocaleString(), 'max', scores[24].toLocaleString(), 'min', scores[0].toLocaleString(), 'sec/ball', (time / balls).toFixed(1), JSON.stringify(agg));
  console.log(JSON.stringify(tally)); console.log(JSON.stringify(msgs)); console.log('drains', JSON.stringify(drainsVia)); console.log('stuck', stuck.slice(0,30).join('  '));
  }
});
