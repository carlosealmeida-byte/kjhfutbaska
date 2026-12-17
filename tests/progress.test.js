// Fase 10: XP, nível, missões, conquistas, coleções de time e histórico. Jogadores de demonstração.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, footballAttrs } from './helpers.js';
import { squadServices } from '../server/squad/service.js';
import { packService, syncPackDefinitions } from '../server/packs/engine.js';
import { fatalService } from '../server/game/fatal.js';
import { progressService, syncProgression, levelCurve, weekKey, dayKey, activeMissions, titleName } from '../server/game/progress.js';
import { createServer } from '../server/index.js';
import { setArtOnlyMode } from '../server/images/cardart.js';

import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const POS = ['ZAG', 'LD', 'VOL', 'MC', 'PD', 'ATA'];

async function world() {
  const ctx = await memoryDb();
  const { repos, db } = ctx;
  repos.players.upsertTeam({ id: 'tm_full', sport: 'football', name: 'Clube Completo' });
  repos.players.upsertTeam({ id: 'tm_tiny', sport: 'football', name: 'Clube Pequeno' });
  let n = 0;
  // 5 jogadores no Clube Completo (um deles com duas cartas), 2 no Clube Pequeno, 50 sem time.
  const full = [];
  for (let i = 0; i < 5; i++) {
    const p = demoPlayer(repos, 'football', ++n);
    full.push(demoCard(repos, 'football', p, { overall: 70 + i, position: POS[i], attributes: footballAttrs(70 + i), team_id: 'tm_full' }));
    if (i === 4) full.push(demoCard(repos, 'football', p, { overall: 85, position: POS[i], attributes: footballAttrs(85), team_id: 'tm_full' }));
  }
  for (let i = 0; i < 2; i++) demoCard(repos, 'football', demoPlayer(repos, 'football', ++n), { team_id: 'tm_tiny' });
  for (let i = 0; i < 50; i++) {
    const ovr = 60 + i;
    demoCard(repos, 'football', demoPlayer(repos, 'football', ++n, { primary_position: POS[i % 6] }), { overall: Math.min(95, ovr), position: POS[i % 6], attributes: footballAttrs(Math.min(95, ovr)) });
  }
  syncPackDefinitions(db);
  syncProgression(db);
  const packs = packService(db, repos);
  let now = new Date(2026, 11, 11, 15, 0); // sexta, 11/12/2026, 15h (hora local)
  const progress = progressService(db, repos, packs, { clock: () => now });
  const squads = squadServices(db, repos, packs);
  const fatal = fatalService(db, repos, squads);
  const user = repos.users.create({ username: 'jogador', pin: '1234', startingCoins: 1000 });
  const coins = () => repos.users.progress(user.id, 'football').coins;
  return { ...ctx, packs, progress, fatal, user, full, coins, setNow: (d) => { now = d; } };
}

test('períodos: dia e semana ISO na hora local (inclusive virada de ano)', () => {
  assert.equal(dayKey(new Date(2026, 11, 11, 23, 59)), '2026-12-11');
  assert.equal(weekKey(new Date(2026, 11, 11)), '2026-W50');
  assert.equal(weekKey(new Date(2026, 11, 7)), '2026-W50', 'segunda é o começo da semana');
  assert.equal(weekKey(new Date(2026, 11, 6)), '2026-W49', 'domingo ainda é a semana anterior');
  assert.equal(weekKey(new Date(2027, 0, 1)), '2026-W53', '1º/1/2027 (sexta) pertence à última semana de 2026');
  assert.equal(weekKey(new Date(2025, 11, 29)), '2026-W01');
  const a = activeMissions('football', 'daily', '2026-12-11');
  assert.equal(a.length, 3);
  assert.deepEqual(activeMissions('football', 'daily', '2026-12-11'), a, 'mesmo dia, mesmas missões');
  assert.equal(new Set(a.map((m) => m.id)).size, 3);
});

