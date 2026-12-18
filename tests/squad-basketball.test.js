// Fase 7: Draft e time do basquete. Jogadores daqui são de demonstração (fonte 'demo').
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, basketballAttrs } from './helpers.js';
import { squadCatalog, formationById, chemistry, balance, simulateMatch, fitsSlot, squadDuos, shotLoc } from '../server/squad/basketball.js';
import { squadServices } from '../server/squad/service.js';
import { packService, syncPackDefinitions, rngFrom } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const TIER = (o) => (o >= 96 ? 'bk_t11_magma' : o >= 90 ? 'bk_t05_ametista' : o >= 85 ? 'bk_t03_safira' : o >= 81 ? 'bk_t02_esmeralda' : 'bk_t01_ouro');

async function bkWorld() {
  const ctx = await memoryDb();
  let n = 0;
  for (const pos of POS) {
    for (let i = 0; i < 16; i++) {
      const ovr = 64 + i * 2;
      const p = demoPlayer(ctx.repos, 'basketball', ++n, { primary_position: pos });
      demoCard(ctx.repos, 'basketball', p, { overall: ovr, position: pos, rarity_id: TIER(ovr), attributes: basketballAttrs(ovr) });
    }
  }
  syncPackDefinitions(ctx.db);
  const packs = packService(ctx.db, ctx.repos);
  const user = ctx.repos.users.create({ username: 'treinador', pin: '1234', startingCoins: 20000 });
  return { ...ctx, packs, sq: squadServices(ctx.db, ctx.repos, packs), user };
}

const fake = (pos, extra = {}) => ({ id: `${pos}-${Math.random()}`, player_name: pos, overall: 80, position: pos, alt_positions: [], attributes: {},
  team_id: 'lal', conference: 'Oeste', nation_id: 'usa', rarity_id: 'bk_t01_ouro', ...extra });

test('basquete: quinteto com 5 posições, posições compatíveis e química até 15', () => {
  const c = squadCatalog();
  assert.equal(c.formations.length, 1);
  const f = formationById('quinteto');
  assert.deepEqual(f.slots.map(([p]) => p), POS);
  // estrita (pedido do usuário, 18/12/2026): só as posições impressas na carta
  assert.ok(!fitsSlot(fake('SG'), 'PG'), 'SG não joga de PG');
  assert.ok(!fitsSlot(fake('PF'), 'C'));
  assert.ok(!fitsSlot(fake('SF', { alt_positions: ['PF'] }), 'SG'), 'LeBron SF/PF não joga de SG');
  assert.ok(fitsSlot(fake('SG', { alt_positions: ['PG'] }), 'PG'), 'posição secundária impressa vale');
  assert.ok(!fitsSlot(fake('PG'), 'C'));
  assert.ok(fitsSlot(fake('SF', { alt_positions: ['PF'] }), 'PF'));
  const all = POS.map((p) => fake(p));
  assert.equal(chemistry(f, all).total, 15);
  const loose = POS.map((p, i) => fake(p, { team_id: `t${i}`, conference: i % 2 ? 'Leste' : 'Oeste', nation_id: `n${i}` }));
  // Sem química no basquete (como no MyTEAM): times, conferências e nações diferentes não tiram nada.
  const ch = chemistry(f, loose);
  assert.deepEqual(ch.per, [3, 3, 3, 3, 3]);
  const wrong = [...all];
  wrong[4] = fake('PG');
  assert.equal(chemistry(f, wrong).per[4], 0);
});

test('basquete: equilíbrio perímetro/garrafão/defesa vem dos atributos', () => {
  const shooters = POS.map((p) => fake(p, { attributes: { three_point: 95, mid_range: 90, ball_handle: 90, speed_with_ball: 90, close_shot: 50, driving_layup: 50, driving_dunk: 40, standing_dunk: 40, post_control: 40, offensive_rebound: 40 } }));
  const bigs = POS.map((p) => fake(p, { attributes: { three_point: 40, mid_range: 50, ball_handle: 45, speed_with_ball: 45, close_shot: 92, driving_layup: 85, driving_dunk: 90, standing_dunk: 95, post_control: 90, offensive_rebound: 90 } }));
  const a = balance(shooters), b = balance(bigs);
  assert.ok(a.perimeter > b.perimeter);
  assert.ok(b.paint > a.paint);
});

