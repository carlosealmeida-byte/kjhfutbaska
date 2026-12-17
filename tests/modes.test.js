// Fase 8: Fatal, Desafios e pacotes de recompensa. Jogadores daqui são de demonstração (fonte 'demo').
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs, basketballAttrs } from './helpers.js';
import { squadServices } from '../server/squad/service.js';
import { packService, syncPackDefinitions, rngFrom } from '../server/packs/engine.js';
import { fatalService, categoryValue, categoriesOf, aiMove, roundWinner, duelResult } from '../server/game/fatal.js';
import { challengeService, syncChallenges, evaluate } from '../server/game/challenges.js';
import { createServer } from '../server/index.js';

const FB_POS = ['GOL', 'ZAG', 'LD', 'VOL', 'MC', 'PD', 'ATA'];

/** Banco de demonstração: 3 times (2 ligas / 2 conferências), 3 nações; overall de 64 a 98. */
async function world(sport = 'football') {
  const ctx = await memoryDb();
  const { repos } = ctx;
  for (const [id, name] of [['n_a', 'Nação A'], ['n_b', 'Nação B'], ['n_c', 'Nação C']]) repos.players.upsertNation({ id, name });
  if (sport === 'football') {
    repos.players.upsertLeague({ id: 'lg1', sport, name: 'Liga 1' });
    repos.players.upsertLeague({ id: 'lg2', sport, name: 'Liga 2' });
  }
  const teams = [['tm1', 'lg1', 'Oeste'], ['tm2', 'lg1', 'Oeste'], ['tm3', 'lg2', 'Leste']];
  for (const [id, lg, conf] of teams) repos.players.upsertTeam({ id, sport, name: `Time ${id}`, league_id: sport === 'football' ? lg : null, conference: sport === 'basketball' ? conf : null });
  const positions = sport === 'football' ? FB_POS : ['PG', 'SG', 'SF', 'PF', 'C'];
  let n = 0;
  for (const pos of positions) {
    for (let i = 0; i < 18; i++) {
      const ovr = 64 + i * 2;
      const t = teams[n % 3];
      const p = demoPlayer(repos, sport, ++n, { primary_position: pos });
      const attrs = sport === 'basketball' ? basketballAttrs(ovr) : pos === 'GOL' ? goalkeeperAttrs(ovr) : { ...footballAttrs(ovr), pace: Math.min(99, ovr + (i % 3) * 4) };
      demoCard(repos, sport, p, { overall: ovr, position: pos, attributes: attrs, team_id: t[0], league_id: sport === 'football' ? t[1] : null, nation_id: ['n_a', 'n_b', 'n_c'][n % 3] });
    }
  }
  syncPackDefinitions(ctx.db);
  syncChallenges(ctx.db);
  const packs = packService(ctx.db, repos);
  const squads = squadServices(ctx.db, repos, packs);
  const user = repos.users.create({ username: 'jogador', pin: '1234', startingCoins: 5000 });
  return { ...ctx, packs, squads, fatal: fatalService(ctx.db, repos, squads), ch: challengeService(ctx.db, repos, packs, squads), user };
}

/** Dá ao usuário as cartas com overall entre lo e hi. Devolve user_card_ids. */
function give(w, sport, lo, hi, { positionNot = null } = {}) {
  return w.db.all(`SELECT id FROM cards WHERE sport = ? AND overall BETWEEN ? AND ? ${positionNot ? 'AND position <> ?' : ''} ORDER BY overall DESC, id`,
    [sport, lo, hi, ...(positionNot ? [positionNot] : [])])
    .map((r) => w.repos.collection.grant(w.user.id, r.id, { via: 'admin' }).id);
}
const coins = (w, sport = 'football') => w.repos.users.progress(w.user.id, sport).coins;

