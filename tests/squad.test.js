// Fase 6: Draft de futebol e Squad Builder. Jogadores daqui são de demonstração (fonte 'demo').
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs } from './helpers.js';
import { squadCatalog, formationById, chemistry, teamRating, simulateMatch, fitsSlot } from '../server/squad/football.js';
import { squadServices } from '../server/squad/service.js';
import { packService, syncPackDefinitions, rngFrom } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'MD', 'ME', 'PD', 'PE', 'ATA'];

/** Banco com 14 cartas de demonstração por posição, overall de 72 a 98. */
async function fbWorld() {
  const ctx = await memoryDb();
  let n = 0;
  for (const pos of POS) {
    for (let i = 0; i < 14; i++) {
      const ovr = 72 + i * 2;
      const p = demoPlayer(ctx.repos, 'football', ++n, { primary_position: pos });
      demoCard(ctx.repos, 'football', p, { overall: ovr, position: pos, attributes: pos === 'GOL' ? goalkeeperAttrs(ovr) : footballAttrs(ovr) });
    }
  }
  syncPackDefinitions(ctx.db);
  const packs = packService(ctx.db, ctx.repos);
  const user = ctx.repos.users.create({ username: 'tecnico', pin: '1234', startingCoins: 20000 });
  return { ...ctx, packs, sq: squadServices(ctx.db, ctx.repos, packs), user };
}

const fake = (pos, extra = {}) => ({ id: `${pos}-${Math.random()}`, player_name: pos, overall: 80, position: pos, alt_positions: [], attributes: {}, team_id: 't1', league_id: 'l1', nation_id: 'n1', rarity_id: 'fb_ouro', ...extra });

test('catálogo: 8 formações com 11 posições e 1 goleiro; posições compatíveis', () => {
  const c = squadCatalog();
  assert.equal(c.formations.length, 8);
  for (const f of c.formations) {
    assert.equal(f.slots.length, 11);
    assert.equal(f.slots.filter(([p]) => p === 'GOL').length, 1);
  }
  assert.ok(fitsSlot(fake('LD'), 'LE'));
  assert.ok(fitsSlot(fake('ZAG'), 'LD'));
  assert.ok(!fitsSlot(fake('ATA'), 'GOL'));
  assert.ok(fitsSlot(fake('ZAG', { alt_positions: ['VOL'] }), 'VOL'));
});

test('química: mesmo clube/liga/nação dá 33; fora de posição dá 0 e não conta; ídolo sempre 3', () => {
  const f = formationById('4-3-3');
  const full = f.slots.map(([p]) => fake(p));
  assert.equal(chemistry(f, full).total, 33);
  // Todos de clubes, ligas e nações diferentes: ninguém liga com ninguém.
  const loose = f.slots.map(([p], i) => fake(p, { team_id: `t${i}`, league_id: `l${i}`, nation_id: `n${i}` }));
  assert.equal(chemistry(f, loose).total, 0);
  // Atacante no gol: 0 de química para ele.
  const wrong = [...full];
  wrong[0] = fake('ATA');
  const ch = chemistry(f, wrong);
  assert.equal(ch.per[0], 0);
  assert.equal(ch.in_position[0], false);
  // Regra de raridade: always_full dá 3 mesmo sem ligações.
  const icon = [...loose];
  icon[9] = fake('ATA', { team_id: null, league_id: null, nation_id: 'nx', rarity_id: 'icone' });
  const rules = (r) => (r === 'icone' ? { always_full: true } : {});
  assert.equal(chemistry(f, icon, rules).per[9], 3);
  // nation_bonus conta em dobro: 1 jogador com bônus + 1 da mesma nação já fecham 2 (nível 1 da nação é 2).
  const two = loose.map((c, i) => (i === 1 ? { ...c, nation_id: 'BR', rarity_id: 'heroi' } : i === 2 ? { ...c, nation_id: 'BR' } : c));
  const ch2 = chemistry(f, two, (r) => (r === 'heroi' ? { nation_bonus: 2 } : {}));
  assert.equal(ch2.per[2], 1);
});