test('XP vem das estatísticas do jogo, sobe de nível, paga o nível e respeita o teto diário', async () => {
  const w = await world();
  const curve = levelCurve();
  assert.deepEqual(curve.levelOf(0), { level: 1, into: 0, next: 200 });
  assert.equal(curve.levelOf(199).level, 1);
  assert.equal(curve.levelOf(200).level, 2);
  assert.equal(curve.levelOf(1500).level, 6); // 200+250+300+350+400

  const c0 = w.coins();
  w.repos.users.incrementStat(w.user.id, 'football', 'packs_opened');
  let p = w.repos.users.progress(w.user.id, 'football');
  assert.equal(p.xp, 10);
  w.repos.users.incrementStat(w.user.id, 'football', 'cards_sold', 50); // vender não dá XP
  assert.equal(w.repos.users.progress(w.user.id, 'football').xp, 10);
  w.repos.users.incrementStat(w.user.id, 'football', 'draft_titles', 100); // 10.000 XP pedidos
  p = w.repos.users.progress(w.user.id, 'football');
  assert.equal(p.xp, 1500, 'teto diário de 1.500');
  assert.equal(p.level, 6);
  assert.equal(w.coins() - c0, [2, 3, 4, 5, 6].reduce((a, L) => a + 150 + 10 * L, 0), 'moedas de cada nível');
  const owned = w.packs.ownedPacks(w.user.id, 'football');
  assert.equal(owned.length, 1, 'nível 5 dá um pacote');
  assert.equal(owned[0].source, 'level:5');
  w.repos.users.incrementStat(w.user.id, 'football', 'packs_opened');
  assert.equal(w.repos.users.progress(w.user.id, 'football').xp, 1500, 'teto atingido: nada mais hoje');
  assert.equal(w.repos.users.progress(w.user.id, 'basketball').xp, 0, 'cada esporte tem o seu nível');
  w.setNow(new Date(2026, 11, 12, 9, 0));
  w.repos.users.incrementStat(w.user.id, 'football', 'packs_opened');
  assert.equal(w.repos.users.progress(w.user.id, 'football').xp, 1510, 'dia seguinte: conta de novo');
});

test('missões: só as do período contam, resgate uma vez, novo dia zera', async () => {
  const w = await world();
  let ms = w.progress.missions(w.user.id, 'football');
  assert.equal(ms.daily.key, '2026-12-11');
  assert.equal(ms.weekly.key, '2026-W50');
  assert.equal(new Date(ms.daily.resets_at).getDate(), 12);
  assert.equal(new Date(ms.weekly.resets_at).getDay(), 1, 'semana renova na segunda');
  const m = ms.daily.list[0];
  const def = activeMissions('football', 'daily', '2026-12-11')[0];
  assert.throws(() => w.progress.claimMission(w.user.id, 'football', m.id), /ainda não concluída/);
  assert.throws(() => w.progress.claimMission(w.user.id, 'football', 'nao_existe'), /não encontrada/);
  for (let i = 0; i < def.count - 1; i++) w.repos.users.incrementStat(w.user.id, 'football', def.stats[0]);
  ms = w.progress.missions(w.user.id, 'football');
  assert.equal(ms.daily.list[0].progress, def.count - 1);
  assert.equal(ms.daily.list[0].status, 'open');
  w.repos.users.incrementStat(w.user.id, 'football', def.stats.at(-1), 5); // passa do alvo: fica no alvo
  ms = w.progress.missions(w.user.id, 'football');
  assert.equal(ms.daily.list[0].progress, def.count);
  assert.equal(ms.daily.list[0].status, 'claimable');
  const c0 = w.coins(), xp0 = w.repos.users.progress(w.user.id, 'football').xp;
  const r = w.progress.claimMission(w.user.id, 'football', m.id);
  assert.equal(w.coins() - c0, def.rewards.coins + r.level_ups.reduce((a, u) => a + u.coins, 0));
  assert.equal(w.repos.users.progress(w.user.id, 'football').xp - xp0, def.rewards.xp);
  assert.throws(() => w.progress.claimMission(w.user.id, 'football', m.id), /já resgatada/);
  assert.equal(w.progress.missions(w.user.id, 'football').daily.list[0].status, 'claimed');
  // estatística de outro esporte não conta aqui
  const bk = w.progress.missions(w.user.id, 'basketball');
  assert.ok(bk.daily.list.every((x) => x.progress === 0));
  // dia seguinte: missões do novo dia, sem progresso
  w.setNow(new Date(2026, 11, 12, 8, 0));
  ms = w.progress.missions(w.user.id, 'football');
  assert.equal(ms.daily.key, '2026-12-12');
  assert.ok(ms.daily.list.every((x) => x.progress === 0 && x.status === 'open'));
  assert.equal(ms.weekly.key, '2026-W50', 'mesma semana');
});

