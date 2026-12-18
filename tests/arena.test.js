// Quadra animada (Prompt Master, Entrega 3): a linha do tempo só reapresenta o que o motor decidiu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basketballAttrs } from './helpers.js';
import { simulateMatch } from '../server/squad/basketball.js';
import { rngFrom } from '../server/packs/engine.js';
import { buildTimeline, stepAt, liveBox, clockAt, currentRun, QUARTER } from '../public/js/arena-timeline.js';
import { buildPitchTimeline, pitchStats } from '../public/js/pitch-timeline.js';
import { simulateMatch as footballMatch } from '../server/squad/football.js';
import { footballAttrs, goalkeeperAttrs } from './helpers.js';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const side = (ovr, name, bench = 0) => ({ name, players: POS.map((p, i) => ({ card: { id: `${name}${i}`, player_id: `${name}p${i}`, player_name: `${name}${p}`, overall: ovr, position: p, alt_positions: [], attributes: basketballAttrs(ovr) }, pos: p, chem: 3 })),
  bench: Array.from({ length: bench }, (_, i) => ({ id: `${name}b${i}`, player_id: `${name}bp${i}`, player_name: `${name}B${i}`, overall: ovr + 4, position: POS[i], alt_positions: [], attributes: basketballAttrs(ovr + 4) })) });

test('quadra animada: placar final, pontos ao vivo e quartos batem com o motor; "só destaques" só encurta o tempo', () => {
  for (const seed of ['a1', 'a2', 'a3', 'a4']) {
    const m = simulateMatch({ home: side(86, 'H', 3), away: side(85, 'V', 3), rng: rngFrom(seed) });
    const full = buildTimeline(m);
    const quick = buildTimeline(m, { highlights: true });
    const final = [m.score.home, m.score.away];
    assert.deepEqual(full.steps.at(-1).sc, final);
    assert.deepEqual(quick.steps.at(-1).sc, final, 'só destaques termina no mesmo placar');
    assert.ok(quick.total < full.total * 0.6, 'só destaques é bem mais curto');
    assert.deepEqual(quick.steps.filter((s) => s.kind !== 'poss').map((s) => s.sc), full.steps.filter((s) => s.kind !== 'poss').map((s) => s.sc), 'mesmo placar etapa a etapa');
    // pontos ao vivo no fim = box score do motor
    const box = liveBox(full.steps, full.steps.length - 1);
    for (const sd of ['home', 'away']) for (const [id, b] of Object.entries(m.box[sd])) {
      assert.equal(box[id]?.pts ?? 0, b.pts, `pontos de ${id}`);
      assert.equal(box[id]?.reb ?? 0, b.reb, `rebotes de ${id}`);
      assert.equal(box[id]?.ast ?? 0, b.ast, `assistências de ${id}`);
    }
    // quartos na ordem e com o placar parcial certo
    const periods = full.steps.filter((s) => s.kind === 'period');
    assert.deepEqual(periods.map((p) => p.q), Array.from({ length: 4 + m.overtime }, (_, i) => i + 1));
    let h = 0, a = 0;
    periods.forEach((p, i) => { h += m.quarters[i].home; a += m.quarters[i].away; assert.deepEqual(p.sc, [h, a], `placar no fim do período ${i + 1}`); });
    // relógio nunca volta; placar nunca diminui
    for (let i = 1; i < full.steps.length; i++) {
      assert.ok(full.steps[i].t >= full.steps[i - 1].t - 1e-6);
      assert.ok(full.steps[i].sc[0] >= full.steps[i - 1].sc[0] && full.steps[i].sc[1] >= full.steps[i - 1].sc[1]);
    }
    assert.equal(stepAt(full.steps, 0), 0);
    assert.equal(stepAt(full.steps, full.total + 1e6), full.steps.length - 1);
  }
});

test('quadra animada: relógio por quarto e prorrogação; parcial (8–0, 12–2)', () => {
  assert.deepEqual(clockAt(0), { q: 1, left: QUARTER });
  assert.deepEqual(clockAt(QUARTER * 3 + 600), { q: 4, left: 120 });
  assert.deepEqual(clockAt(QUARTER * 4 + 100), { q: 5, left: 200 });
  const st = (sc) => ({ sc });
  assert.deepEqual(currentRun([st([0, 0]), st([2, 0]), st([5, 0]), st([7, 0]), st([9, 0])], 4), { side: 0, pts: 9, against: 0 });
  assert.deepEqual(currentRun([st([0, 0]), st([6, 0]), st([6, 2]), st([12, 2])], 3), { side: 0, pts: 12, against: 2 }, '12–2 continua sendo parcial');
  assert.deepEqual(currentRun([st([0, 0]), st([3, 0]), st([3, 3])], 2), { side: 1, pts: 3, against: 0 });
});