test('overall do time: média + correção, arredondado para baixo', () => {
  assert.equal(teamRating(Array(11).fill({ overall: 85 })), 85);
  // 10 × 80 + 1 × 91: média 81; correção (10 + 0×10)/11 ≈ 0,9 → 81,9 → 81
  assert.equal(teamRating([...Array(10).fill({ overall: 80 }), { overall: 91 }]), 81);
  // 5 × 90 + 6 × 80: média 84,5; correção 5×5,5/11 = 2,5 → 87
  assert.equal(teamRating([...Array(5).fill({ overall: 90 }), ...Array(6).fill({ overall: 80 })]), 87);
  assert.equal(teamRating([]), 0);
});

function sideOf(ovr, name) {
  const f = formationById('4-4-2');
  return { name, formation: f.id, players: f.slots.map(([p], i) => ({ card: { ...fake(p), id: `${name}${i}`, overall: ovr, attributes: { shooting: ovr, passing: ovr } }, pos: p, chem: 3 })), bench: [] };
}

test('partida: mesma semente, mesmo resultado; time mais forte vence muito mais; mata-mata nunca empata', () => {
  const a = simulateMatch({ home: sideOf(88, 'A'), away: sideOf(80, 'B'), rng: rngFrom('x') });
  const b = simulateMatch({ home: sideOf(88, 'A'), away: sideOf(80, 'B'), rng: rngFrom('x') });
  assert.deepEqual(a, b);
  let strongWins = 0, weakWins = 0, goals = 0;
  for (let i = 0; i < 400; i++) {
    const m = simulateMatch({ home: sideOf(90, 'A'), away: sideOf(74, 'B'), rng: rngFrom(`s${i}`), knockout: true });
    assert.notEqual(m.winner, 'draw');
    if (m.winner === 'home') strongWins++; else weakWins++;
    goals += m.score.home + m.score.away;
    const goalEvents = m.events.filter((e) => e.type === 'goal');
    assert.equal(goalEvents.length, m.score.home + m.score.away);
    assert.ok(goalEvents.every((e) => e.minute >= 1 && e.minute <= 90));
  }
  assert.ok(strongWins > 330, `forte venceu ${strongWins}/400`);
  assert.ok(weakWins > 0, 'o mais fraco precisa ter alguma chance');
  assert.ok(goals / 400 > 2 && goals / 400 < 7, `média de gols ${goals / 400}`);
  // Times iguais: equilíbrio razoável.
  let h = 0;
  for (let i = 0; i < 400; i++) if (simulateMatch({ home: sideOf(82, 'A'), away: sideOf(82, 'B'), rng: rngFrom(`e${i}`), knockout: true }).winner === 'home') h++;
  assert.ok(h > 150 && h < 250, `mandante venceu ${h}/400 entre iguais`);
});

test('partida: reserva melhor entra no lugar do titular mais fraco da mesma posição', () => {
  const home = sideOf(75, 'A');
  home.bench = [{ ...fake('ATA'), id: 'banco1', player_name: 'Reserva', overall: 95, attributes: {} }];
  const m = simulateMatch({ home, away: sideOf(75, 'B'), rng: rngFrom('sub') });
  const sub = m.events.find((e) => e.type === 'sub');
  assert.ok(sub, 'houve substituição');
  assert.equal(sub.card_id, 'banco1');
  assert.ok(sub.minute >= 58 && sub.minute <= 75);
});

test('partida: cartões amarelo e vermelho com média realista; expulso sai e o time perde força', () => {
  let y = 0, r = 0, second = 0, games = 600, downWins = 0, downGames = 0;
  for (let i = 0; i < games; i++) {
    const m = simulateMatch({ home: sideOf(82, 'A'), away: sideOf(82, 'B'), rng: rngFrom(`c${i}`) });
    const ys = m.events.filter((e) => e.type === 'yellow'), rs = m.events.filter((e) => e.type === 'red');
    y += ys.length; r += rs.length; second += rs.filter((e) => /segundo amarelo/.test(e.text)).length;
    // quem levou vermelho não aparece depois em gol, assistência nem cartão
    for (const red of rs) {
      assert.ok(!m.events.some((e) => e.minute > red.minute && (e.card_id === red.card_id || e.assist_id === red.card_id)), 'expulso voltou a aparecer');
    }
    // dois amarelos do mesmo jogador viram vermelho
    const byPlayer = Object.groupBy(ys, (e) => e.card_id);
    assert.ok(Object.values(byPlayer).every((l) => l.length <= 1), 'segundo amarelo não pode virar só amarelo');
    const homeDown = rs.filter((e) => e.team === 'home').length, awayDown = rs.filter((e) => e.team === 'away').length;
    if (homeDown !== awayDown) { downGames++; if ((homeDown > awayDown ? 'away' : 'home') === m.winner) downWins++; }
  }
  const yPerTeam = y / games / 2;
  assert.ok(yPerTeam > 1.3 && yPerTeam < 2.1, `amarelos por time ${yPerTeam}`);
  assert.ok(r / games < 0.4 && r > 0, `vermelhos por jogo ${r / games}`);
  assert.ok(second > 0, 'segundo amarelo acontece');
  assert.ok(downGames > 10 && downWins / downGames > 0.4, `quem tem um a mais venceu ${downWins}/${downGames}`);
});

