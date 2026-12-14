// Fase 3: modelo de rating KJH, geração/versionamento de cartas, importação
// CSV/JSON com origem e evidência, fila de revisão, promoções e evoluções.
// Todos os jogadores aqui são SINTÉTICOS (fonte 'demo', nomes "Teste").
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb } from './helpers.js';
import { createServer } from '../server/index.js';
import { estimatePopulation, computeOverall, attributeKeys, loadRatingModel } from '../server/cards/model.js';
import { generateBaseCards } from '../server/cards/generate.js';
import { importCards, resolveReview, createManualCard, classifyOrigin, describeOrigin } from '../server/cards/import.js';
import { applyPromotion } from '../server/cards/promotions.js';
import { startEvolution, recordProgress, cancelEvolution } from '../server/cards/evolutions.js';

const REF = '2026-08-01';

/** População sintética: notoriedade (sitelinks) crescente, idades variadas. */
function seedPlayers(repos, sport, n = 12, extra = () => ({})) {
  const positions = sport === 'football' ? ['ATA', 'MC', 'ZAG', 'GOL', 'PD', 'VOL'] : ['PG', 'SG', 'SF', 'PF', 'C'];
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push(repos.players.upsertFromSource({
      sport, source_id: 'demo', external_id: `demo-${sport}-${i}`, full_name: `Jogador Teste ${i}`, is_demo: true,
      birth_date: `${1990 + (i % 12)}-03-0${(i % 9) + 1}`, primary_position: positions[i % positions.length],
      height_cm: sport === 'basketball' ? 190 + i : 175 + (i % 10), weight_kg: 80 + i,
      extra: { sitelinks: i * 6 }, ...extra(i),
    }).player);
  }
  return out;
}

const countCards = (db, where = '1=1', params = []) => db.get(`SELECT COUNT(*) AS n FROM cards WHERE ${where}`, params).n;

test('modelo KJH é determinístico, respeita limites e gera atributos coerentes com o overall', async () => {
  const { repos, db } = await memoryDb();
  const players = seedPlayers(repos, 'basketball', 15).map((p) => repos.players.get(p.id));
  const model = loadRatingModel();
  const a = estimatePopulation('basketball', players, { refDate: REF, leagueQidOf: () => null, model });
  const b = estimatePopulation('basketball', players, { refDate: REF, leagueQidOf: () => null, model });
  assert.deepEqual([...a.entries()], [...b.entries()]);
  for (const p of players) {
    const e = a.get(p.id);
    assert.ok(e.overall >= model.basketball.min_overall && e.overall <= model.basketball.max_overall);
    assert.deepEqual(Object.keys(e.attributes).sort(), attributeKeys('basketball', e.position).sort());
    for (const v of Object.values(e.attributes)) assert.ok(v >= 1 && v <= 99);
    assert.equal(computeOverall('basketball', e.position, e.attributes, model), e.overall);
    for (const bd of e.badges) assert.ok(['bronze', 'prata', 'ouro', 'hall_fama', 'lendario'].includes(bd.level));
    assert.equal(e.inputs.model, 'kjh-v1');
  }
  // mais notoriedade (mesma liga) nunca dá overall menor
  const sorted = players.map((p) => a.get(p.id)).sort((x, y) => x.inputs.sitelinks - y.inputs.sitelinks);
  assert.ok(sorted.at(-1).overall > sorted[0].overall);
  db.close();
});