function side(ovr, name, bench = 0) {
  return { name, formation: 'quinteto', players: POS.map((p, i) => ({ card: { ...fake(p), id: `${name}${i}`, player_name: `${name}${p}`, overall: ovr, attributes: basketballAttrs(ovr) }, pos: p, chem: 3 })),
    bench: Array.from({ length: bench }, (_, i) => ({ ...fake(POS[i]), id: `${name}b${i}`, player_name: `${name}B${i}`, overall: ovr + 5, attributes: basketballAttrs(ovr + 5) })) };
}

test('basquete: jogo reproduzível, sem empate, placar = soma do box score, mais forte vence bem mais', () => {
  const a = simulateMatch({ home: side(85, 'A'), away: side(80, 'B'), rng: rngFrom('x') });
  assert.deepEqual(a, simulateMatch({ home: side(85, 'A'), away: side(80, 'B'), rng: rngFrom('x') }));
  let strong = 0, total = 0, ots = 0;
  for (let i = 0; i < 300; i++) {
    const m = simulateMatch({ home: side(90, 'A'), away: side(78, 'B'), rng: rngFrom(`s${i}`) });
    assert.notEqual(m.score.home, m.score.away);
    for (const t of ['home', 'away']) assert.equal(Object.values(m.box[t]).reduce((s, b) => s + b.pts, 0), m.score[t]);
    assert.equal(m.quarters.reduce((s, q) => s + q.home, 0), m.score.home);
    if (m.winner === 'home') strong++;
    total += m.score.home + m.score.away;
    if (m.overtime) ots++;
  }
  assert.ok(strong > 250, `forte venceu ${strong}/300`);
  assert.ok(total / 300 > 170 && total / 300 < 260, `média de pontos ${total / 300}`);
  let h = 0, ot = 0;
  for (let i = 0; i < 300; i++) {
    const m = simulateMatch({ home: side(84, 'A'), away: side(84, 'B'), rng: rngFrom(`e${i}`) });
    if (m.winner === 'home') h++;
    if (m.overtime) ot++;
  }
  assert.ok(h > 110 && h < 190, `iguais: mandante ${h}/300`);
  assert.ok(ot > 0, 'prorrogação acontece entre times iguais');
});

test('basquete: faltas pessoais com média realista; com 6 o jogador é excluído e não volta à quadra', () => {
  let pf = 0, outs = 0, checked = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const m = simulateMatch({ home: side(84, 'A', 5), away: side(84, 'B', 5), rng: rngFrom(`pf${i}`) });
    for (const t of ['home', 'away']) for (const b of Object.values(m.box[t])) { pf += b.pf; assert.ok(b.pf <= 6, 'ninguém passa de 6 faltas'); }
    for (const e of m.events.filter((x) => x.type === 'foulout')) {
      outs++;
      assert.equal(m.box[e.team][e.card_id].pf, 6);
      // excluído não marca mais pontos depois
      assert.ok(!m.events.some((x) => x.t > e.t && x.type === 'score' && x.card_id === e.card_id), 'excluído pontuou depois');
      checked++;
    }
  }
  const perTeam = pf / N / 2;
  assert.ok(perTeam > 15 && perTeam < 24, `faltas por time ${perTeam}`);
  assert.ok(outs / N < 0.3, `exclusões por jogo ${outs / N}`);
});