test('partida: cansaço faz o reserva um pouco pior entrar; lesionado sai (reserva entra ou o time fica com um a menos)', () => {
  const benchOf = (n, ovr) => ['ZAG', 'MC', 'ATA'].map((p, i) => ({ ...fake(p), id: `${n}b${i}`, player_name: `${n}B${i}`, overall: ovr, attributes: {} }));
  let subs = 0, inj = 0, injShort = 0;
  const N = 600;
  for (let i = 0; i < N; i++) {
    const home = sideOf(84, 'A'); home.bench = benchOf('A', 82); // 2 abaixo do titular: só entra por causa do cansaço
    const m = simulateMatch({ home, away: sideOf(84, 'B'), rng: rngFrom(`fad${i}`) });
    subs += m.events.filter((e) => e.type === 'sub' && e.team === 'home' && !/lesão/.test(e.text)).length;
    for (const e of m.events.filter((x) => x.type === 'injury')) {
      inj++;
      // o lesionado não aparece mais em gol, assistência ou cartão
      assert.ok(!m.events.some((x) => x.minute > e.minute && (x.card_id === e.card_id || x.assist_id === e.card_id)), 'lesionado voltou');
      if (e.team === 'away') injShort++; // o visitante não tem banco: fica com um a menos
    }
    assert.ok(m.events.filter((e) => e.type === 'sub' && e.team === 'home').length <= 3, 'no máximo 3 substituições');
  }
  assert.ok(subs / N > 1.5, `reservas cansaço ${subs / N}`);
  assert.ok(inj / N > 0.1 && inj / N < 0.5, `lesões por jogo ${inj / N}`);
  assert.ok(injShort > 0);
});

/** Monta o draft inteiro pegando sempre a primeira opção. */
function buildDraft(sq, uid, { bench = true, quick = false, kind = null, seed = 'draft-teste' } = {}) {
  let d = sq.draft.start(uid, 'football', { seed, quick, kind });
  d = sq.draft.chooseFormation(uid, d.id, d.formation_options[0].id);
  d = sq.draft.chooseCaptain(uid, d.id, d.captain_options[0]);
  const keys = [...d.slots.map((x, i) => (x ? null : `s${i}`)).filter(Boolean), ...(bench ? d.bench.map((_, i) => `b${i}`) : [])];
  for (const k of keys) {
    d = sq.draft.slotOptions(uid, d.id, k);
    d = sq.draft.pick(uid, d.id, k, d.options[k][0]);
  }
  return d;
}

test('draft: entrada, formação, capitão, opções gravadas, escolhas válidas e time sem jogador repetido', async () => {
  const { sq, user, repos } = await fbWorld();
  const cfg = squadCatalog().draft;
  let d = sq.draft.start(user.id, 'football', { seed: 's1' });
  assert.equal(d.coins, 20000 - cfg.entry_cost);
  assert.equal(d.formation_options.length, cfg.formation_choices);
  assert.throws(() => sq.draft.start(user.id, 'football'), /em andamento/);
  assert.throws(() => sq.draft.chooseFormation(user.id, d.id, 'nao-existe'), /opções/);
  d = sq.draft.chooseFormation(user.id, d.id, d.formation_options[0].id);
  assert.equal(d.captain_options.length, cfg.captain_choices);
  for (const id of d.captain_options) assert.ok(sq.load(id).overall >= cfg.captain_min_overall);
  assert.throws(() => sq.draft.slotOptions(user.id, d.id, 's1'), /montagem/); // capitão antes
  d = sq.draft.chooseCaptain(user.id, d.id, d.captain_options[0]);
  assert.equal(d.slots.filter(Boolean).length, 1);
  const f = formationById(d.formation.id);
  const empty = d.slots.findIndex((x) => !x);
  const key = `s${empty}`;
  const a = sq.draft.slotOptions(user.id, d.id, key);
  const b = sq.draft.slotOptions(user.id, d.id, key);
  assert.deepEqual(a.options[key], b.options[key], 'reabrir a posição não sorteia de novo');
  assert.equal(a.options[key].length, cfg.pick_choices);
  for (const id of a.options[key]) assert.ok(fitsSlot(sq.load(id), f.slots[empty][0]), 'opção compatível com a posição');
  const outside = d.captain_options.find((id) => !a.options[key].includes(id));
  assert.throws(() => sq.draft.pick(user.id, d.id, key, outside), /opções/);
  assert.throws(() => sq.draft.finish(user.id, d.id), /11 titulares/);
  assert.equal(repos.users.stats(user.id, 'football').drafts_started, 1);
});