test('missões: cada esporte tem as suas; trocar uma do dia (uma vez), progresso da nova conta', async () => {
  const w = await world();
  const keys = Array.from({ length: 60 }, (_, i) => dayKey(new Date(2026, 0, 1 + i)));
  const ids = (sport) => new Set(keys.flatMap((k) => activeMissions(sport, 'daily', k).map((m) => m.id)));
  assert.ok(!ids('football').has('d_pontos') && !ids('basketball').has('d_gols'), 'missão de pontos só no basquete, de gols só no futebol');
  assert.ok(ids('basketball').has('d_pontos') && ids('football').has('d_gols'));
  assert.ok(!w.db.get("SELECT 1 FROM missions WHERE id = 'football:d_pontos'"), 'catálogo do futebol sem missão de pontos');

  let ms = w.progress.missions(w.user.id, 'football');
  assert.equal(ms.daily.can_swap, true);
  assert.equal(ms.weekly.can_swap, true, 'as da semana também trocam (uma vez por semana)');
  const old = ms.daily.list[1];
  assert.throws(() => w.progress.swapMission(w.user.id, 'football', 'nao_existe'), /não está entre as de hoje nem as da semana/);
  const r = w.progress.swapMission(w.user.id, 'football', old.id);
  assert.equal(r.from, old.id);
  ms = r.missions;
  assert.equal(ms.daily.can_swap, false);
  assert.equal(ms.daily.list.length, 3);
  const neu = ms.daily.list[1];
  assert.equal(neu.id, r.to.id);
  assert.ok(neu.swapped && !ms.daily.list.some((m) => m.id === old.id));
  assert.throws(() => w.progress.swapMission(w.user.id, 'football', ms.daily.list[0].id), /já trocou/);
  // a nova conta progresso e pode ser resgatada; a antiga não conta mais
  const def = w.progress.missions(w.user.id, 'football').daily.list[1];
  const stat = JSON.parse(w.db.get('SELECT objective_json FROM missions WHERE id = ?', [`football:${def.id}`]).objective_json).stats[0];
  w.repos.users.incrementStat(w.user.id, 'football', stat, def.count);
  assert.equal(w.progress.missions(w.user.id, 'football').daily.list[1].status, 'claimable');
  w.progress.claimMission(w.user.id, 'football', def.id);
  assert.throws(() => w.progress.claimMission(w.user.id, 'football', old.id), /não encontrada/);
  // a troca da semana é à parte da do dia
  const wk = w.progress.missions(w.user.id, 'football').weekly;
  assert.equal(wk.can_swap, true);
  const rw = w.progress.swapMission(w.user.id, 'football', wk.list[0].id);
  assert.equal(rw.period, 'weekly');
  assert.ok(rw.missions.weekly.list[0].swapped && rw.missions.weekly.list[0].id === rw.to.id);
  assert.ok(!rw.missions.weekly.list.some((m) => m.id === wk.list[0].id));
  assert.equal(rw.missions.weekly.can_swap, false);
  assert.deepEqual(rw.missions.daily.list.map((m) => m.id), w.progress.missions(w.user.id, 'football').daily.list.map((m) => m.id), 'troca da semana não mexe nas do dia');
  assert.throws(() => w.progress.swapMission(w.user.id, 'football', rw.missions.weekly.list[1].id), /já trocou uma missão nesta semana/);
  // outro esporte troca à parte; dia seguinte libera de novo a do dia (a da semana segue usada)
  assert.equal(w.progress.missions(w.user.id, 'basketball').daily.can_swap, true);
  w.setNow(new Date(2026, 11, 12, 9, 0));
  assert.equal(w.progress.missions(w.user.id, 'football').daily.can_swap, true);
  assert.equal(w.progress.missions(w.user.id, 'football').weekly.can_swap, false);
  w.setNow(new Date(2026, 11, 22, 9, 0));
  assert.equal(w.progress.missions(w.user.id, 'football').weekly.can_swap, true, 'semana nova libera');
});