// ------------------------------------------------------------------ Fatal
test('fatal: categorias vêm dos atributos da carta (basquete: médias), e não de estatísticas', () => {
  const card = { overall: 88, attributes: { ...basketballAttrs(70), steal: 91, three_point: 80, close_shot: 60, driving_layup: 70, mid_range: 90, free_throw: 100 } };
  const cat = (k) => categoriesOf('basketball').find((c) => c.key === k);
  assert.equal(categoryValue(card, cat('overall')), 88);
  assert.equal(categoryValue(card, cat('steals')), 91);
  assert.equal(categoryValue(card, cat('points')), Math.round((60 + 70 + 90 + 80 + 100) / 5));
  assert.deepEqual(categoriesOf('basketball').map((c) => c.short), ['GER', 'PTS', 'REB', 'AST', 'ROU', 'TOC', '3PT']);
  assert.equal(roundWinner(80, 79), 'player');
  assert.equal(roundWinner(79, 80), 'ai');
  assert.equal(roundWinner(80, 80), 'draw');
});

test('fatal do basquete: empate na categoria vai para o maior overall; overall igual não conta; futebol sem desempate', () => {
  const bk = (k) => categoriesOf('basketball').find((c) => c.key === k);
  const a = { overall: 90, attributes: { ...basketballAttrs(70), steal: 85 } };
  const b = { overall: 86, attributes: { ...basketballAttrs(70), steal: 85 } };
  assert.deepEqual(duelResult('basketball', bk('steals'), [a, b]), { values: [85, 85], winner: 0, tiebreak: 'overall' });
  assert.deepEqual(duelResult('basketball', bk('steals'), [b, a]), { values: [85, 85], winner: 1, tiebreak: 'overall' });
  assert.deepEqual(duelResult('basketball', bk('steals'), [a, { ...a }]), { values: [85, 85], winner: null, tiebreak: 'overall' }, 'overall igual: a rodada não conta');
  assert.equal(duelResult('basketball', bk('overall'), [a, { ...a }]).tiebreak, null, 'na categoria Overall não há desempate');
  assert.equal(duelResult('basketball', bk('steals'), [{ ...a, attributes: { ...a.attributes, steal: 99 } }, b]).winner, 0, 'sem empate, vale a categoria');
  const fb = categoriesOf('football').find((c) => c.from);
  const fa = { overall: 90, attributes: footballAttrs(80) }, fbb = { overall: 70, attributes: footballAttrs(80) };
  assert.deepEqual(duelResult('football', fb, [fa, fbb]).winner, null, 'futebol continua com empate');
});

test('fatal: IA gananciosa escolhe o maior valor; respondendo, joga a melhor carta da categoria', () => {
  const hand = [
    { id: 'a', overall: 80, attributes: footballAttrs(70) },
    { id: 'b', overall: 75, attributes: { ...footballAttrs(60), pace: 97 } },
  ];
  const m = aiMove({ rng: rngFrom('x'), strategy: 'greedy', hand, sport: 'football' });
  assert.deepEqual([m.card.id, m.category], ['b', 'pace']);
  assert.equal(aiMove({ rng: rngFrom('x'), strategy: 'greedy', hand, sport: 'football', category: 'overall' }).card.id, 'a');
});