test('basquete: cansaço — sem reservas o quinteto cansa e perde para um time igual com banco mais fraco', () => {
  const withBench = (name, n) => {
    const t = side(85, name);
    t.bench = POS.slice(0, n).map((p, i) => ({ ...fake(p), id: `${name}b${i}`, player_name: `${name}B${i}`, overall: 79, attributes: basketballAttrs(79) }));
    return t;
  };
  let wins = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const h = i % 2 === 0; // o time com banco alterna entre mandante e visitante
    const m = simulateMatch({ home: withBench('A', h ? 5 : 0), away: withBench('B', h ? 0 : 5), rng: rngFrom(`cansaco${i}`) });
    if ((m.winner === 'home') === h) wins++;
  }
  assert.ok(wins / N > 0.5, `time com banco venceu ${wins / N}`);
  // a pontuação continua realista
  const m = simulateMatch({ home: side(85, 'A', 3), away: side(85, 'B', 3), rng: rngFrom('pts') });
  assert.ok(m.score.home + m.score.away > 170 && m.score.home + m.score.away < 270);
});

test('basquete: reservas jogam minutos e o total de minutos é 5 × duração', () => {
  const m = simulateMatch({ home: side(80, 'A', 3), away: side(80, 'B'), rng: rngFrom('banco') });
  const mins = Object.entries(m.box.home);
  const bench = mins.filter(([id]) => id.includes('b'));
  assert.ok(bench.some(([, b]) => b.min > 5), 'reserva entrou em quadra');
  const total = mins.reduce((s, [, b]) => s + b.min, 0);
  const expect = (48 + 5 * m.overtime) * 5;
  assert.ok(Math.abs(total - expect) <= 5, `minutos ${total} ≈ ${expect}`);
});

test('basquete: draft vai direto ao capitão, 5 titulares + 5 reservas, joga até o fim e paga uma vez', async () => {
  const { sq, user, repos } = await bkWorld();
  const cfg = squadCatalog().draft;
  let d = sq.draft.start(user.id, 'basketball', { seed: 'bk1' });
  assert.equal(d.sport, 'basketball');
  assert.equal(d.step, 'captain');
  assert.equal(d.formation.id, 'quinteto');
  assert.equal(d.coins, 20000 - cfg.entry_cost);
  for (const id of d.captain_options) assert.ok(sq.load(id).overall >= cfg.captain_min_overall);
  d = sq.draft.chooseCaptain(user.id, d.id, d.captain_options[0]);
  for (const k of [...d.slots.map((x, i) => (x ? null : `s${i}`)).filter(Boolean), ...d.bench.map((_, i) => `b${i}`)]) {
    d = sq.draft.slotOptions(user.id, d.id, k);
    if (k[0] === 's') {
      const pos = d.formation.slots[Number(k.slice(1))].pos;
      for (const id of d.options[k]) assert.ok(fitsSlot(sq.load(id), pos));
      // opções de titular: só a posição natural da vaga (o banco de teste tem cartas de sobra em cada posição)
      assert.deepEqual([...new Set(d.options[k].map((id) => sq.load(id).position))], [pos], `vaga ${pos}`);
    }
    d = sq.draft.pick(user.id, d.id, k, d.options[k][0]);
  }
  assert.equal(d.summary.filled, 5);
  assert.equal(d.summary.chem_max, null); // basquete sem química
  assert.equal(d.summary.chemistry, null);
  assert.equal(d.summary.points, d.summary.rating);
  assert.ok(d.summary.balance.perimeter > 0);
  d = sq.draft.finish(user.id, d.id);
  const coins0 = repos.users.progress(user.id, 'basketball').coins;
  let r;
  while (d.status === 'playing') { r = sq.draft.play(user.id, d.id); d = r.draft; assert.ok(r.match.box); }
  const wins = d.rounds.filter((x) => x.won).length;
  assert.equal(repos.users.progress(user.id, 'basketball').coins, coins0 + cfg.rewards_by_wins[wins]);
  // carteira única (RC): o futebol vê o mesmo saldo
  assert.equal(repos.users.progress(user.id, 'football').coins, repos.users.progress(user.id, 'basketball').coins);
  assert.equal(sq.draft.current(user.id, 'basketball'), null);
});