test('missões: missão concluída não troca; gols/pontos do Draft e amistoso entram na estatística "scored"', async () => {
  const w = await world();
  const ms = w.progress.missions(w.user.id, 'football');
  const m = ms.daily.list[0];
  const stat = JSON.parse(w.db.get('SELECT objective_json FROM missions WHERE id = ?', [`football:${m.id}`]).objective_json).stats[0];
  w.repos.users.incrementStat(w.user.id, 'football', stat, m.count);
  assert.throws(() => w.progress.swapMission(w.user.id, 'football', m.id), /concluída/);
  const svc = read('server/squad/service.js');
  assert.equal((svc.match(/incrementStat\([^)]*'scored', sim\.score\.home\)/g) ?? []).length, 2, 'Draft e amistoso somam o placar');
});

test('conquistas: progresso pelas estatísticas, descobertas e nível; resgate único com pacote', async () => {
  const w = await world();
  const ach = (id) => w.progress.achievements(w.user.id, 'football').find((a) => a.id === id);
  assert.equal(ach('a_pacotes_10').status, 'open');
  assert.throws(() => w.progress.claimAchievement(w.user.id, 'football', 'a_pacotes_10'), /ainda não alcançada/);
  w.repos.users.incrementStat(w.user.id, 'football', 'packs_opened', 12);
  assert.deepEqual([ach('a_pacotes_10').value, ach('a_pacotes_10').target, ach('a_pacotes_10').status], [10, 10, 'claimable']);
  const c0 = w.coins();
  w.progress.claimAchievement(w.user.id, 'football', 'a_pacotes_10');
  assert.equal(w.coins() - c0, 500);
  assert.throws(() => w.progress.claimAchievement(w.user.id, 'football', 'a_pacotes_10'), /já resgatada/);
  assert.equal(ach('a_pacotes_10').status, 'claimed');
  assert.equal(w.progress.achievements(w.user.id, 'basketball').find((a) => a.id === 'a_pacotes_10').status, 'open', 'conquista é por esporte');
  // descobertas: 50 cartas diferentes
  const ids = w.db.all("SELECT id FROM cards WHERE sport = 'football' LIMIT 50").map((r) => r.id);
  for (const id of ids.slice(0, 40)) w.repos.collection.grant(w.user.id, id, { via: 'admin' });
  assert.equal(ach('a_descobertas_50').value, 40);
  for (const id of ids.slice(0, 40)) w.repos.collection.grant(w.user.id, id, { via: 'admin' }); // repetidas não contam
  assert.equal(ach('a_descobertas_50').value, 40);
  for (const id of ids.slice(40)) w.repos.collection.grant(w.user.id, id, { via: 'admin' });
  assert.equal(ach('a_descobertas_50').status, 'claimable');
  // nível 25 dá pacote
  w.db.run("UPDATE user_progress SET level = 25 WHERE user_id = ? AND sport = 'football'", [w.user.id]);
  const r = w.progress.claimAchievement(w.user.id, 'football', 'a_nivel_25');
  assert.ok(r.pack?.id);
  assert.equal(w.packs.ownedPacks(w.user.id, 'football').at(-1).source, 'achievement:a_nivel_25');
  assert.throws(() => w.progress.claimAchievement(w.user.id, 'football', 'nada'), /não encontrada/);
});