test('geração de cartas base: idempotente, revisão cria nova versão e preserva a antiga', async () => {
  const { repos, db } = await memoryDb();
  const players = seedPlayers(repos, 'football', 12);
  const first = generateBaseCards(db, repos, 'football', { trigger: 'test' });
  // goleiro e demais posições reconhecidas: todas as 12 viram carta
  assert.equal(first.stats.created, 12);
  const cards = repos.cards.search('football', { limit: 100 }).cards;
  assert.ok(cards.every((c) => c.origin === 'project' && c.kind === 'base' && c.attributes_complete === 1));
  assert.ok(cards.every((c) => ['fb_bronze', 'fb_prata', 'fb_ouro'].includes(c.rarity_id)));
  assert.ok(cards.every((c) => c.rating_inputs?.model === 'kjh-v1'));

  const again = generateBaseCards(db, repos, 'football', { trigger: 'test' });
  assert.equal(again.stats.created, 0);
  assert.equal(again.stats.revised, 0);
  assert.equal(again.stats.unchanged, 12);

  // o menos conhecido vira o mais conhecido: overall muda muito → nova versão
  const low = players[0];
  const oldCard = repos.cards.currentOf(low.id, repos.catalog.currentSeason('football').id);
  repos.players.upsertFromSource({ sport: 'football', source_id: 'demo', external_id: 'demo-football-1', full_name: 'Jogador Teste 1', is_demo: true,
    birth_date: low.birth_date, primary_position: low.primary_position, height_cm: low.height_cm, weight_kg: low.weight_kg, extra: { sitelinks: 900 } });
  const third = generateBaseCards(db, repos, 'football', { trigger: 'test' });
  assert.ok(third.stats.revised >= 1);
  const newCard = repos.cards.currentOf(low.id, repos.catalog.currentSeason('football').id);
  assert.notEqual(newCard.id, oldCard.id);
  assert.ok(newCard.overall > oldCard.overall);
  assert.equal(newCard.parent_card_id, oldCard.id);
  const oldNow = repos.cards.get(oldCard.id);
  assert.equal(oldNow.overall, oldCard.overall); // nada sobrescrito
  assert.equal(oldNow.superseded_by, newCard.id);
  assert.equal(oldNow.is_obtainable, 0);
  assert.equal(repos.cards.lineage(newCard.id).length, 2);
  db.close();
});

test('jogador desativado sai dos pacotes; temporada nova não toca nas cartas antigas', async () => {
  const { repos, db } = await memoryDb();
  const players = seedPlayers(repos, 'basketball', 6);
  generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
  const oldSeason = repos.catalog.currentSeason('basketball');
  const snapshot = db.all('SELECT id, overall, attributes_json, is_obtainable FROM cards ORDER BY id');

  repos.players.deactivate(players[2].id);
  const r = generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
  assert.equal(r.stats.retired, 1);
  assert.equal(repos.cards.currentOf(players[2].id, oldSeason.id).is_obtainable, 0);
  assert.equal(countCards(db, 'player_id = ?', [players[2].id]), 1); // carta continua existindo

  // sair um jogador muda o ranking dos outros: pode haver revisões, mas sempre como versão nova
  const strip = (rows) => rows.map(({ id, overall, attributes_json }) => ({ id, overall, attributes_json }));
  const keep = new Set(snapshot.map((c) => c.id));
  const beforeSeason = db.all('SELECT id, overall, attributes_json FROM cards WHERE season_id = ? ORDER BY id', [oldSeason.id]);
  assert.deepEqual(strip(beforeSeason.filter((c) => keep.has(c.id))), strip(snapshot));

  repos.catalog.createSeason({ id: 'bk_teste_2027_28', sport: 'basketball', label: '2027-28 Teste', starts_on: '2027-10-01' });
  repos.catalog.setCurrentSeason('basketball', 'bk_teste_2027_28');
  const next = generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
  assert.equal(next.stats.created, 5); // só os ativos
  const after = db.all('SELECT id, overall, attributes_json FROM cards WHERE season_id = ? ORDER BY id', [oldSeason.id]);
  assert.deepEqual(strip(after), strip(beforeSeason)); // temporada antiga intacta
  db.close();
});

const CSV_HEADER = 'record_id,name,birth_date,overall,position,tier,series,three_point,speed,steal,badges,game_version,evidence_url';