test('fatal: partida completa, mão da IA escondida, rodadas alternadas, moedas e histórico', async () => {
  const w = await world();
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'medio' }), /7 jogadores diferentes/);
  give(w, 'football', 80, 90, { positionNot: 'GOL' });
  give(w, 'football', 96, 98); // inclui goleiros 96/98, que não podem entrar
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'impossivel' }), /Dificuldade/);
  const before = coins(w);
  let g = w.fatal.start(w.user.id, 'football', { difficulty: 'medio', seed: 'semente-1' });
  assert.equal(g.deck.length, 7);
  assert.ok(g.deck.every((id) => w.squads.load(id).position !== 'GOL'), 'sem goleiros');
  assert.equal(new Set(g.deck.map((id) => w.squads.load(id).player_id)).size, 7);
  assert.equal(g.ai_left, 7);
  assert.equal(g.seed, null, 'semente só é revelada no fim');
  assert.ok(!JSON.stringify(g).includes('ai_hand') && !JSON.stringify(g).includes('ai_deck'), 'a mão da IA não vai para o cliente');
  assert.ok(Math.abs(g.ai_avg - g.player_avg) <= 3);
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'medio' }), /em andamento/);
  assert.throws(() => w.fatal.play(w.user.id, g.id, { card_id: g.hand[0], category: 'xx' }), /categoria/);
  assert.throws(() => w.fatal.play(w.user.id, g.id, { card_id: 'nao-tenho', category: 'pace' }), /mão/);
  for (let r = 0; r < 7; r++) {
    const turn = g.turn;
    assert.equal(turn, r % 2 ? 'ai' : 'player');
    if (turn === 'ai') assert.ok(g.pending?.category, 'a IA anuncia a categoria antes');
    else assert.equal(g.pending, null);
    const card = g.hand[0];
    g = w.fatal.play(w.user.id, g.id, { card_id: card, category: turn === 'player' ? 'pace' : 'ignorada' }).game;
    const last = g.rounds.at(-1);
    assert.equal(last.player_card, card);
    assert.equal(last.player_value, categoryValue(w.squads.load(card), categoriesOf('football').find((c) => c.key === last.category)));
    assert.equal(last.winner, roundWinner(last.player_value, last.ai_value));
    assert.ok(g.cards === undefined || g.cards[last.ai_card]);
    assert.ok(g.card_ids.includes(last.ai_card), 'carta da IA revelada depois de jogada');
  }
  assert.equal(g.status, 'finished');
  assert.equal(g.score.player + g.score.ai + g.score.draw, 7);
  assert.equal(g.seed, 'semente-1');
  const diff = w.fatal.config('football').difficulties.find((d) => d.id === 'medio');
  const expected = diff[g.result] + (g.reward.perfect ? w.fatal.config('football').perfect_bonus : 0);
  assert.equal(g.reward.coins, expected);
  assert.equal(coins(w), before + expected);
  assert.equal(new Set(g.rounds.map((r) => r.ai_card)).size, 7, 'cada carta da IA é usada uma vez');
  assert.throws(() => w.fatal.play(w.user.id, g.id, { card_id: g.deck[0], category: 'pace' }), /terminou/);
  assert.equal(w.fatal.history(w.user.id, 'football')[0].id, g.id);
  assert.equal(w.db.get("SELECT COUNT(*) AS n FROM matches WHERE mode = 'fatal'").n, 1);
  // Mesma semente, mesmas jogadas → mesmo resultado (outro usuário, mesmo banco).
  const other = w.repos.users.create({ username: 'outro', pin: '1234', startingCoins: 0 });
  const ucs = g.deck.map((id) => w.repos.collection.grant(other.id, id, { via: 'admin' }).id);
  let h = w.fatal.start(other.id, 'football', { difficulty: 'medio', seed: 'semente-1', user_card_ids: ucs });
  for (let r = 0; r < 7; r++) h = w.fatal.play(other.id, h.id, { card_id: g.rounds[r].player_card, category: g.rounds[r].category }).game;
  assert.deepEqual(h.rounds.map((r) => [r.ai_card, r.winner]), g.rounds.map((r) => [r.ai_card, r.winner]));
  assert.throws(() => w.fatal.get(other.id, g.id), /não encontrada/, 'partida de outro jogador');
});

test('fatal: baralho escolhido é validado; desistir conta derrota sem moedas; limite diário de prêmios', async () => {
  const w = await world();
  give(w, 'football', 64, 98);
  const gk = w.db.get("SELECT uc.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.position = 'GOL'", [w.user.id]).id;
  const deck = w.fatal.suggestDeck(w.user.id, 'football');
  assert.equal(deck.length, 7);
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: deck.slice(0, 5) }), /Escolha 7/);
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: [...deck.slice(0, 6), gk] }), /goleiros/);
  assert.throws(() => w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: [...deck.slice(0, 6), 'uc_falsa'] }), /coleção/);
  const before = coins(w);
  const g = w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: deck });
  const ab = w.fatal.abandon(w.user.id, g.id);
  assert.equal(ab.status, 'abandoned');
  assert.equal(coins(w), before);
  assert.equal(w.repos.users.stats(w.user.id, 'football').fatal_losses, 1);
  const limit = w.fatal.config('football').rewarded_per_day;
  for (let i = 0; i < limit + 1; i++) {
    let x = w.fatal.start(w.user.id, 'football', { difficulty: 'facil', seed: `d${i}` });
    while (x.status === 'playing') x = w.fatal.play(w.user.id, x.id, { card_id: x.hand[0], category: 'overall' }).game;
    if (i === limit) assert.equal(x.reward.coins, 0);
    else assert.ok(x.reward.coins > 0);
  }
  assert.equal(w.fatal.rewardedLeft(w.user.id, 'football'), 0);
});