test('basquete: meu time com a coleção e amistoso', async () => {
  const { sq, user, repos, db } = await bkWorld();
  for (const r of db.all("SELECT id FROM cards WHERE sport = 'basketball' ORDER BY overall DESC LIMIT 30")) repos.collection.grant(user.id, r.id, { via: 'admin' });
  const t = sq.squad.auto(user.id, 'basketball', 'quinteto');
  assert.equal(t.summary.filled, 5);
  assert.ok(t.summary.in_position.every(Boolean));
  assert.equal(t.bench.filter(Boolean).length, 5);
  assert.deepEqual(t.bench_missing, [], 'banco com armador, ala e pivô');
  assert.throws(() => sq.squad.save(user.id, 'basketball', { formation: 'quinteto', slots: t.slots.slice(0, 4) }), /5 posições/);
  const r = sq.squad.friendly(user.id, 'basketball', 'medio', { seed: 'am1' });
  assert.equal(r.match.sport, 'basketball');
  assert.ok(r.match.reward.coins > 0);
  assert.ok(r.match.away.bench.length > 0, 'a IA também tem reservas');
});

test('HTTP: draft e time do basquete pelo servidor', async () => {
  const ctx = await bkWorld();
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const call = async (method, url, body, token) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    const t = (await call('POST', '/profiles', { username: 'cris', pin: '1234' })).body.token;
    const g = await call('GET', '/basketball/draft', null, t);
    assert.equal(g.status, 200);
    assert.equal(g.body.config.rounds[3].name, 'Finais');
    assert.ok(g.body.config.champion_pack_name);
    const d = await call('POST', '/basketball/draft', {}, t);
    assert.equal(d.status, 201);
    assert.equal(d.body.step, 'captain');
    assert.ok(d.body.cards[d.body.captain_options[0]].player_name);
    const sq = await call('GET', '/basketball/squad', null, t);
    assert.equal(sq.body.formation.id, 'quinteto');
    assert.equal(sq.body.slots.length, 5);
    assert.equal((await call('GET', '/football/draft', null, t)).body.current, null, 'draft de basquete não aparece no futebol');
  } finally { server.close(); }
});