test('importação CSV preserva overall, atributos e badges com fonte, classe, data e versão', async () => {
  const { repos, db } = await memoryDb();
  seedPlayers(repos, 'basketball', 3);
  const csv = [CSV_HEADER,
    'r1,Jogador Teste 1,1991-03-02,88,PG,Teste Tier,Série Teste,91,84,70,"Arremesso Teste:ouro;Defesa Teste:2",NBA 2K27,https://exemplo-comunidade.test/carta/1'].join('\n');
  const opts = { sport: 'basketball', source: { id: 'user_comunidade_teste', name: 'Comunidade Teste', license: 'uso pessoal (teste)', kind: 'community' } };
  const out = importCards(db, repos, csv, opts);
  assert.equal(out.stats.created, 1);
  assert.equal(out.stats.matched_by['name+birth_date'], 1);
  const card = repos.cards.search('basketball', { kind: 'imported' }).cards[0];
  assert.equal(card.overall, 88);
  assert.deepEqual(card.attributes, { three_point: 91, steal: 70, speed: 84 });
  assert.equal(card.attributes_complete, 0);
  assert.deepEqual(card.badges.map((b) => [b.name, b.level]), [['Arremesso Teste', 'ouro'], ['Defesa Teste', 'prata']]);
  assert.equal(card.origin, 'community');
  assert.equal(card.source_id, 'user_comunidade_teste');
  assert.equal(card.game_version, 'NBA 2K27');
  assert.equal(card.card_series, 'Série Teste');
  assert.equal(card.extra_attributes.source_tier, 'Teste Tier'); // tier desconhecido não vira raridade inventada
  assert.equal(card.evidence.url, 'https://exemplo-comunidade.test/carta/1');
  assert.match(card.evidence.file_sha256, /^[0-9a-f]{64}$/);
  assert.ok(card.imported_at);
  assert.equal(describeOrigin(card, repos.catalog.getDataSource(card.source_id)).label, 'Comunidade: Comunidade Teste');

  // reimportar igual: nada muda; mudar o overall: nova versão, antiga preservada
  assert.equal(importCards(db, repos, csv, opts).stats.unchanged, 1);
  const v2 = importCards(db, repos, csv.replace(',88,PG,', ',90,PG,'), opts);
  assert.equal(v2.stats.versioned, 1);
  const old = repos.cards.get(card.id);
  assert.equal(old.overall, 88);
  assert.ok(old.superseded_by);
  assert.equal(repos.cards.get(old.superseded_by).overall, 90);
  db.close();
});

test('"oficial" só com evidência em domínio oficial; sem ela a carta fica como do usuário', async () => {
  assert.equal(classifyOrigin('basketball', 'official', 'https://nba.2k.com/2k27/ratings/').origin, 'official');
  assert.equal(classifyOrigin('basketball', 'official', 'https://www.2kratings.com/x').origin, 'user');
  assert.equal(classifyOrigin('basketball', 'official', 'https://nba.2k.com.exemplo.test/').origin, 'user');
  assert.equal(classifyOrigin('basketball', 'official', null).origin, 'user');
  assert.equal(classifyOrigin('basketball', 'community', null).origin, 'community');

  const { repos, db } = await memoryDb();
  const [p1] = seedPlayers(repos, 'basketball', 1);
  const typed = createManualCard(db, repos, { sport: 'basketball', player_id: p1.id, overall: 90, position: 'PG', kind: 'official', record_id: 'm1' });
  assert.equal(typed.card.origin, 'user');
  assert.equal(typed.card.requested_origin, 'official');
  assert.match(typed.card.evidence.downgrade_reason, /Sem URL de evidência oficial/);
  assert.equal(typed.stats.downgraded, 1);
  const proven = createManualCard(db, repos, { sport: 'basketball', player_id: p1.id, overall: 91, position: 'PG', kind: 'official', record_id: 'm2',
    evidence: { url: 'https://nba.2k.com/2k27/ratings/', note: 'conferido na página oficial' } });
  assert.equal(proven.card.origin, 'official');
  assert.equal(proven.card.evidence.official_url, 'https://nba.2k.com/2k27/ratings/');
  assert.equal(describeOrigin(proven.card).kind, 'official');
  // planilha inteira declarada "official" sem evidência: tudo rebaixado
  const sheet = importCards(db, repos, `${CSV_HEADER}\nr9,Jogador Teste 1,1991-03-02,85,PG,,,80,80,80,,,\n`,
    { sport: 'basketball', source: { id: 'user_planilha_teste', name: 'Planilha Teste', license: 'digitado', kind: 'official' } });
  assert.deepEqual(sheet.stats.origin, { user: 1 });
  db.close();
});