test('draft: joga até perder ou ser campeão, paga recompensa uma vez e encerra', async () => {
  const { sq, user, repos, db } = await fbWorld();
  let d = buildDraft(sq, user.id);
  const players = [...d.slots, ...d.bench].map((id) => sq.load(id).player_id);
  assert.equal(new Set(players).size, players.length, 'sem jogador repetido');
  // Troca titular ↔ reserva e desfaz.
  const before = [...d.slots];
  d = sq.draft.swap(user.id, d.id, 's3', 'b0');
  d = sq.draft.swap(user.id, d.id, 's3', 'b0');
  assert.deepEqual(d.slots, before);
  d = sq.draft.finish(user.id, d.id);
  assert.equal(d.status, 'playing');
  assert.equal(d.summary.filled, 11);
  const coins0 = repos.users.progress(user.id, 'football').coins;
  let last;
  while (d.status === 'playing') {
    last = sq.draft.play(user.id, d.id);
    d = last.draft;
    assert.ok(last.match.events.length >= 2);
  }
  assert.equal(d.status, 'finished');
  const wins = d.rounds.filter((r) => r.won).length;
  assert.equal(d.rewards.wins, wins);
  const cfg = squadCatalog().draft;
  assert.equal(d.rewards.coins, cfg.rewards_by_wins[wins]);
  assert.equal(repos.users.progress(user.id, 'football').coins, coins0 + cfg.rewards_by_wins[wins]);
  if (wins === cfg.rounds.length) {
    assert.ok(d.rewards.pack?.user_pack_id, 'campeão ganha pacote');
    assert.equal(db.get('SELECT source, opened_at FROM user_packs WHERE id = ?', [d.rewards.pack.user_pack_id]).source, `draft:${d.id}`, 'fica em "Seus pacotes", fechado');
  }
  else assert.equal(d.rounds.at(-1).won, false, 'só termina antes da final se perder');
  assert.throws(() => sq.draft.play(user.id, d.id), /fase de jogos/);
  assert.equal(sq.draft.current(user.id, 'football'), null);
  assert.equal(sq.draft.history(user.id, 'football').length, 1);
  // As cartas do draft não entram na coleção.
  assert.equal(sq.squad.auto(user.id, 'football', '4-3-3').summary.filled, 0);
});

test('draft rápido: entrada grátis, uma partida, moedas pelo resultado e limite diário', async () => {
  const { sq, user, repos } = await fbWorld();
  const q = squadCatalog().quick_draft;
  const coins0 = repos.users.progress(user.id, 'football').coins;
  let d = buildDraft(sq, user.id, { quick: true, seed: 'rapido-1' });
  assert.equal(d.kind, 'rapido');
  assert.equal(repos.users.progress(user.id, 'football').coins, coins0, 'não cobra entrada');
  d = sq.draft.finish(user.id, d.id);
  assert.equal(d.next_round.name, q.round.name);
  const r = sq.draft.play(user.id, d.id);
  assert.equal(r.draft.status, 'finished', 'uma partida e acabou');
  assert.equal(r.draft.rounds.length, 1);
  const won = r.draft.rounds[0].won;
  assert.equal(r.draft.rewards.coins, q.rewards[won ? 'win' : 'loss']);
  assert.equal(repos.users.progress(user.id, 'football').coins, coins0 + r.draft.rewards.coins);
  assert.equal(r.draft.rewards.pack, null);
  assert.equal(sq.draft.current(user.id, 'football'), null, 'reseta: já dá para montar outro');
  // depois do limite do dia, joga sem ganhar moedas
  repos.users.incrementStat(user.id, 'football', 'quick_draft_today', q.rewarded_per_day);
  let d2 = sq.draft.finish(user.id, buildDraft(sq, user.id, { quick: true, seed: 'rapido-2' }).id);
  const r2 = sq.draft.play(user.id, d2.id);
  assert.equal(r2.draft.rewards.coins, 0);
  assert.equal(r2.draft.rewards.limit_reached, true);
});