test('posição pela carta: armador cuja arte diz SF/PF não aparece na vaga de PG e o time o vê como SF', async () => {
  const { sq, user, db } = await bkWorld();
  const { ART_ONLY_MIN_PLAYERS } = await import('../server/images/cardart.js');
  const pgs = db.all("SELECT DISTINCT player_id AS p FROM cards WHERE sport = 'basketball' AND position = 'PG' ORDER BY player_id").map((r) => r.p)
    .slice(0, ART_ONLY_MIN_PLAYERS - 1); // abaixo do mínimo: a regra "só com sua arte" fica desligada
  assert.ok(pgs.length >= 3);
  pgs.forEach((p, i) => db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, source_label, match_method, positions)
    VALUES ('basketball', ?, 'x', 'x.png', ?, 'teste', 'nome', '["SF","PF"]')`, [p, `pos${i}`]));
  const someCard = db.get('SELECT id FROM cards WHERE player_id = ?', [pgs[0]]).id;
  assert.deepEqual([sq.load(someCard).position, sq.load(someCard).alt_positions, sq.load(someCard).position_from_art], ['SF', ['PF'], true]);
  const changed = new Set(pgs);
  for (const seed of ['p1', 'p2', 'p3', 'p4']) {
    let d = sq.draft.start(user.id, 'basketball', { seed });
    d = sq.draft.chooseCaptain(user.id, d.id, d.captain_options[0]);
    const k = `s${d.formation.slots.findIndex((s, i) => s.pos === 'PG' && !d.slots[i])}`;
    if (k === 's-1') { sq.draft.abandon?.(user.id, d.id); continue; }
    d = sq.draft.slotOptions(user.id, d.id, k);
    for (const id of d.options[k]) assert.ok(!changed.has(sq.load(id).player_id), 'armador com carta de SF/PF não é opção de PG');
    db.run("UPDATE drafts SET status = 'abandoned' WHERE id = ?", [d.id]);
  }
});

test('só cartas com foto (modo sempre): esporte sem fotos fecha; com fotos, coleção e lista escondem as sem foto', async () => {
  const ctx = await bkWorld();
  const { setArtOnlyMode, artOnlyStatus, ART_ONLY_MIN_TO_PLAY } = await import('../server/images/cardart.js');
  assert.equal(artOnlyStatus(ctx.db, 'basketball').mode, 'auto', 'banco sem a escolha: modo antigo');
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  try {
    const t = (await call('POST', '/profiles', { username: 'foto', pin: '1234' })).body.token;
    assert.equal((await call('POST', '/basketball/packs/bk_basico/open', {}, t)).status, 200, 'modo antigo: abre normal');
    const before = (await call('GET', '/basketball/cards?limit=5')).body.total;
    assert.ok((await call('GET', '/basketball/collection', null, t)).body.total > 0, 'antes: a coleção tem as cartas do pacote');
    // liga pelo servidor (pedido local) e o basquete sem fotos fecha
    assert.equal((await call('POST', '/card-art/mode', { mode: 'sempre' })).status, 200);
    assert.equal(artOnlyStatus(ctx.db, 'basketball').closed, true);
    const shut = await call('POST', '/basketball/packs/bk_basico/open', {}, t);
    assert.equal(shut.status, 409);
    assert.match(shut.body.error, new RegExp(`abre quando tiver fotos de ${ART_ONLY_MIN_TO_PLAY} jogadores \\(agora: 0\\)`));
    assert.equal((await call('POST', '/basketball/draft', {}, t)).status, 409);
    assert.equal((await call('GET', '/basketball/cards?limit=5')).body.total, 0, 'lista sem cartas sem foto');
    assert.equal((await call('GET', '/basketball/collection', null, t)).body.total, 0, 'coleção esconde (não apaga)');
    assert.ok(ctx.db.get("SELECT COUNT(*) AS n FROM user_cards").n > 0, 'as cópias continuam no banco');
    // poucos jogadores com foto (o mínimo para jogar, bem abaixo de 30): já abre, e só eles aparecem
    const ps = ctx.db.all("SELECT DISTINCT player_id AS p FROM cards WHERE sport = 'basketball' ORDER BY player_id LIMIT ?", [ART_ONLY_MIN_TO_PLAY]).map((r) => r.p);
    ps.forEach((p, i) => ctx.db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, source_label, match_method) VALUES ('basketball', ?, 'x', 'x.png', ?, 't', 'nome')`, [p, `f${i}`]));
    assert.equal(artOnlyStatus(ctx.db, 'basketball').closed, false);
    const listed = (await call('GET', '/basketball/cards?limit=500')).body;
    assert.ok(listed.total > 0 && listed.total < before);
    assert.ok(listed.cards.every((c) => ps.includes(c.player_id)));
    assert.equal((await call('POST', '/basketball/packs/bk_basico/open', {}, t)).status, 200);
    assert.equal((await call('POST', '/card-art/mode', { mode: 'xyz' })).status, 400);
    assert.equal((await call('POST', '/card-art/open-folder', { which: 'C:/Windows' })).status, 400, 'só as pastas do jogo');
    setArtOnlyMode(ctx.db, 'auto');
  } finally { server.close(); }
});