test('nome sozinho não liga a carta: vai para a fila de revisão, que pode ligar ou ignorar', async () => {
  const { repos, db } = await memoryDb();
  const [p1] = seedPlayers(repos, 'basketball', 2);
  // homônimo para forçar ambiguidade
  repos.players.upsertFromSource({ sport: 'basketball', source_id: 'demo', external_id: 'demo-homonimo', full_name: 'Jogador Teste 1', is_demo: true, height_cm: 230 });
  const csv = ['name,overall,position,three_point', 'Jogador Teste 1,80,PG,75', 'Ninguém Teste,70,C,60', 'Jogador Teste 2,77,SG,70'].join('\n');
  const opts = { sport: 'basketball', source: { id: 'user_revisao_teste', name: 'Revisão Teste', license: 'teste', kind: 'user' } };
  const out = importCards(db, repos, csv, opts);
  assert.equal(out.stats.created, 0);
  assert.equal(out.stats.review, 3);
  const reviews = repos.cards.listReviews('basketball', { status: 'pending' });
  const items = reviews.items ?? reviews;
  const reasons = items.map((r) => r.reason).sort();
  assert.deepEqual(reasons, ['not_found', 'only_name', 'only_name']);
  // reimportar não duplica a fila
  assert.equal(importCards(db, repos, csv, opts).stats.review_already_pending, 3);

  const amb = items.find((r) => r.row.name === 'Jogador Teste 1');
  assert.equal(amb.candidates.length, 2);
  const linked = resolveReview(db, repos, amb.id, { action: 'link', playerId: p1.id });
  assert.equal(linked.review.status, 'linked');
  assert.equal(linked.card.player_id, p1.id);
  assert.equal(linked.card.overall, 80);
  const nf = items.find((r) => r.reason === 'not_found');
  assert.equal(resolveReview(db, repos, nf.id, { action: 'ignore' }).review.status, 'ignored');
  assert.throws(() => resolveReview(db, repos, nf.id, { action: 'ignore' }), /já foi resolvida/);
  db.close();
});

test('presets 2kcn e 2kratings_csv (fixtures sintéticas)', async () => {
  const { repos, db } = await memoryDb();
  seedPlayers(repos, 'basketball', 3);
  const kcn = JSON.stringify({
    '/players/teste-1': { url: 'https://exemplo.test/players/teste-1', player_id: 4242, name: 'Jogador Teste 2', team: '', height_cm: 192,
      overall: 86, position: 'SG', tier: 17, collection: 'Coleção Teste', parsed_at: '2026-12-01T00:00:00Z',
      attrs: { 'Three Point': 88, Speed: 80, 'Shot IQ': 77 }, badges: { 'Deadeye Teste': 4, 'Nada Teste': 0 } },
  });
  const a = importCards(db, repos, kcn, { sport: 'basketball', preset: '2kcn', gameVersion: 'NBA 2K27',
    source: { id: 'user_2kcn_teste', name: '2kcn Teste', license: 'sem licença declarada (uso pessoal)', kind: 'community' } });
  assert.equal(a.stats.created, 1);
  assert.equal(a.stats.matched_by['name+height'], 1);
  const c = repos.cards.search('basketball', { kind: 'imported' }).cards[0];
  assert.equal(c.extra_attributes.source_player_id, 4242); // id do 2kdb não vira player_id do KJH
  assert.equal(c.extra_attributes.source_tier, '17');
  assert.equal(c.extra_attributes.shot_iq, 77);
  assert.deepEqual(c.badges, [{ id: 'deadeye_teste', name: 'Deadeye Teste', level: 'hall_fama' }]);
  assert.equal(c.card_series, 'Coleção Teste');
  assert.equal(c.game_version, 'NBA 2K27');

  const kr = ['name,birth_date,overall,position_1,three_point_shot,speed,stamina,badge_deadeye_teste,badge_vazio_teste',
    'Jogador Teste 3,1993-03-04,81,PF,70,72,90,Gold,'].join('\n');
  const b = importCards(db, repos, kr, { sport: 'basketball', preset: '2kratings_csv', gameVersion: 'NBA 2K25',
    source: { id: 'user_kaggle_teste', name: 'Planilha Kaggle Teste', license: 'conforme página do dataset', kind: 'community' } });
  assert.equal(b.stats.created, 1);
  const k = repos.cards.search('basketball', { kind: 'imported', origin: 'community', limit: 10 }).cards.find((x) => x.source_id === 'user_kaggle_teste');
  assert.equal(k.position, 'PF');
  assert.deepEqual(k.attributes, { three_point: 70, speed: 72 });
  assert.equal(k.extra_attributes.stamina, 90);
  assert.deepEqual(k.badges, [{ id: 'deadeye_teste', name: 'Deadeye Teste', level: 'ouro' }]);
  db.close();
});