test('coleções de time: completar todos os jogadores do clube, resgate único, times pequenos ficam de fora', async () => {
  const w = await world();
  let s = w.progress.sets(w.user.id, 'football');
  assert.deepEqual(s.sets.map((x) => x.team_id), ['tm_full'], 'Clube Pequeno tem só 2 jogadores (mínimo 5)');
  assert.deepEqual([s.sets[0].got, s.sets[0].total, s.sets[0].reward], [0, 5, 200]);
  // 4 jogadores diferentes, um deles 2 vezes
  for (const c of w.full.slice(0, 4)) w.repos.collection.grant(w.user.id, c.id, { via: 'admin' });
  w.repos.collection.grant(w.user.id, w.full[0].id, { via: 'admin' });
  s = w.progress.sets(w.user.id, 'football');
  assert.equal(s.sets[0].got, 4);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_full'), /Faltam 1/);
  const det = w.progress.setDetail(w.user.id, 'football', 'tm_full');
  assert.equal(det.players[0].got, false, 'o que falta aparece primeiro');
  assert.equal(det.players[0].overall, 85, 'melhor carta do jogador no clube');
  // a carta mais nova (85) do 5º jogador também completa: vale qualquer carta dele pelo clube
  w.repos.collection.grant(w.user.id, w.full[5].id, { via: 'admin' });
  s = w.progress.sets(w.user.id, 'football');
  assert.equal(s.sets[0].status, 'claimable');
  assert.equal(s.claimable, 1);
  const c0 = w.coins();
  w.progress.claimSet(w.user.id, 'football', 'tm_full');
  assert.equal(w.coins() - c0, 200);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_full'), /já resgatada/);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_tiny'), /não encontrada/);
  s = w.progress.sets(w.user.id, 'football', { q: 'completo' });
  assert.equal(s.sets[0].status, 'claimed');
  assert.equal(s.completed, 1);
  assert.equal(w.progress.sets(w.user.id, 'football', { q: 'zzz' }).sets.length, 0);
  assert.equal(w.progress.achievements(w.user.id, 'football').find((a) => a.id === 'a_colecao_1').status, 'claimable');
  assert.equal(w.progress.stats(w.user.id, 'football').collection.sets_completed, 1);
});