test('fatal: a tela sugere o último baralho usado enquanto todas as cartas continuam na coleção', async () => {
  const w = await world();
  const all = give(w, 'football', 64, 98, { positionNot: 'GOL' });
  const first = w.fatal.deckFor(w.user.id, 'football');
  assert.equal(first.from, 'auto', 'sem partida: sugestão automática');
  // baralho escolhido à mão (não é o automático, que pega as melhores)
  const mine = w.fatal.suggestDeck(w.user.id, 'football').slice(0, 6);
  const used = new Set(mine.map((u) => w.db.get('SELECT c.player_id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.id = ?', [u]).player_id));
  const extra = all.reverse().find((u) => !used.has(w.db.get('SELECT c.player_id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.id = ?', [u]).player_id));
  const deck = [...mine, extra];
  const g = w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: deck });
  w.fatal.abandon(w.user.id, g.id);
  assert.deepEqual(w.fatal.deckFor(w.user.id, 'football'), { ids: deck, from: 'last' });
  // vendeu uma carta do baralho: volta para a sugestão
  w.db.run('DELETE FROM user_cards WHERE id = ?', [extra]);
  assert.equal(w.fatal.deckFor(w.user.id, 'football').from, 'auto');
  assert.equal(w.fatal.lastDeck(w.user.id, 'football'), null);
});

test('fatal: basquete usa as categorias próprias; a carteira é a mesma nos dois esportes', async () => {
  const w = await world('basketball');
  give(w, 'basketball', 80, 98);
  let g = w.fatal.start(w.user.id, 'basketball', { difficulty: 'dificil', seed: 'bk' });
  assert.deepEqual(g.categories.map((c) => c.key), ['overall', 'points', 'rebounds', 'assists', 'steals', 'blocks', 'three']);
  while (g.status === 'playing') g = w.fatal.play(w.user.id, g.id, { card_id: g.hand[0], category: 'blocks' }).game;
  assert.equal(g.rounds.length, 7);
  assert.equal(coins(w, 'football'), coins(w, 'basketball'), 'carteira única (RC)');
});

// ------------------------------------------------------------------ Desafios
test('desafios: avaliação dos requisitos (clube, liga, nação, overall, temporada, atributo)', () => {
  const c = (o) => ({ overall: 80, team_id: 't1', league_id: 'l1', nation_id: 'n1', season_id: 's1', attributes: { pace: 90 }, ...o });
  const cards = [c({}), c({ team_id: 't2', nation_id: 'n2' }), c({ team_id: 't3', league_id: 'l2', overall: 70, attributes: { pace: 70 } })];
  const ev = (req) => Object.fromEntries(evaluate('football', req, cards, { currentSeason: 's1' }).map((x) => [x.key, x.ok]));
  assert.deepEqual(ev({ cards: 3, same_league_min: 2, distinct_teams_min: 3, max_overall: 80 }), { cards: true, same_league_min: true, distinct_teams_min: true, max_overall: true });
  assert.deepEqual(ev({ cards: 4, same_league_min: 3, same_nation_min: 3, min_overall: 75 }), { cards: false, same_league_min: false, same_nation_min: false, min_overall: false });
  assert.deepEqual(ev({ attribute_min: { key: 'pace', value: 85, count: 2 }, current_season_min: 3, min_rating: 76 }), { attribute_min: true, current_season_min: true, min_rating: true });
  const lbl = evaluate('basketball', { same_team_min: 2, same_league_min: 3 }, []).map((x) => x.label).join(' | ');
  assert.match(lbl, /franquia/);
  assert.match(lbl, /conferência/);
});