test('draft: mesma semente no mesmo banco dá as mesmas opções e os mesmos jogos', async () => {
  const { sq, user } = await fbWorld();
  const run = () => {
    const d = sq.draft.finish(user.id, buildDraft(sq, user.id).id);
    const m = sq.draft.play(user.id, d.id);
    if (m.draft.status === 'playing') sq.draft.abandon(user.id, d.id);
    return { slots: d.slots, score: m.match.score, away: m.match.away.players.map((p) => p.card_id) };
  };
  assert.deepEqual(run(), run());
});

test('draft: o pacote do campeão vai para "Seus pacotes" (fechado), não abre na hora', async () => {
  const { sq, user, db, packs } = await fbWorld();
  const d = sq.draft.finish(user.id, buildDraft(sq, user.id).id);
  sq.draft.play(user.id, d.id);
  // força a campanha perfeita: todas as rodadas como vitória e o draft ainda em fase de jogos
  const row = db.get('SELECT state_json FROM drafts WHERE id = ?', [d.id]);
  const st = JSON.parse(row.state_json);
  const total = squadCatalog().draft.rounds.length;
  st.rounds = Array.from({ length: total }, (_, i) => ({ ...(st.rounds[0] ?? {}), round: i, won: true }));
  db.run("UPDATE drafts SET state_json = ?, status = 'playing' WHERE id = ?", [JSON.stringify(st), d.id]);
  const openingsBefore = db.get('SELECT COUNT(*) AS n FROM pack_openings').n;
  const out = sq.draft.abandon(user.id, d.id); // em fase de jogos, desistir paga o que já ganhou
  assert.equal(out.rewards.champion, true);
  const mine = packs.ownedPacks(user.id, 'football');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, out.rewards.pack.user_pack_id);
  assert.equal(mine[0].source, `draft:${d.id}`);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM pack_openings').n, openingsBefore, 'nada foi aberto sozinho');
});

test('draft: abandonar na montagem não devolve a entrada; sem moedas não começa', async () => {
  const { sq, user, repos } = await fbWorld();
  const d = sq.draft.start(user.id, 'football');
  const out = sq.draft.abandon(user.id, d.id);
  assert.equal(out.status, 'abandoned');
  assert.equal(repos.users.progress(user.id, 'football').coins, 20000 - squadCatalog().draft.entry_cost);
  repos.users.addCoins(user.id, 'football', -repos.users.progress(user.id, 'football').coins);
  assert.throws(() => sq.draft.start(user.id, 'football'), /insuficientes/);
});

