// Pós-jogo (Prompt Master, Entrega 5): a análise só lê o que a simulação gravou.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basketballAttrs, footballAttrs, goalkeeperAttrs } from './helpers.js';
import { simulateMatch as basketball } from '../server/squad/basketball.js';
import { simulateMatch as football } from '../server/squad/football.js';
import { rngFrom } from '../server/packs/engine.js';
import { analyzeMatch, hasPostgame, scoreFlow, biggestRun } from '../public/js/postgame-model.js';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const bk = (ovr, n) => ({ name: n, players: POS.map((p, i) => ({ card: { id: `${n}${i}`, player_name: `${n}${p}`, overall: ovr, position: p, attributes: basketballAttrs(ovr + i) }, pos: p, chem: 3 })), bench: [] });
const F = ['GOL', 'LD', 'ZAG', 'ZAG', 'LE', 'VOL', 'MC', 'MEI', 'PD', 'ATA', 'PE'];
const fb = (ovr, n) => ({ name: n, players: F.map((p, i) => ({ card: { id: `${n}${i}`, player_name: `${n}${i}`, overall: ovr, position: p, attributes: p === 'GOL' ? goalkeeperAttrs(ovr) : footballAttrs(ovr) }, pos: p, chem: 3 })),
  bench: [0, 1, 2].map((i) => ({ id: `${n}b${i}`, player_name: `${n}b${i}`, overall: ovr - 2, position: 'MC', attributes: footballAttrs(ovr - 2) })) });
const dress = (m, home, away) => {
  m.home = { name: home.name }; m.away = { name: away.name };
  m.cards = Object.fromEntries([...home.players.map((p) => p.card), ...(home.bench ?? []), ...away.players.map((p) => p.card), ...(away.bench ?? [])].map((c) => [c.id, c]));
  return m;
};

test('pós-jogo do basquete: números batem com o box score e com o placar', () => {
  for (let k = 0; k < 25; k++) {
    const home = bk(84, 'H'), away = bk(80 + (k % 8), 'V');
    const m = dress(basketball({ home, away, rng: rngFrom(`pgb${k}`) }), home, away);
    assert.ok(hasPostgame(m));
    const r = analyzeMatch(m, k % 2 ? 'away' : 'home');
    const stat = (key) => r.teamStats.find((s) => s.key === key);
    assert.deepEqual([stat('pts').h, stat('pts').a], [m.score.home, m.score.away]);
    // período a período soma o placar
    assert.equal(r.periods.home.reduce((a, b) => a + b, 0), m.score.home);
    // pontos por jogador na análise = box score do motor
    for (const p of r.players) assert.equal(p.stats.pts, m.box[p.side][p.id].pts);
    // arremessos certos dão os pontos de quadra: 2·FGM + 3PM + LL = pontos − lances livres do "cesta e falta"
    for (const sd of ['home', 'away']) {
      const fg = stat('fg').sub[sd === 'home' ? 0 : 1].split('/').map(Number), tp = stat('tp').sub[sd === 'home' ? 0 : 1].split('/').map(Number), ft = stat('ft').sub[sd === 'home' ? 0 : 1].split('/').map(Number);
      const and1 = m.plays.filter((p) => p.s === sd[0]).flatMap((p) => p.a).filter((a) => a.and1).length;
      assert.equal(2 * fg[0] + tp[0] + ft[0] + and1, m.score[sd], `pontos de ${sd} pelos arremessos`);
      assert.ok(fg[0] <= fg[1] && tp[1] <= fg[1]);
    }
    // resultado e destaques coerentes
    assert.equal(r.outcome.kind, m.winner === r.user ? 'win' : 'loss');
    assert.equal(r.highlights[0].role, 'mvp');
    assert.ok(r.summary.length >= 2 && r.summary.every((t) => typeof t === 'string' && t.length > 20));
    assert.ok(r.moments.length >= 1);
    if (m.overtime) assert.equal(r.outcome.variant === 'prorrogacao' || r.outcome.variant === 'ultimo-segundo', true);
  }
});