test('desafios: entrega atômica tira as cartas, paga moedas/pacote e não repete', async () => {
  const w = await world();
  const ucs = give(w, 'football', 64, 76);
  const list = w.ch.list(w.user.id, 'football');
  assert.ok(list.length >= 8);
  assert.ok(list.find((x) => x.id === 'fb_ch_mesmo_clube').rewards.pack_name);
  const before = coins(w);
  const total = () => w.db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [w.user.id]).n;
  const n0 = total();
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', ucs.slice(0, 2)), /Exatamente 3/);
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', [ucs[0], ucs[0], ucs[1]]), /duas vezes/);
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', [ucs[0], ucs[1], 'uc_falsa']), /coleção/);
  assert.equal(total(), n0, 'entrega recusada não tira nada');
  assert.equal(w.ch.check(w.user.id, 'football', 'fb_ch_primeiros', ucs.slice(0, 3)).ok, true);
  const r = w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', ucs.slice(0, 3));
  assert.equal(r.rewards.coins, 300);
  assert.equal(coins(w), before + 300);
  assert.equal(total(), n0 - 3);
  for (const u of ucs.slice(0, 3)) assert.ok(!w.db.get('SELECT 1 AS x FROM user_cards WHERE id = ?', [u]));
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM user_card_discoveries WHERE user_id = ?', [w.user.id]).n, n0, 'continuam descobertas');
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', ucs.slice(3, 6)), /já foi concluído/);
  assert.equal(w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_primeiros').available, false);
  // pacote de recompensa: 2 do mesmo clube
  const q = (team, n) => w.db.all(`SELECT uc.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.team_id = ? LIMIT ?`, [w.user.id, team, n]).map((x) => x.id);
  const r2 = w.ch.submit(w.user.id, 'football', 'fb_ch_mesmo_clube', [...q('tm1', 2), ...q('tm2', 1)]);
  assert.equal(r2.user_pack.pack_id, 'fb_prata');
  const owned = w.packs.ownedPacks(w.user.id, 'football');
  assert.equal(owned.length, 1);
  assert.equal(owned[0].source, 'challenge:fb_ch_mesmo_clube');
  // repetível
  const low = w.db.all('SELECT uc.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.overall <= 70', [w.user.id]).map((x) => x.id);
  assert.ok(low.length >= 10);
  w.ch.submit(w.user.id, 'football', 'fb_ch_limite70', low.slice(0, 5));
  w.ch.submit(w.user.id, 'football', 'fb_ch_limite70', low.slice(5, 10));
  assert.equal(w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_limite70').completed, 2);
  assert.equal(w.repos.users.stats(w.user.id, 'football').challenges_completed, 4);
});

test('desafios: carta escalada no Meu time não pode ser entregue; carta bloqueada também não', async () => {
  const w = await world();
  give(w, 'football', 64, 98);
  const sq = w.squads.squad.auto(w.user.id, 'football', '4-3-3');
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', sq.slots.filter(Boolean).slice(0, 3)), /Meu time/);
  const used = new Set([...sq.slots, ...sq.bench]);
  const free = w.db.all('SELECT id FROM user_cards WHERE user_id = ?', [w.user.id]).map((r) => r.id).filter((u) => !used.has(u));
  w.db.run('UPDATE user_cards SET locked = 1 WHERE id = ?', [free[0]]);
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', free.slice(0, 3)), /bloqueada/);
  assert.equal(w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', free.slice(1, 4)).cards_used, 3);
});

test('pacotes guardados: abre uma vez só, de graça, e as cartas entram na coleção', async () => {
  const w = await world();
  const up = w.packs.grantPack(w.user.id, 'football', 'fb_ouro', 'teste');
  const before = coins(w);
  const res = w.packs.openOwned(w.user.id, up.id, { seed: 'abc' });
  assert.equal(res.price, 0);
  assert.equal(coins(w), before);
  assert.ok(res.items.length && res.items.every((it) => it.user_card_id));
  assert.throws(() => w.packs.openOwned(w.user.id, up.id), /já foi aberto/);
  assert.equal(w.packs.ownedPacks(w.user.id, 'football').length, 0);
  const intruder = w.repos.users.create({ username: 'intruso', pin: '1234', startingCoins: 0 });
  const up2 = w.packs.grantPack(w.user.id, 'football', 'fb_ouro', 'teste');
  assert.throws(() => w.packs.openOwned(intruder.id, up2.id), /não encontrado/);
  assert.throws(() => w.packs.grantPack(w.user.id, 'football', 'nao_existe', 'x'), /não encontrado/);
});

test('HTTP: fatal, desafios e pacotes guardados', async () => {
  const w = await world();
  const server = createServer({ db: w.db, repos: w.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const call = async (method, url, body, token) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    const t1 = (await call('POST', '/profiles', { username: 'ana', pin: '1234' })).body.token;
    const t2 = (await call('POST', '/profiles', { username: 'bia', pin: '1234' })).body.token;
    assert.equal((await call('GET', '/football/fatal')).status, 401);
    const ana = w.repos.users.getByUsername('ana');
    for (const r of w.db.all("SELECT id FROM cards WHERE sport = 'football' AND overall BETWEEN 64 AND 90")) w.repos.collection.grant(ana.id, r.id, { via: 'admin' });
    const info = (await call('GET', '/football/fatal', null, t1)).body;
    assert.equal(info.suggested.length, 7);
    assert.equal(info.current, null);
    let g = (await call('POST', '/football/fatal', { difficulty: 'medio', user_card_ids: info.suggested }, t1)).body;
    assert.ok(g.cards[g.deck[0]].player_name);
    assert.equal((await call('GET', `/fatal/${g.id}`, null, t2)).status, 404);
    assert.equal((await call('POST', `/fatal/${g.id}/play`, { card_id: g.hand[0], category: 'nada' }, t1)).status, 400);
    while (g.status === 'playing') g = (await call('POST', `/fatal/${g.id}/play`, { card_id: g.hand[0], category: 'shooting' }, t1)).body.game;
    assert.equal(g.rounds.length, 7);
    assert.equal((await call('GET', '/football/fatal/history', null, t1)).body[0].id, g.id);
    const list = (await call('GET', '/football/challenges', null, t1)).body;
    assert.ok(list.some((c) => c.id === 'fb_ch_primeiros'));
    const mine = w.db.all('SELECT id FROM user_cards WHERE user_id = ? LIMIT 3', [ana.id]).map((r) => r.id);
    assert.equal((await call('POST', '/football/challenges/fb_ch_primeiros/check', { user_card_ids: mine.slice(0, 2) }, t1)).body.ok, false);
    assert.equal((await call('POST', '/football/challenges/fb_ch_primeiros/submit', { user_card_ids: mine }, t2)).status, 404, 'cartas de outra pessoa');
    const sub = await call('POST', '/football/challenges/fb_ch_primeiros/submit', { user_card_ids: mine }, t1);
    assert.equal(sub.status, 200);
    assert.equal(sub.body.rewards.coins, 300);
    const up = w.packs.grantPack(ana.id, 'football', 'fb_ouro', 'teste');
    assert.equal((await call('GET', '/football/user-packs', null, t1)).body.length, 1);
    assert.equal((await call('POST', `/user-packs/${up.id}/open`, {}, t2)).status, 404);
    const op = await call('POST', `/user-packs/${up.id}/open`, {}, t1);
    assert.equal(op.status, 200);
    assert.ok(op.body.items[0].card.player_name);
    assert.equal((await call('POST', `/user-packs/${up.id}/open`, {}, t1)).status, 409);
  } finally {
    server.close();
  }
});

test('desafios: requisito de raridade, desafio semanal com prazo e grupo com prêmio extra', async () => {
  const c = (o) => ({ overall: 80, rarity_id: 'fb_ouro', ...o });
  const r = evaluate('football', { rarity_in: { rarities: ['fb_prata'], count: 2 } }, [c({ rarity_id: 'fb_prata' }), c({}), c({ rarity_id: 'fb_prata' })]);
  assert.equal(r[0].ok, true);
  assert.match(r[0].label, /2 cartas Prata/);
  const w = await world();
  const ucs = give(w, 'football', 64, 90);
  // semanal: uma vez por semana, com prazo até a próxima segunda
  const wk = w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_semana_ouro');
  assert.equal(wk.weekly, true);
  assert.ok(new Date(wk.expires_at) > new Date() && new Date(wk.expires_at) - new Date() <= 7 * 86400e3);
  w.ch.submit(w.user.id, 'football', 'fb_ch_semana_ouro', ucs.slice(0, 5));
  assert.throws(() => w.ch.submit(w.user.id, 'football', 'fb_ch_semana_ouro', ucs.slice(5, 10)), /esta semana/);
  assert.equal(w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_semana_ouro').available, false);
  // na semana seguinte volta (simula conclusão antiga)
  w.db.run("UPDATE challenge_completions SET completed_at = '2000-01-03T00:00:00.000Z' WHERE challenge_id = 'fb_ch_semana_ouro'");
  assert.equal(w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_semana_ouro').available, true);
  // grupo: faltando só "Primeiros passos", entregar paga o prêmio do grupo uma vez
  for (const id of ['fb_ch_mesmo_clube', 'fb_ch_mundo']) w.db.run("INSERT INTO challenge_completions (id, user_id, challenge_id, submitted_json) VALUES (?, ?, ?, '[]')", [`cc_${id}`, w.user.id, id]);
  let g = w.ch.groups(w.user.id, 'football').find((x) => x.id === 'fb_gr_iniciante');
  assert.equal(g.done, 2);
  const before = coins(w);
  const out = w.ch.submit(w.user.id, 'football', 'fb_ch_primeiros', ucs.slice(10, 13));
  assert.equal(out.groups_completed.length, 1);
  assert.equal(out.groups_completed[0].id, 'fb_gr_iniciante');
  assert.equal(coins(w), before + 300 + 1000);
  assert.ok(out.groups_completed[0].user_pack.id, 'pacote do grupo em "Seus pacotes"');
  g = w.ch.groups(w.user.id, 'football').find((x) => x.id === 'fb_gr_iniciante');
  assert.equal(g.claimed, true);
  assert.equal(w.ch.submit(w.user.id, 'football', 'fb_ch_limite70', w.db.all('SELECT uc.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.overall <= 70 LIMIT 5', [w.user.id]).map((x) => x.id)).groups_completed.length, 0, 'não paga de novo');
});

test('desafios: cartas ligadas (química sem formação) e clube da semana sorteado entre clubes com cartas', async () => {
  const c = (o) => ({ overall: 80, team_id: null, league_id: null, nation_id: null, ...o });
  const ev = (req, cards, opts) => evaluate('football', req, cards, opts)[0];
  // a e b ligadas pelo clube; c e d pela nação; e solta
  const set = [c({ team_id: 't1' }), c({ team_id: 't1' }), c({ nation_id: 'n1' }), c({ nation_id: 'n1', league_id: 'l9' }), c({ league_id: 'l8' })];
  assert.equal(ev({ linked_min: 4 }, set).ok, true);
  assert.equal(ev({ linked_min: 5 }, set).current, 4);
  assert.equal(ev({ linked_min: 5 }, set).ok, false);
  assert.equal(ev({ featured_team_min: 1 }, set).ok, false, 'sem clube da semana não cumpre');
  assert.match(ev({ featured_team_min: 1 }, set).label, /indisponível/);
  assert.equal(ev({ featured_team_min: 2 }, set, { featuredTeam: { id: 't1', name: 'T1' } }).ok, true);

  const w = await world();
  const wk = w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_semana_clube');
  assert.equal(wk.weekly, true);
  const label = wk.checks.find((x) => x.key === 'featured_team_min').label;
  const m = label.match(/clube da semana: (Time tm\d)/);
  assert.ok(m, `o clube sorteado aparece no texto: ${label}`);
  assert.equal(w.ch.list(w.user.id, 'football').find((x) => x.id === 'fb_ch_semana_clube').checks.find((x) => x.key === 'featured_team_min').label, label, 'mesmo clube na mesma semana');
  const teamId = m[1].replace('Time ', '');
  const mine = (team, n) => w.db.all('SELECT id FROM cards WHERE sport = ? AND team_id = ? ORDER BY id LIMIT ?', ['football', team, n])
    .map((r) => w.repos.collection.grant(w.user.id, r.id, { via: 'admin' }).id);
  const other = teamId === 'tm1' ? 'tm2' : 'tm1';
  const bad = [...mine(teamId, 2), ...mine(other, 3)];
  assert.equal(w.ch.check(w.user.id, 'football', 'fb_ch_semana_clube', bad).ok, false);
  const good = [...mine(teamId, 3), ...mine(other, 2)];
  assert.equal(w.ch.check(w.user.id, 'football', 'fb_ch_semana_clube', good).ok, true);
  const out = w.ch.submit(w.user.id, 'football', 'fb_ch_semana_clube', good);
  assert.equal(out.rewards.coins, 600);
});