test('squad builder: só cartas da coleção, sem jogador repetido; preencher automático; amistoso com limite diário', async () => {
  const { sq, user, repos, db } = await fbWorld();
  const cards = db.all("SELECT id FROM cards WHERE sport = 'football' ORDER BY overall DESC").map((r) => r.id);
  const ucs = cards.slice(0, 60).map((id) => repos.collection.grant(user.id, id, { via: 'admin' }).id);
  const other = repos.users.create({ username: 'outro', pin: '1234' });
  const foreign = repos.collection.grant(other.id, cards[0], { via: 'admin' }).id;
  assert.throws(() => sq.squad.save(user.id, 'football', { formation: '4-3-3', slots: [foreign, ...Array(10).fill(null)] }), /coleção/);
  const dupCopy = repos.collection.grant(user.id, cards[0], { via: 'admin' }).id;
  assert.throws(() => sq.squad.save(user.id, 'football', { formation: '4-3-3', slots: [ucs[0], dupCopy, ...Array(9).fill(null)] }), /duas vezes/);
  assert.throws(() => sq.squad.save(user.id, 'football', { formation: 'x', slots: Array(11).fill(null) }), /Formação/);
  const auto = sq.squad.auto(user.id, 'football', '4-3-3');
  assert.equal(auto.summary.filled, 11);
  assert.ok(auto.summary.in_position.every(Boolean), 'preenchimento automático respeita as posições');
  assert.ok(auto.bench.filter(Boolean).length > 0);
  // banco cobre goleiro, defesa, meio e ataque (Etapa 6, parte 30)
  assert.deepEqual(auto.bench_missing, []);
  const benchPos = auto.bench.filter(Boolean).map((u) => sq.load(auto.card_of[u]).position);
  assert.ok(benchPos.includes('GOL'), `reserva de goleiro: ${benchPos}`);
  const atk = ucs.filter((u) => !auto.slots.includes(u) && ['ATA', 'PD', 'PE'].includes(sq.load(db.get('SELECT card_id FROM user_cards WHERE id = ?', [u]).card_id).position)).slice(0, 2);
  const onlyAtk = sq.squad.save(user.id, 'football', { formation: '4-3-3', slots: auto.slots, bench: atk });
  assert.ok(onlyAtk.bench_missing.includes('Goleiro') && !onlyAtk.bench_missing.includes('Ataque'), onlyAtk.bench_missing.join(','));
  assert.deepEqual(sq.squad.save(user.id, 'football', { formation: '4-3-3', slots: auto.slots, bench: [] }).bench_missing, [], 'banco vazio não avisa');
  const f = formationById('4-3-3');
  auto.slots.forEach((u, i) => assert.ok(fitsSlot(sq.load(auto.card_of[u]), f.slots[i][0])));
  // Carta vendida sai do time.
  db.run('DELETE FROM user_cards WHERE id = ?', [auto.slots[0]]);
  assert.equal(sq.squad.get(user.id, 'football').summary.filled, 10);
  assert.throws(() => sq.squad.friendly(user.id, 'football', 'facil'), /11 titulares/);
  sq.squad.auto(user.id, 'football', '4-3-3');
  assert.throws(() => sq.squad.friendly(user.id, 'football', 'nada'), /Dificuldade/);
  const cfg = squadCatalog().friendly;
  let paid = 0;
  for (let i = 0; i < cfg.rewarded_per_day + 2; i++) {
    const r = sq.squad.friendly(user.id, 'football', 'facil', { seed: `f${i}` });
    if (r.match.reward.coins > 0) paid++;
    if (i >= cfg.rewarded_per_day) assert.equal(r.match.reward.coins, 0, 'depois do limite, sem moedas');
  }
  assert.equal(paid, cfg.rewarded_per_day);
  assert.equal(sq.squad.get(user.id, 'football').friendly.rewarded_left, 0);
});

test('HTTP: draft e time pelo servidor; basquete ainda não tem draft; partida de outro jogador é negada', async () => {
  const ctx = await fbWorld();
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const call = async (method, url, body, token) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    const t1 = (await call('POST', '/profiles', { username: 'ana', pin: '1234' })).body.token;
    const t2 = (await call('POST', '/profiles', { username: 'bia', pin: '1234' })).body.token;
    assert.equal((await call('GET', '/football/draft')).status, 401);
    
    const g = await call('GET', '/football/draft', null, t1);
    assert.equal(g.body.current, null);
    assert.equal(g.body.config.rounds.length, 4);
    let d = (await call('POST', '/football/draft', {}, t1)).body;
    assert.ok(d.id && d.formation_options.length);
    d = (await call('POST', `/drafts/${d.id}/formation`, { formation: d.formation_options[0].id }, t1)).body;
    assert.ok(d.cards[d.captain_options[0]].player_name, 'cartas completas junto');
    assert.equal((await call('GET', `/drafts/${d.id}`, null, t2)).status, 404, 'draft de outro jogador');
    d = (await call('POST', `/drafts/${d.id}/captain`, { card_id: d.captain_options[0] }, t1)).body;
    const k = `s${d.slots.findIndex((x) => !x)}`;
    d = (await call('POST', `/drafts/${d.id}/options`, { slot: k }, t1)).body;
    assert.equal((await call('POST', `/drafts/${d.id}/pick`, { slot: k, card_id: 'falsa' }, t1)).status, 400);
    assert.equal((await call('POST', `/drafts/${d.id}/options`, { slot: 'z9' }, t1)).status, 400);
    // Joga uma partida pelo time da coleção e confere que a outra pessoa não vê.
    const ids = ctx.db.all("SELECT id FROM cards WHERE sport = 'football' ORDER BY overall DESC LIMIT 40").map((r) => r.id);
    const ana = ctx.repos.users.getByUsername('ana');
    for (const id of ids) ctx.repos.collection.grant(ana.id, id, { via: 'admin' });
    const sq = (await call('POST', '/football/squad/auto', { formation: '4-4-2' }, t1)).body;
    assert.equal(sq.summary.filled, 11);
    assert.ok(sq.cards[sq.card_of[sq.slots[0]]]);
    const m = await call('POST', '/football/squad/match', { difficulty: 'medio' }, t1);
    assert.equal(m.status, 200);
    assert.ok(m.body.match.cards[m.body.match.home.players[0].card_id]);
    assert.equal((await call('GET', `/matches/${m.body.match.id}`, null, t1)).status, 200);
    assert.equal((await call('GET', `/matches/${m.body.match.id}`, null, t2)).status, 404);
  } finally {
    server.close();
  }
});