test('álbum: cada vaga traz a carta (a descoberta, ou a que ainda sai); com "só cartas com foto", a coleção conta só jogadores com foto', async () => {
  const w = await world();
  w.repos.collection.grant(w.user.id, w.full[0].id, { via: 'admin' });
  let det = w.progress.setDetail(w.user.id, 'football', 'tm_full');
  const got = det.players.find((p) => p.got);
  assert.equal(got.card_id, w.full[0].id, 'vaga preenchida com a carta descoberta');
  assert.ok(det.players.filter((p) => !p.got).every((p) => p.card_id), 'vaga vazia mostra a carta que falta');
  // fotos de só 4 jogadores do clube: com o modo ligado a coleção cai para 4 (abaixo do mínimo de 5) e some
  const players = [...new Set(w.full.map((c) => c.player_id))];
  const art = (ids) => ids.forEach((pid, i) => w.db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, source_label, match_method)
    VALUES ('football', ?, 'x', 'x.png', ?, 't', 'nome')`, [pid, `h${pid}${i}`]));
  art(players.slice(0, 4));
  setArtOnlyMode(w.db, 'sempre');
  assert.equal(w.progress.sets(w.user.id, 'football').sets.length, 0, 'coleção com jogador sem foto não aparece');
  art(players.slice(4));
  const s = w.progress.sets(w.user.id, 'football');
  assert.deepEqual([s.sets[0].team_id, s.sets[0].total], ['tm_full', 5], 'com foto de todos, volta inteira');
  det = w.progress.setDetail(w.user.id, 'football', 'tm_full');
  assert.equal(det.players.length, 5);
  setArtOnlyMode(w.db, 'auto');
});

test('histórico e estatísticas: Fatal contra a IA entra no histórico e dá XP; rotas HTTP', async () => {
  const w = await world();
  const deck = w.db.all("SELECT id FROM cards WHERE sport = 'football' AND team_id IS NULL ORDER BY overall DESC LIMIT 7")
    .map((r) => w.repos.collection.grant(w.user.id, r.id, { via: 'admin' }).id);
  let g = w.fatal.start(w.user.id, 'football', { difficulty: 'facil', user_card_ids: deck });
  while (g.status === 'playing') g = w.fatal.play(w.user.id, g.id, { card_id: g.hand[0], category: 'overall' }).game;
  const h = w.progress.history(w.user.id, 'football');
  assert.equal(h.length, 1);
  assert.equal(h[0].mode, 'fatal');
  assert.equal(h[0].result, g.result);
  assert.match(h[0].score, /^\d × \d$/);
  const st = w.progress.stats(w.user.id, 'football');
  const key = { win: 'fatal_wins', draw: 'fatal_draws', loss: 'fatal_losses' }[g.result];
  assert.equal(st.counters.find((c) => c.key === key).value, 1);
  assert.equal(st.collection.copies, 7);
  assert.equal(w.repos.users.progress(w.user.id, 'football').xp, { win: 30, draw: 15, loss: 5 }[g.result]);
  assert.equal(w.progress.history('outra-pessoa', 'football').length, 0);

  // HTTP
  const server = createServer({ db: w.db, repos: w.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = async (method, url, body, token) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    assert.equal((await call('GET', '/football/progress')).status, 401);
    const { body: { token } } = await call('POST', '/login', { username: 'jogador', pin: '1234' });
    const ov = await call('GET', '/football/progress', null, token);
    assert.equal(ov.status, 200);
    assert.equal(ov.body.level, 1);
    assert.equal(ov.body.missions.daily.list.length, 3);
    assert.ok(ov.body.achievements.length >= 20);
    assert.equal((await call('GET', '/football/history', null, token)).body.length, 1);
    assert.equal((await call('GET', '/football/sets', null, token)).body.total, 1);
    assert.equal((await call('GET', '/football/sets/tm_full', null, token)).body.players.length, 5);
    assert.equal((await call('POST', '/football/achievements/a_pacotes_10/claim', {}, token)).status, 409);
    assert.equal((await call('POST', '/football/missions/xx/claim', {}, token)).status, 404);
    assert.equal((await call('POST', '/football/sets/tm_full/claim', {}, token)).status, 409);
    assert.equal((await call('GET', '/xadrez/progress', null, token)).status, 404);
  } finally { await new Promise((r) => server.close(r)); }
});

test('coleções por nação e por liga: mesma regra, resgate separado das de time', async () => {
  const w = await world();
  w.repos.players.upsertNation({ id: 'n_x', name: 'Nação X' });
  w.repos.players.upsertLeague({ id: 'lg_x', sport: 'football', name: 'Liga X' });
  // os 5 jogadores do Clube Completo são da Nação X e jogam na Liga X
  for (const c of w.full) w.db.run('UPDATE cards SET nation_id = ?, league_id = ? WHERE id = ?', ['n_x', 'lg_x', c.id]);
  assert.throws(() => w.progress.sets(w.user.id, 'football', { kind: 'clube' }), /inválido/);
  let n = w.progress.sets(w.user.id, 'football', { kind: 'nation' });
  assert.deepEqual(n.sets.map((x) => [x.team_id, x.name, x.total]), [['nation:n_x', 'Nação X', 5]]);
  assert.deepEqual(w.progress.sets(w.user.id, 'football', { kind: 'league' }).sets.map((x) => x.team_id), ['league:lg_x']);
  for (const c of w.full.slice(0, 5)) w.repos.collection.grant(w.user.id, c.id, { via: 'admin' });
  assert.equal(w.progress.setDetail(w.user.id, 'football', 'nation:n_x').players.length, 5);
  const c0 = w.coins();
  assert.equal(w.progress.claimSet(w.user.id, 'football', 'nation:n_x').coins, 200);
  assert.equal(w.progress.claimSet(w.user.id, 'football', 'league:lg_x').coins, 200);
  assert.equal(w.progress.claimSet(w.user.id, 'football', 'tm_full').coins, 200, 'a de time continua separada');
  assert.equal(w.coins() - c0, 600);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'nation:n_x'), /já resgatada/);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'nation:nada'), /não encontrada/);
  n = w.progress.sets(w.user.id, 'football', { kind: 'nation' });
  assert.equal(n.sets[0].status, 'claimed');
  assert.equal(w.progress.stats(w.user.id, 'football').collection.sets_completed, 1, 'a conquista "coleções de time" conta só time');
  // raridade: as cartas de demonstração são todas Ouro; a coleção é de quem já teve carta Ouro
  const total = w.db.get("SELECT COUNT(DISTINCT player_id) AS n FROM cards WHERE sport = 'football' AND rarity_id = 'fb_ouro'").n;
  const rs = w.progress.sets(w.user.id, 'football', { kind: 'rarity' }).sets.find((x) => x.team_id === 'rarity:fb_ouro');
  assert.deepEqual([rs.name, rs.total, rs.got, rs.status], ['Ouro', total, 5, 'open']);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'rarity:fb_ouro'), /Faltam/);
  assert.equal(w.progress.setDetail(w.user.id, 'football', 'rarity:fb_ouro').players.length, total);
});

test('títulos de perfil: liberados pelo nível de cada esporte, escolha validada e nome nas salas', async () => {
  const w = await world();
  let t = w.progress.titles(w.user.id);
  assert.equal(t.current, null);
  assert.ok(t.titles.every((x) => !x.unlocked), 'nível 1 não libera nada');
  assert.throws(() => w.progress.setTitle(w.user.id, 'fb_l10'), /nível 10/);
  assert.throws(() => w.progress.setTitle(w.user.id, 'nada'), /não encontrado/);
  w.db.run("UPDATE user_progress SET level = 25 WHERE user_id = ? AND sport = 'football'", [w.user.id]);
  t = w.progress.titles(w.user.id);
  assert.deepEqual(t.titles.filter((x) => x.unlocked).map((x) => x.id), ['fb_l10', 'fb_l25'], 'só o futebol subiu');
  t = w.progress.setTitle(w.user.id, 'fb_l25');
  assert.equal(t.current, 'fb_l25');
  assert.equal(w.repos.users.get(w.user.id).avatar.title, 'fb_l25');
  assert.equal(titleName('fb_l25'), 'Titular absoluto');
  assert.equal(w.progress.setTitle(w.user.id, null).current, null);
});

test('coleção grande paga por etapas (25/50/75%) e a completa paga o resto; o total não muda', async () => {
  const w = await world();
  w.repos.players.upsertTeam({ id: 'tm_big', sport: 'football', name: 'Clube Grande' });
  const big = [];
  for (let i = 0; i < 40; i++) big.push(demoCard(w.repos, 'football', demoPlayer(w.repos, 'football', 500 + i), { team_id: 'tm_big' }));
  const get = () => w.progress.sets(w.user.id, 'football', { q: 'grande' }).sets[0];
  let s = get();
  assert.equal(s.reward, 1600);
  assert.deepEqual(s.stages.map((x) => [x.pct, x.need, x.coins, x.status]), [[25, 10, 400, 'open'], [50, 20, 400, 'open'], [75, 30, 400, 'open']]);
  assert.equal(w.progress.sets(w.user.id, 'football', { q: 'completo' }).sets[0].stages.length, 0, 'coleção pequena não tem etapas');
  for (const c of big.slice(0, 9)) w.repos.collection.grant(w.user.id, c.id, { via: 'admin' });
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_big'), /Faltam 31/);
  w.repos.collection.grant(w.user.id, big[9].id, { via: 'admin' });
  assert.equal(get().status, 'claimable');
  const c0 = w.coins();
  const r = w.progress.claimSet(w.user.id, 'football', 'tm_big');
  assert.deepEqual([r.stage, r.coins, w.coins() - c0], [25, 400, 400]);
  assert.equal(get().status, 'open');
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_big'), /Faltam 30/);
  // pula direto para completa sem resgatar 50% e 75%: a completa paga tudo o que falta
  for (const c of big.slice(10)) w.repos.collection.grant(w.user.id, c.id, { via: 'admin' });
  const c1 = w.coins();
  const fin = w.progress.claimSet(w.user.id, 'football', 'tm_big');
  assert.equal(fin.stage, undefined);
  assert.equal(fin.coins, 1200);
  assert.equal(w.coins() - c0, 1600, 'soma das etapas + completa = prêmio cheio');
  s = get();
  assert.equal(s.status, 'claimed');
  assert.deepEqual(s.stages.map((x) => x.status), ['claimed', 'skipped', 'skipped']);
  assert.throws(() => w.progress.claimSet(w.user.id, 'football', 'tm_big'), /já resgatada/);
  assert.ok(w.coins() - c1 === 1200);
});