test('mapeamento de colunas aceita planilhas com outros nomes sem mudar código', async () => {
  const { repos, db } = await memoryDb();
  seedPlayers(repos, 'basketball', 2);
  const csv = ['Nome Completo,Nasc,OVR Final,Pos,Bola de 3', 'Jogador Teste 1,1991-03-02,83,PG,88'].join('\n');
  const out = importCards(db, repos, csv, { sport: 'basketball', columns: 'Nome Completo=name,Nasc=birth_date,OVR Final=overall,Pos=position,Bola de 3=three_point',
    source: { id: 'user_map_teste', name: 'Map', license: 'teste', kind: 'user' } });
  assert.equal(out.stats.created, 1);
  const c = repos.cards.search('basketball', { kind: 'imported' }).cards[0];
  assert.equal(c.overall, 83);
  assert.deepEqual(c.attributes, { three_point: 88 });
  assert.throws(() => importCards(db, repos, csv, { sport: 'basketball', columns: { 'OVR Final': 'inventado' },
    source: { id: 'user_map_teste', name: 'Map', license: 'teste', kind: 'user' } }), /Mapeamento inválido/);
  db.close();
});

test('linha inválida aborta a importação inteira, salvo allowPartial', async () => {
  const { repos, db } = await memoryDb();
  seedPlayers(repos, 'basketball', 2);
  const csv = ['name,birth_date,overall,position', 'Jogador Teste 1,1991-03-02,80,PG', 'Jogador Teste 2,1992-03-03,180,XX'].join('\n');
  const opts = { sport: 'basketball', source: { id: 'user_parcial_teste', name: 'Parcial', license: 'teste', kind: 'user' } };
  assert.throws(() => importCards(db, repos, csv, opts), /nada foi gravado/);
  assert.equal(countCards(db, "kind = 'imported'"), 0);
  const ok = importCards(db, repos, csv, { ...opts, allowPartial: true });
  assert.equal(ok.stats.created, 1);
  assert.equal(ok.stats.errors.length, 1);
  db.close();
});

test('promoção: idempotente, só cartas completas, nova carta ligada à base', async () => {
  const { repos, db } = await memoryDb();
  const players = seedPlayers(repos, 'football', 8);
  generateBaseCards(db, repos, 'football', { trigger: 'test' });
  // carta importada parcial não entra (o bônus não inventa atributos)
  createManualCard(db, repos, { sport: 'football', player_id: players[0].id, overall: 99, position: 'ATA', kind: 'user', record_id: 'parcial', attributes: { pace: 99 } });
  const promo = repos.promotions.create({ sport: 'football', name: 'Destaque Teste', rarity_id: 'fb_destaque',
    config: { selection: { top: 3, origins: ['project', 'user'] }, boost: { attributes: 4 } } });
  const r1 = applyPromotion(db, repos, promo.id);
  assert.equal(r1.stats.created, 3);
  assert.equal(applyPromotion(db, repos, promo.id).stats.already, 3);
  for (const id of r1.created) {
    const c = repos.cards.get(id);
    const base = repos.cards.get(c.parent_card_id);
    assert.equal(c.kind, 'promotion');
    assert.equal(c.rarity_id, 'fb_destaque');
    assert.equal(base.kind, 'base');
    assert.ok(c.overall >= base.overall);
    for (const [k, v] of Object.entries(base.attributes)) assert.equal(c.attributes[k], Math.min(99, v + 4));
  }
  assert.throws(() => repos.promotions.create({ sport: 'football', name: 'X', rarity_id: 'bk_t01_ouro' }), /Raridade inválida/);
  db.close();
});