test('liga: temporada completa com tabela, playoffs, moedas por jogo, prêmio e acesso/rebaixamento', async () => {
  const { sq, user, repos, db } = await fbWorld();
  assert.throws(() => sq.league.start(user.id, 'football'), /titulares/);
  const cards = db.all("SELECT id FROM cards WHERE sport = 'football' ORDER BY overall DESC").map((r) => r.id);
  for (const id of cards.slice(0, 40)) repos.collection.grant(user.id, id, { via: 'admin' });
  sq.squad.auto(user.id, 'football', '4-3-3');
  const coins0 = repos.users.progress(user.id, 'football').coins;
  let l = sq.league.start(user.id, 'football', { seed: 'liga-1' });
  assert.equal(l.clubs.length, 8);
  assert.equal(new Set(l.clubs.map((c) => c.name)).size, 8, 'clubes com nomes diferentes');
  assert.equal(l.rounds, 7);
  assert.throws(() => sq.league.start(user.id, 'football'), /andamento/);
  let matchCoins = 0, games = 0;
  while (l.status === 'playing') {
    const r = sq.league.play(user.id, l.id);
    l = r.league;
    if (r.match) { games++; matchCoins += r.match.reward.coins; }
    assert.ok(games <= 9);
  }
  assert.equal(l.status, 'finished');
  assert.ok(games >= 7, 'joga as 7 rodadas');
  const total = l.table.reduce((n, t) => n + t.p, 0);
  assert.equal(total, 8 * 7, 'todos jogam 7 vezes');
  assert.equal(l.table.reduce((n, t) => n + t.gf, 0), l.table.reduce((n, t) => n + t.ga, 0));
  assert.equal(l.coins_earned, matchCoins);
  assert.equal(repos.users.progress(user.id, 'football').coins, coins0 + matchCoins + l.rewards.coins);
  const rank = l.table.find((t) => t.you).pos;
  assert.equal(l.rewards.table_rank, rank);
  assert.equal(l.rewards.move, rank <= 2 ? 1 : rank >= 7 ? 0 : 0, 'na terceira divisão não cai mais');
  assert.equal(sq.league.config('football', user.id).division, l.rewards.move === 1 ? 1 : 0);
  if (l.rewards.position === 1) assert.ok(l.rewards.pack?.user_pack_id, 'campeão ganha pacote');
  assert.equal(sq.league.current(user.id, 'football'), null);
  assert.equal(sq.league.history(user.id, 'football').length, 1);
  // a próxima temporada começa na divisão nova
  const l2 = sq.league.start(user.id, 'football', { seed: 'liga-2' });
  assert.equal(l2.season, 2);
  assert.equal(l2.division, l.rewards.move === 1 ? 1 : 0);
  assert.equal(sq.league.abandon(user.id, l2.id).status, 'abandoned');
});

