// Etapa 5: modos da Etapa 4B pelo servidor (Liga, Draft League, Draft rápido, tela Artes) e a conta
// das moedas por modo, que serve de base para a calibragem da Etapa 6. Jogadores de demonstração.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, basketballAttrs } from './helpers.js';
import { squadServices } from '../server/squad/service.js';
import { packService, syncPackDefinitions } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['PG', 'SG', 'SF', 'PF', 'C'];
const TIER = (o) => (o >= 90 ? 'bk_t05_ametista' : o >= 85 ? 'bk_t03_safira' : o >= 81 ? 'bk_t02_esmeralda' : 'bk_t01_ouro');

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
  return { ...ctx, packs, sq: squadServices(ctx.db, ctx.repos, packs) };
}

test('HTTP: liga do basquete inteira (sem empate), histórico e ações protegidas', async () => {
  const ctx = await bkWorld();
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const call = async (method, url, body, token) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    const t = (await call('POST', '/profiles', { username: 'liga_bk', pin: '1234' })).body.token;
    const t2 = (await call('POST', '/profiles', { username: 'intruso', pin: '1234' })).body.token;
    assert.equal((await call('GET', '/basketball/league')).status, 401, 'liga pede perfil');
    const g = await call('GET', '/basketball/league', null, t);
    assert.equal(g.body.config.divisions.length, 4);
    assert.equal(g.body.current, null);
    assert.equal((await call('POST', '/basketball/league', {}, t)).status, 400, 'sem time escalado não começa');
    const uid = ctx.repos.users.userBySession(t).id;
    for (const c of ctx.db.all("SELECT id FROM cards WHERE sport = 'basketball' ORDER BY overall DESC LIMIT 25")) ctx.repos.collection.grant(uid, c.id, { via: 'admin' });
    await call('POST', '/basketball/squad/auto', { formation: 'quinteto' }, t);
    const s = await call('POST', '/basketball/league', {}, t);
    assert.equal(s.status, 201);
    assert.equal((await call('POST', `/seasons/${s.body.id}/play`, {}, t2)).status, 404, 'outro perfil não joga a sua liga');
    let l = s.body, n = 0;
    while (l.status === 'playing' && n++ < 12) {
      const r = await call('POST', `/seasons/${l.id}/play`, {}, t);
      assert.equal(r.status, 200);
      l = r.body.league;
      if (r.body.match) assert.ok(r.body.match.cards, 'partida vem com as cartas para a tela');
    }
    assert.equal(l.status, 'finished');
    assert.ok(l.table.every((x) => x.d === 0), 'basquete não tem empate');
    assert.equal((await call('POST', `/seasons/${l.id}/play`, {}, t)).status, 409);
    const h = await call('GET', '/basketball/league/history', null, t);
    assert.equal(h.body.length, 1);
    // tela Artes: leitura aberta, ligar/apagar só no computador do jogo (aqui é local, então chega à validação)
    assert.equal((await call('GET', '/card-art/manage?sport=xx')).status, 400);
    assert.equal((await call('GET', '/card-art/manage?sport=basketball')).body.total, 0);
    assert.equal((await call('POST', '/card-art/link', { import_id: 'x' })).status, 404, 'chega à rota (sem pasta de artes neste servidor de teste)');
    assert.equal((await call('DELETE', '/card-art/1')).status, 404, 'apagar também chega à rota');
  } finally { server.close(); }
});

/**
 * Moedas por modo: média de várias partidas com o mesmo time (overall ~84 do basquete).
 * Não testa um valor exato (é sorteio); garante a ordem pensada para a economia: Liga e Draft League
 * pagam mais por temporada do que um Draft rápido, e uma temporada paga bem mais que um pacote grátis vale.
 * Os números saem no log para a calibragem (DEVELOPMENT_STATUS, Etapa 6).
 */
test('economia: moedas médias por modo seguem a ordem planejada', async () => {
  const ctx = await bkWorld();
  const user = ctx.repos.users.create({ username: 'economia', pin: '1234', startingCoins: 0 });
  for (const c of ctx.db.all("SELECT id FROM cards WHERE sport = 'basketball' ORDER BY overall DESC LIMIT 25")) ctx.repos.collection.grant(user.id, c.id, { via: 'admin' });
  ctx.sq.squad.auto(user.id, 'basketball', 'quinteto');
  const coins = () => ctx.repos.users.progress(user.id, 'basketball').coins;

  const seasons = [];
  for (let i = 0; i < 6; i++) {
    const before = coins();
    let l = ctx.sq.league.start(user.id, 'basketball', { seed: `eco-liga-${i}` });
    let games = 0;
    while (l.status === 'playing') { const r = ctx.sq.league.play(user.id, l.id); l = r.league; if (r.match) games++; }
    seasons.push({ coins: coins() - before, games, pos: l.rewards.position, div: l.division });
  }
  const quick = [];
  for (let i = 0; i < 10; i++) {
    const before = coins();
    let d = ctx.sq.draft.start(user.id, 'basketball', { seed: `eco-rapido-${i}`, quick: true });
    d = ctx.sq.draft.chooseCaptain(user.id, d.id, d.captain_options[0]);
    for (const k of [...d.slots.map((x, j) => (x ? null : `s${j}`)).filter(Boolean)]) {
      d = ctx.sq.draft.slotOptions(user.id, d.id, k);
      d = ctx.sq.draft.pick(user.id, d.id, k, d.options[k][0]);
    }
    d = ctx.sq.draft.finish(user.id, d.id);
    ctx.sq.draft.play(user.id, d.id);
    quick.push(coins() - before);
  }
  const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  const perSeason = avg(seasons.map((x) => x.coins));
  const perSeasonGame = Math.round(perSeason / avg(seasons.map((x) => x.games)));
  const perQuick = avg(quick);
  console.log(`[economia] liga: ${perSeason} moedas/temporada (${perSeasonGame}/jogo), divisões ${seasons.map((x) => x.div).join(',')}, posições ${seasons.map((x) => x.pos).join(',')}; draft rápido: ${perQuick}/partida`);
  assert.ok(perSeason > perQuick * 3, 'uma temporada vale bem mais que um draft rápido');
  assert.ok(perSeasonGame >= 100, 'cada jogo de liga rende pelo menos 100 moedas em média');
  assert.ok(perQuick >= 100 && perQuick <= 450);
});