test('Dynamic Duos: valem com os dois em quadra, cada jogador em 1 dupla, no máximo 2 por time; overall intacto', () => {
  const named = (names) => { const s = side(85, 'D'); s.players.forEach((p, i) => { p.card.player_name = names[i]; p.card.player_id = `pl_${i}`; }); return s; };
  const s = named(['Kobe Bryant', "Shaquille O'Neal", 'Stephen Curry', 'Klay Thompson', 'Tim Duncan']);
  const ds = squadDuos(s.players.map((p) => p.card));
  assert.deepEqual(ds.map((d) => [d.a, d.b, d.source]), [['Kobe Bryant', "Shaquille O'Neal", 'Draft Rivals'], ['Stephen Curry', 'Klay Thompson', 'Draft Rivals']]);
  // terceira dupla possível (Duncan–Parker) não entra: limite de 2 por time
  const three = named(['Kobe Bryant', "Shaquille O'Neal", 'Stephen Curry', 'Klay Thompson', 'Tim Duncan']);
  three.players.push({ card: { ...three.players[4].card, id: 'Dx', player_name: 'Tony Parker', player_id: 'pl_x' }, pos: 'PG', chem: 3 });
  assert.equal(squadDuos(three.players.map((p) => p.card)).length, 2);
  // jogador numa dupla só: LeBron com Wade e com... (só uma dupla por jogador)
  assert.equal(squadDuos([{ id: 'a', player_id: 'x', player_name: 'LeBron James' }]).length, 0);
  // bônus complementares: mesma franquia (+1) e mesma coleção (+1), somados ao boost da dupla
  const base = ds[0].base_boost;
  assert.equal(ds[0].boost, base + (s.players[0].card.team_id && s.players[0].card.team_id === s.players[1].card.team_id ? 1 : 0), 'sem extra quando os times não batem');
  const kobeShaq = [{ id: 'k', player_id: 'pk', player_name: 'Kobe Bryant', team_id: 'lal', card_series: 'Lendas' },
    { id: 's', player_id: 'ps', player_name: "Shaquille O'Neal", team_id: 'lal', card_series: 'Lendas' }];
  const both = squadDuos(kobeShaq)[0];
  assert.deepEqual(both.extras.map((e) => e.kind), ['franchise', 'theme']);
  assert.equal(both.boost, base + 2);
  const onlyTeam = squadDuos([{ ...kobeShaq[0], card_series: null }, { ...kobeShaq[1], card_series: 'Outra' }])[0];
  assert.deepEqual([onlyTeam.extras.map((e) => e.kind), onlyTeam.boost], [['franchise'], base + 1]);
  const m = simulateMatch({ home: s, away: side(85, 'B'), rng: rngFrom('duo') });
  assert.deepEqual(m.duos.home.map((d) => d.a).sort(), ['Kobe Bryant', 'Stephen Curry']);
  assert.deepEqual(m.duos.away, []);
  // tela: nota original e com bônus por jogador, só nas notas da dupla, com teto de 99
  const kobe = m.duos.home.find((d) => d.a === 'Kobe Bryant');
  assert.deepEqual(kobe.players.map((p) => p.name), ['Kobe Bryant', "Shaquille O'Neal"]);
  for (const p of kobe.players) {
    assert.deepEqual(Object.keys(p.values).sort(), [...kobe.keys].sort());
    for (const [from, to] of Object.values(p.values)) assert.equal(to, Math.min(99, from + kobe.boost));
  }
  assert.ok(s.players.every((p) => p.card.overall === 85), 'o overall das cartas não muda');
});

test('Dynamic Duos: ganho medido em 1.000 jogos entre times iguais fica pequeno (não decide sozinho)', () => {
  let withDuo = 0;
  const N = 1000;
  for (let i = 0; i < N; i++) {
    const a = side(85, 'A'), b = side(85, 'B');
    a.players[0].card.player_name = 'Kobe Bryant'; a.players[0].card.player_id = 'k';
    a.players[4].card.player_name = "Shaquille O'Neal"; a.players[4].card.player_id = 's';
    a.players[2].card.player_name = 'Stephen Curry'; a.players[2].card.player_id = 'c';
    a.players[1].card.player_name = 'Klay Thompson'; a.players[1].card.player_id = 't';
    const m = simulateMatch({ home: i % 2 ? a : b, away: i % 2 ? b : a, rng: rngFrom(`bal${i}`) });
    if (m.winner === (i % 2 ? 'home' : 'away')) withDuo++;
  }
  const pct = (withDuo / N) * 100;
  // meta da proposta: +3 a +6 pontos percentuais sobre 50%; tolerância para a variação do sorteio
  assert.ok(pct > 50 && pct < 62, `time com 2 duplas venceu ${pct.toFixed(1)}%`);
});