test('draft league: monta no draft, joga a liga inteira com esse time, divisão fixa e sem mexer na franquia', async () => {
  const { sq, user, repos } = await fbWorld();
  const coins0 = repos.users.progress(user.id, 'football').coins;
  let d = buildDraft(sq, user.id, { kind: 'liga', seed: 'dl-1' });
  assert.equal(d.kind, 'liga');
  const dl = squadCatalog().league.draft_league;
  assert.equal(repos.users.progress(user.id, 'football').coins, coins0 - dl.entry_cost, 'cobra a entrada da Draft League');
  assert.throws(() => sq.league.start(user.id, 'football', { draftId: d.id }), /montar o time/);
  d = sq.draft.finish(user.id, d.id);
  assert.throws(() => sq.draft.play(user.id, d.id), /Draft League/);
  let l = sq.league.start(user.id, 'football', { draftId: d.id, seed: 'dl-liga' });
  assert.equal(l.kind, 'draft');
  assert.equal(l.division, squadCatalog().league.draft_league.division);
  assert.equal(sq.draft.current(user.id, 'football'), null, 'o draft sai de "em andamento"');
  assert.equal(sq.league.current(user.id, 'football'), null, 'não ocupa a vaga da franquia');
  assert.throws(() => sq.league.start(user.id, 'football', { draftId: d.id }), /andamento|virou/);
  while (l.status === 'playing') l = sq.league.play(user.id, l.id).league;
  assert.equal(l.rewards.move, 0, 'sem acesso nem rebaixamento');
  assert.equal(sq.league.config('football', user.id).division, 0, 'divisão da franquia não muda');
  assert.ok(repos.users.progress(user.id, 'football').coins > coins0 - dl.entry_cost, 'jogos e prêmio pagam algo');
});

test('futebol, campo animado: lance a lance com os gols do placar, chances coerentes com quem está em campo, sem mudar o resultado', () => {
  for (const seed of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
    const teams = () => {
      const home = sideOf(84, 'H'), away = sideOf(82, 'A');
      home.bench = [{ ...fake('ATA'), id: 'Hb0', overall: 86, attributes: { shooting: 86, passing: 80 } }, { ...fake('MC'), id: 'Hb1', overall: 85, attributes: { shooting: 80, passing: 85 } }];
      return { home, away };
    };
    const m = simulateMatch({ ...teams(), rng: rngFrom(seed), knockout: true });
    assert.deepEqual(simulateMatch({ ...teams(), rng: rngFrom(seed), knockout: true }), m, 'mesma partida, mesmo lance a lance');
    const g = { h: 0, a: 0 };
    const on = { h: new Map(m.start.h), a: new Map(m.start.a) };
    assert.equal(on.h.size, 11);
    let lastM = 0;
    for (const p of m.plays.filter((x) => x.k !== 'pen')) {
      assert.ok(p.m >= lastM && p.m >= 1 && p.m <= 90, 'em ordem, dentro dos 90 minutos');
      lastM = p.m;
      if (p.k === 'goal') { g[p.s]++; assert.deepEqual(p.sc, [g.h, g.a], 'placar no momento do gol'); }
      if (p.k === 'chance' || p.k === 'goal') {
        assert.ok(on[p.s].has(p.id), `${p.k} de quem está em campo`);
        if (p.k === 'chance') assert.notEqual(on[p.s].get(p.id), 'GOL', 'goleiro não finaliza');
        if (p.k === 'chance' && p.ast) assert.ok(on[p.s].has(p.ast) && p.ast !== p.id);
        if (p.gk) assert.equal(on[p.s === 'h' ? 'a' : 'h'].get(p.gk), 'GOL', 'defesa do goleiro adversário');
        assert.ok(['defesa', 'fora', 'bloqueio', undefined].includes(p.res));
      }
      if (p.k === 'sub') { assert.ok(on[p.s].has(p.out)); on[p.s].set(p.id, on[p.s].get(p.out)); on[p.s].delete(p.out); }
      if (p.k === 'red') { assert.ok(on[p.s].has(p.id)); on[p.s].delete(p.id); }
    }
    assert.deepEqual([g.h, g.a], [m.score.home, m.score.away]);
    const st = m.chances;
    for (const i of [0, 1]) {
      assert.ok(st.on_target[i] >= [m.score.home, m.score.away][i], 'no alvo inclui os gols');
      assert.equal(st.on_target[i], [m.score.home, m.score.away][i] + st.saves[1 - i], 'no alvo = gols + defesas do outro goleiro');
      assert.ok(st.shots[i] >= st.on_target[i]);
    }
    if (m.penalties) assert.equal(m.plays.filter((x) => x.k === 'pen').length, m.penalties.kicks.length, 'cada cobrança de pênalti no lance a lance');
  }
});