test('campo animado (futebol): placar, pênaltis e números ao vivo batem com o motor; "só destaques" termina igual', () => {
  const POSF = ['GOL', 'LD', 'ZAG', 'ZAG', 'LE', 'VOL', 'MC', 'MEI', 'PD', 'PE', 'ATA'];
  const team = (o, n) => ({ name: n, players: POSF.map((p, i) => ({ card: { id: `${n}${i}`, player_id: `${n}p${i}`, player_name: `${n}${i}`, overall: o, position: p, alt_positions: [], attributes: p === 'GOL' ? goalkeeperAttrs(o) : footballAttrs(o) }, pos: p, chem: 3 })), bench: [] });
  let sawPens = false;
  for (let k = 0; k < 24; k++) {
    const m = footballMatch({ home: team(80, 'H'), away: team(80, 'A'), rng: rngFrom(`pt${k}`), knockout: true });
    const full = buildPitchTimeline(m), quick = buildPitchTimeline(m, { highlights: true });
    const final = [m.score.home, m.score.away];
    assert.deepEqual(full.steps.at(-1).sc, final);
    assert.deepEqual(quick.steps.at(-1).sc, final);
    assert.ok(quick.total < full.total);
    const st = pitchStats(full.steps, full.steps.length - 1);
    assert.deepEqual(st.goals, final);
    for (const key of ['shots', 'on_target', 'saves', 'corners', 'yellow', 'red']) assert.deepEqual(st[key], m.chances[key], key);
    if (m.penalties) { sawPens = true; assert.deepEqual(full.steps.at(-2).pens, [m.penalties.home, m.penalties.away], 'placar dos pênaltis'); }
    for (let i = 1; i < full.steps.length; i++) assert.ok(full.steps[i].sc[0] >= full.steps[i - 1].sc[0] && full.steps[i].sc[1] >= full.steps[i - 1].sc[1]);
  }
  assert.ok(sawPens, 'pelo menos um jogo foi aos pênaltis');
});

test('momentum (seção 23): avisos só com o que já aconteceu e sempre verdadeiros no fim', async () => {
  const { bkMomentum, fbMomentum } = await import('../public/js/momentum.js');
  let dd = 0, flips = 0;
  for (let k = 0; k < 30; k++) {
    const m = simulateMatch({ home: side(84 + (k % 5), 'H', 2), away: side(84, 'V', 2), rng: rngFrom(`mom${k}`) });
    const { steps } = buildTimeline(m);
    const mom = bkMomentum();
    const said = [];
    steps.forEach((st, i) => { for (const x of mom.step(st)) said.push({ ...x, i }); });
    // repetir as mesmas etapas (linha do tempo refeita) não repete aviso
    for (const st of steps) assert.deepEqual(mom.step(st), []);
    for (const x of said.filter((s) => /double/.test(s.tag ?? ''))) {
      dd++;
      const id = Object.keys(liveBox(steps, x.i)).find((pid) => x.tag.startsWith(`${pid}:`));
      const b = liveBox(steps, x.i)[id];
      const n = ['pts', 'reb', 'ast', 'stl', 'blk'].filter((key) => b[key] >= 10).length;
      assert.ok(n >= (/triple/.test(x.tag) ? 3 : 2), `${x.tag} confere com o box até ali`);
    }
    for (const x of said.filter((s) => /^Virada/.test(s.tag ?? ''))) {
      flips++;
      const sc = steps[x.i].sc, team = x.tag.endsWith('Fora') ? 1 : 0;
      assert.ok(sc[team] > sc[1 - team], 'virada: o time está na frente naquele momento');
    }
  }
  assert.ok(dd > 0, 'algum double-double na amostra');
  let hat = 0;
  for (let k = 0; k < 60; k++) {
    const F = ['GOL', 'LD', 'ZAG', 'ZAG', 'LE', 'VOL', 'MC', 'MEI', 'PD', 'ATA', 'PE'];
    const fs = (o, n) => ({ name: n, players: F.map((p, i) => ({ card: { id: `${n}${i}`, player_name: `${n}${i}`, overall: o, position: p, attributes: p === 'GOL' ? goalkeeperAttrs(o) : footballAttrs(o) }, pos: p, chem: 3 })), bench: [] });
    const m = footballMatch({ home: fs(88, 'H'), away: fs(72, 'V'), rng: rngFrom(`momf${k}`) });
    const { steps } = buildPitchTimeline(m);
    const mom = fbMomentum();
    const goalsBy = {};
    for (const st of steps) {
      if (st.play?.k === 'goal') goalsBy[st.play.id] = (goalsBy[st.play.id] ?? 0) + 1;
      for (const x of mom.step(st)) {
        if (/^Hat-trick/.test(x.tag ?? '')) { hat++; assert.equal(goalsBy[x.tag.replace('Hat-trick de ', '')], 3, 'hat-trick no terceiro gol, nem antes nem depois'); }
        if (/^Virada/.test(x.tag ?? '')) { const sc = st.play.sc, t = x.tag.endsWith('Fora') ? 1 : 0; assert.ok(sc[t] > sc[1 - t]); }
        if (x.tag === 'Defesa decisiva') assert.ok(st.play.m >= 75 && st.play.res === 'defesa');
      }
    }
  }
  assert.ok(hat > 0, 'algum hat-trick na amostra (time 88 contra 72)');
});