test('pós-jogo do futebol: gols, artilheiros e pênaltis vêm do lance a lance', () => {
  let pens = 0;
  for (let k = 0; k < 40; k++) {
    const home = fb(83, 'H'), away = fb(80 + (k % 6), 'V');
    const m = dress(football({ home, away, rng: rngFrom(`pgf${k}`), knockout: true }), home, away);
    assert.ok(hasPostgame(m));
    const r = analyzeMatch(m, 'home');
    const goals = r.players.reduce((a, p) => a + p.stats.goals, 0);
    assert.equal(goals, m.score.home + m.score.away, 'gols dos jogadores = placar');
    for (const sd of ['home', 'away']) assert.equal(r.players.filter((p) => p.side === sd).reduce((a, p) => a + p.stats.goals, 0), m.score[sd]);
    const st = Object.fromEntries(r.teamStats.map((s) => [s.key, s]));
    assert.ok(st.on.h >= m.score.home && st.on.a >= m.score.away, 'no alvo inclui os gols');
    assert.ok(st.shots.h >= st.on.h && st.shots.a >= st.on.a);
    assert.equal(st.saves.h, st.on.a - m.score.away, 'defesas da casa = chutes no alvo do rival que não entraram');
    for (const p of r.players) assert.ok(p.min >= 0 && p.min <= 90);
    if (m.penalties) { pens++; assert.equal(r.outcome.variant, 'penaltis'); assert.deepEqual([st.pen.h, st.pen.a], [m.penalties.home, m.penalties.away]); }
    assert.ok(r.notes.some((n) => /estimativa/.test(n)), 'avisa que as chances são estimativa');
    assert.ok(!r.teamStats.some((s) => /posse|passe|impedimento/i.test(s.label)), 'não inventa o que o motor não calcula');
  }
  assert.ok(pens > 0, 'alguma decisão por pênaltis na amostra');
  // liga (sem mata-mata): o empate vem como winner 'draw' e o pós-jogo não pode tratar isso como um time
  let draws = 0;
  for (let k = 0; k < 40; k++) {
    const home = fb(80, 'H'), away = fb(80, 'V');
    const m = dress(football({ home, away, rng: rngFrom(`pgd${k}`), knockout: false }), home, away);
    const r = analyzeMatch(m, 'home');
    if (m.winner === 'draw') { draws++; assert.equal(r.outcome.kind, 'draw'); assert.equal(r.winner, null); }
    assert.ok(r.summary.length >= 1 && r.summary.every((t) => !/undefined/.test(t)), 'resumo sem "undefined"');
  }
  assert.ok(draws > 0, 'algum empate na amostra da liga');
});

test('placar ao longo do jogo: virada, trocas de liderança e maior sequência', () => {
  const f = scoreFlow([{ t: 1, sc: [2, 0] }, { t: 2, sc: [2, 3] }, { t: 3, sc: [4, 3] }, { t: 4, sc: [4, 4] }, { t: 5, sc: [4, 6] }]);
  assert.deepEqual(f.maxLead, { home: 2, away: 2 });
  assert.equal(f.changes, 3);
  assert.deepEqual(f.lastTakeover, { t: 5, side: 'away', sc: [4, 6] });
  assert.equal(f.maxDeficit.away, 2);
  const run = biggestRun([{ side: 'home', pts: 2, t: 1 }, { side: 'away', pts: 3, t: 2 }, { side: 'away', pts: 2, t: 3 }, { side: 'away', pts: 3, t: 4 }, { side: 'home', pts: 1, t: 5 }]);
  assert.deepEqual([run.side, run.pts, run.t], ['away', 8, 2]);
});

test('pré-jogo: iniciais do escudo e números do elenco saem só das cartas da partida', async () => {
  const { crestInitials, squadNumbers } = await import('../public/js/pregame.js');
  assert.equal(crestInitials('Meu time'), 'MT');
  assert.equal(crestInitials('Rivais'), 'RI');
  assert.equal(crestInitials('São Paulo FC'), 'SP');
  assert.equal(crestInitials(''), '?');
  const cards = { a: { id: 'a', overall: 90, player_name: 'A' }, b: { id: 'b', overall: 80, player_name: 'B' }, c: { id: 'c', overall: 70, player_name: 'C' }, d: { id: 'd', overall: 60, player_name: 'D' } };
  const n = squadNumbers({ rating: 82, players: ['a', 'b', 'c', 'd'].map((id, i) => ({ card_id: id, pos: 'MC', chem: i })), bench: ['x', 'y'] }, cards);
  assert.equal(n.rating, 82);
  assert.equal(n.avg, 75);
  assert.equal(n.top3, 80);
  assert.equal(n.chem, 6);
  assert.equal(n.best.id, 'a');
  assert.equal(n.bench, 2);
});