test('evolução cria carta nova, preserva a original e registra o histórico', async () => {
  const { repos, db } = await memoryDb();
  seedPlayers(repos, 'football', 12);
  generateBaseCards(db, repos, 'football', { trigger: 'test' });
  const evo = repos.evolutions.get('evo_fb_arrancada');
  const base = repos.cards.search('football', { limit: 100 }).cards
    .find((c) => evo.requirements.positions.includes(c.position) && c.overall <= evo.requirements.max_overall);
  assert.ok(base, 'precisa de uma carta elegível na população sintética');
  const user = repos.users.create({ username: 'testeevo', pin: '1234' });
  const owned = repos.collection.grant(user.id, base.id, { via: 'admin' });
  const ue = startEvolution(db, repos, { userId: user.id, userCardId: owned.id, evolutionId: evo.id });
  assert.throws(() => startEvolution(db, repos, { userId: user.id, userCardId: owned.id, evolutionId: evo.id }), /bloqueada/);

  assert.equal(recordProgress(db, repos, ue.id, { matches_played: 1 }).completedLevels.length, 0);
  const l1 = recordProgress(db, repos, ue.id, { matches_played: 1 });
  assert.equal(l1.completedLevels.length, 1);
  const evolved = repos.cards.get(l1.completedLevels[0].to_card_id);
  assert.equal(evolved.kind, 'evolution');
  assert.equal(evolved.rarity_id, 'fb_evolucao');
  assert.equal(evolved.parent_card_id, base.id);
  assert.equal(evolved.attributes.pace, Math.min(99, base.attributes.pace + 3));
  assert.equal(evolved.is_obtainable, 0);
  assert.deepEqual(repos.cards.get(base.id).attributes, base.attributes); // original intacta
  assert.equal(db.get('SELECT card_id FROM user_cards WHERE id = ?', [owned.id]).card_id, evolved.id);

  // gols marcados no nível 1 não contam para o nível 2
  const l2 = recordProgress(db, repos, ue.id, { goals: 3 });
  assert.equal(l2.completedLevels.length, 1);
  assert.equal(l2.userEvolution.status, 'completed');
  assert.equal(db.get('SELECT locked FROM user_cards WHERE id = ?', [owned.id]).locked, 0);
  assert.equal(repos.evolutions.history(ue.id).length, 2);
  assert.throws(() => recordProgress(db, repos, ue.id, { goals: 1 }), /não está ativa/);
  assert.throws(() => cancelEvolution(db, repos, ue.id, user.id), /não está ativa/);
  db.close();
});

test('API: lista de cartas separa origens e o detalhe mostra rótulo, evidência e versões', async () => {
  const ctx = await memoryDb();
  const { repos, db } = ctx;
  const [p1] = seedPlayers(repos, 'basketball', 4);
  generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
  createManualCard(db, repos, { sport: 'basketball', player_id: p1.id, overall: 90, position: 'PG', kind: 'official', record_id: 'api1' });
  const server = createServer(ctx);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const all = await (await fetch(`${base}/api/basketball/cards?limit=50`)).json();
    assert.equal(all.total, 5);
    const user = await (await fetch(`${base}/api/basketball/cards?origin=user`)).json();
    assert.equal(user.total, 1);
    assert.equal(user.cards[0].origin_info.label, 'Digitado pelo usuário: Cadastro manual');
    assert.match(user.cards[0].origin_info.note, /Sem URL de evidência oficial/);
    const proj = all.cards.find((c) => c.origin === 'project');
    assert.equal(proj.origin_info.label, 'Estimado pelo modelo KJH');
    assert.match(proj.origin_info.note, /Não é rating oficial/);
    const detail = await (await fetch(`${base}/api/cards/${proj.id}`)).json();
    assert.equal(detail.player.id, proj.player_id);
    assert.ok(detail.rarity.name);
    assert.deepEqual(detail.previous_versions, []);
    const player = await (await fetch(`${base}/api/players/${p1.id}`)).json();
    assert.equal(player.cards.length, 2);
    assert.equal((await fetch(`${base}/api/cards/nao_existe`)).status, 404);
    const evos = await (await fetch(`${base}/api/basketball/evolutions`)).json();
    assert.ok(evos.every((e) => e.sport === 'basketball') && evos.length >= 2);
    // admin: gerar de novo não muda nada
    const gen = await (await fetch(`${base}/api/admin/cards/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sport: 'basketball' }) })).json();
    assert.equal(gen.stats.unchanged, 4);
    const bad = await fetch(`${base}/api/admin/cards/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sport: 'basketball', content: 'name,overall,position\nX,500,PG', source: { id: 'user_x', name: 'X', license: 'x' } }) });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
    db.close();
  }
});