test('preencher com as melhores remaneja para não deixar vaga vazia (SG na vaga de PG não rouba a vaga de SG)', async () => {
  const { sq, user, repos, db } = await bkWorld();
  db.run('DELETE FROM user_cards WHERE user_id = ?', [user.id]);
  // dois armadores: um só PG-ou-SG que é o melhor, outro só SG; o guloso pode pôr o SG-ou-PG na vaga errada
  const mk = (n, pos, alt, ovr) => {
    const p = repos.players.get(db.get("SELECT id FROM players WHERE sport = 'basketball' ORDER BY id LIMIT 1 OFFSET ?", [n]).id);
    const c = repos.cards.create({ sport: 'basketball', player_id: p.id, rarity_id: 'bk_t01_ouro', season_id: repos.catalog.currentSeason('basketball').id, overall: ovr, position: pos, alt_positions: alt, attributes: {}, rating_model: 't', origin: 'user' });
    return repos.collection.grant(user.id, c.id, { via: 'admin' });
  };
  mk(0, 'SG', ['PG'], 95); mk(1, 'SG', [], 80); mk(2, 'SF', [], 80); mk(3, 'PF', [], 80); mk(4, 'C', [], 80);
  const t = sq.squad.auto(user.id, 'basketball', 'quinteto');
  assert.equal(t.summary.filled, 5, 'as cinco vagas cheias');
});

test('lance a lance (quadra animada): pontos e placar batem com o resultado, quinteto, local do arremesso e rebote do lado certo', () => {
  for (const seed of ['p1', 'p2', 'p3']) {
    const m = simulateMatch({ home: side(86, 'A', 3), away: side(84, 'B', 3), rng: rngFrom(seed) });
    assert.ok(m.plays.length > 150, 'uma posse por ataque');
    assert.ok(m.plays[0].on?.h?.length === 5 && m.plays[0].on.a.length === 5, 'a 1ª posse traz os dois quintetos');
    const on = { h: new Set(), a: new Set() };
    const tot = { h: 0, a: 0 };
    let last = [0, 0], prevT = 0;
    for (const p of m.plays) {
      assert.ok(p.t0 <= p.t && p.t0 >= prevT - 1e-9, 'posses em ordem no tempo');
      prevT = p.t;
      if (p.on) { on.h = new Set(p.on.h.map((x) => x[0])); on.a = new Set(p.on.a.map((x) => x[0])); }
      const opp = p.s === 'h' ? 'a' : 'h';
      for (const x of p.a) {
        if (x.k === 'sh') {
          assert.ok(on[p.s].has(x.id), 'quem arremessa está em quadra e no ataque');
          const [d, ang] = x.loc;
          assert.ok(x.kind === 'three' ? d >= 0.25 : x.kind === 'mid' ? d >= 0.1 && d <= 0.2 : d < 0.07, `distância coerente com ${x.kind}`);
          assert.ok(Math.abs(ang) <= 85);
          if (x.ast) assert.ok(x.ast !== x.id && on[p.s].has(x.ast), 'assistência de um companheiro em quadra');
          if (x.res === 'blk') assert.ok(on[opp].has(x.by), 'toco de quem defende');
          if (x.res === 'made') { tot[p.s] += x.pts + (x.and1 ? 1 : 0); assert.deepEqual(x.sc, [tot.h, tot.a], 'placar no momento da cesta'); last = x.sc; }
        }
        if (x.k === 'ft') { tot[p.s] += x.got; if (x.got) { assert.deepEqual(x.sc, [tot.h, tot.a]); last = x.sc; } }
        if (x.k === 'rb') assert.ok(on[x.o ? p.s : opp].has(x.id), 'rebote ofensivo do ataque, defensivo da defesa');
        if (x.k === 'to' && x.by) assert.ok(on[opp].has(x.by), 'roubo de quem defende');
      }
    }
    assert.deepEqual([tot.h, tot.a], [m.score.home, m.score.away]);
    assert.deepEqual(last, [m.score.home, m.score.away]);
    assert.ok(JSON.stringify(m.plays).length < 120000, 'registro compacto');
  }
  assert.deepEqual(shotLoc('three', 'x'), shotLoc('three', 'x'), 'local determinístico');
});