test('distribuição no seed real do basquete: faixa plausível, lendas no topo, nada acima do teto', async () => {
  const { readSnapshotFile, applySnapshot } = await import('../server/import/apply.js');
  const { SEED_DIR } = await import('../server/import/service.js');
  const path = await import('node:path');
  const { repos, db } = await memoryDb();
  applySnapshot(db, repos, readSnapshotFile(path.join(SEED_DIR, 'basketball.wikidata.json')), { trigger: 'test' });
  const out = generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
  assert.ok(out.stats.created > 500);
  const cur = db.all("SELECT c.overall, p.is_legend FROM cards c JOIN players p ON p.id = c.player_id WHERE c.kind IN ('base','legend') ORDER BY c.overall");
  const q = (f) => cur.filter((c) => !c.is_legend)[Math.floor(f * (cur.filter((c) => !c.is_legend).length - 1))].overall;
  assert.ok(q(0.5) >= 68 && q(0.5) <= 78, `mediana ${q(0.5)}`);
  assert.ok(q(0.99) <= 92);
  assert.ok(cur.filter((c) => c.is_legend).every((c) => c.overall >= 86));
  assert.ok(cur.every((c) => c.overall <= 96));
  db.close();
});

test('curadoria das lendas: técnicos e artistas do seed do futebol não viram carta obtenível (cópias ficam)', async () => {
  const { readSnapshotFile, applySnapshot } = await import('../server/import/apply.js');
  const { SEED_DIR } = await import('../server/import/service.js');
  const { applyLegendReview, excludedLegendIds } = await import('../server/cards/legends.js');
  const path = await import('node:path');
  const { repos, db } = await memoryDb();
  applySnapshot(db, repos, readSnapshotFile(path.join(SEED_DIR, 'football.wikidata.json')), { trigger: 'test' });
  const excluded = [...excludedLegendIds('football')];
  assert.ok(excluded.includes('Q83106') && excluded.includes('Q122003'), 'Klopp e Julio Iglesias na lista');
  const out = generateBaseCards(db, repos, 'football', { trigger: 'test' });
  assert.ok(out.stats.excluded_legends >= 6);
  const cardsOf = (qids) => db.all(`SELECT p.display_name, c.is_obtainable FROM cards c JOIN players p ON p.id = c.player_id
    WHERE c.superseded_by IS NULL AND p.external_id IN (${qids.map(() => '?').join(',')})`, qids);
  assert.deepEqual(cardsOf(excluded), [], 'gerando do zero: nenhuma carta para os excluídos');
  // banco antigo (cartas geradas antes da curadoria): a abertura do servidor tira dos pacotes, sem apagar
  const klopp = db.get("SELECT id FROM players WHERE external_id = 'Q83106'");
  const legendRarity = db.get("SELECT rarity_id, season_id FROM cards WHERE kind = 'legend' LIMIT 1");
  const old = repos.cards.create({ sport: 'football', player_id: klopp.id, rarity_id: legendRarity.rarity_id, season_id: legendRarity.season_id,
    overall: 92, position: 'ZAG', attributes: { pace: 80, shooting: 70, passing: 75, dribbling: 72, defending: 85, physical: 84 }, rating_model: 'teste', origin: 'project', kind: 'legend', source_id: 'kjh_model' });
  const user = repos.users.create({ username: 'dono_klopp', pin: '1234' });
  repos.collection.grant(user.id, old.id, { via: 'admin' });
  assert.equal(applyLegendReview(db), 1);
  assert.equal(applyLegendReview(db), 0, 'rodar de novo não muda nada');
  assert.deepEqual(cardsOf(['Q83106']), [{ display_name: 'Jürgen Klopp', is_obtainable: 0 }]);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE card_id = ?', [old.id]).n, 1, 'quem já tinha continua com a carta');
  // lendas de verdade continuam
  assert.ok(cardsOf(['Q12897', 'Q1835']).every((c) => c.is_obtainable === 1) && cardsOf(['Q12897', 'Q1835']).length === 2, 'Pelé e Zidane continuam');
  db.close();
});
