import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs, basketballAttrs } from './helpers.js';

test('um jogador pode ter várias cartas independentes', async () => {
  const { db, repos } = await memoryDb();
  const p = demoPlayer(repos, 'football');
  const base = demoCard(repos, 'football', p, { overall: 80 });
  const special = demoCard(repos, 'football', p, { rarity_id: 'fb_selecao_rodada', overall: 84, attributes: footballAttrs(84) });
  const versions = repos.cards.listByPlayer(p.id);
  assert.deepEqual(versions.map((c) => c.id), [special.id, base.id]);
  assert.equal(repos.cards.get(base.id).overall, 80);
  db.close();
});

test('cartas são imutáveis e não podem ser apagadas', async () => {
  const { db, repos } = await memoryDb();
  const c = demoCard(repos, 'football', demoPlayer(repos, 'football'));
  assert.throws(() => db.run('UPDATE cards SET overall = 99 WHERE id = ?', [c.id]), /immutable/);
  assert.throws(() => db.run('UPDATE cards SET attributes_json = ? WHERE id = ?', ['{}', c.id]), /immutable/);
  assert.throws(() => db.run('DELETE FROM cards WHERE id = ?', [c.id]), /cannot be deleted/);
  assert.ok(repos.cards.setObtainable(c.id, false));
  assert.equal(repos.cards.get(c.id).is_obtainable, 0);
  db.close();
});

test('nova versão preserva a original (evolução/temporada)', async () => {
  const { db, repos } = await memoryDb();
  const orig = demoCard(repos, 'football', demoPlayer(repos, 'football'));
  const evo = repos.cards.createVersion(orig.id, { rarity_id: 'fb_evolucao', overall: 83, attributes: { pace: 90 } });
  assert.equal(evo.parent_card_id, orig.id);
  assert.equal(evo.attributes.pace, 90);
  assert.equal(evo.attributes.shooting, 80);
  assert.equal(repos.cards.get(orig.id).overall, 80);
  db.close();
});

test('carta não pode misturar esportes', async () => {
  const { db, repos } = await memoryDb();
  const bk = demoPlayer(repos, 'basketball');
  assert.throws(
    () => demoCard(repos, 'football', bk),
    /card sport must match player sport/,
  );
  const fb = demoPlayer(repos, 'football');
  assert.throws(() => demoCard(repos, 'football', fb, { rarity_id: 'bk_t05_ametista' }), /rarity sport/);
  db.close();
});

test('validação de atributos por esporte e posição', async () => {
  const { db, repos } = await memoryDb();
  const fb = demoPlayer(repos, 'football');
  // goleiro usa o conjunto de goleiro
  assert.ok(demoCard(repos, 'football', fb, { position: 'GOL', attributes: goalkeeperAttrs(75), overall: 75 }));
  assert.throws(() => demoCard(repos, 'football', fb, { position: 'GOL' }), /Atributos inválidos/);
  assert.throws(() => demoCard(repos, 'football', fb, { position: 'XYZ' }), /Posição inválida/);
  assert.throws(() => demoCard(repos, 'football', fb, { overall: 101 }), /Overall inválido/);
  assert.throws(() => demoCard(repos, 'football', fb, { attributes: { ...footballAttrs(), pace: 0 } }), /fora do intervalo/);
  assert.throws(() => demoCard(repos, 'football', fb, { rating_model: '' }), /rating_model/);
  // basquete exige os 21 atributos
  const bk = demoPlayer(repos, 'basketball');
  const card = demoCard(repos, 'basketball', bk, { badges: [{ id: 'arremessador', level: 'ouro' }] });
  assert.equal(Object.keys(card.attributes).length, 21);
  const attrs = basketballAttrs();
  delete attrs.vertical;
  assert.throws(() => demoCard(repos, 'basketball', bk, { attributes: attrs }), /Faltando: \[vertical\]/);
  db.close();
});

test('upsert de jogador registra origem e histórico de alterações', async () => {
  const { db, repos } = await memoryDb();
  const runId = repos.sync.start({ sourceId: 'demo', sport: 'football', trigger: 'test' });
  const base = { sport: 'football', source_id: 'demo', external_id: 'x1', full_name: 'Demo Um', is_demo: true, primary_position: 'MC' };
  const r1 = repos.players.upsertFromSource(base, { syncRunId: runId });
  assert.equal(r1.change, 'insert');
  assert.equal(r1.player.source_id, 'demo');
  assert.equal(r1.player.is_demo, 1);
  const r2 = repos.players.upsertFromSource(base, { syncRunId: runId });
  assert.equal(r2.change, 'unchanged');
  const r3 = repos.players.upsertFromSource({ ...base, primary_position: 'VOL', height_cm: 180 }, { syncRunId: runId });
  assert.equal(r3.change, 'update');
  assert.deepEqual(r3.fields.sort(), ['height_cm', 'primary_position']);
  const hist = repos.players.history(r1.player.id);
  assert.deepEqual(hist.map((h) => h.change_type), ['insert', 'update', 'update']);
  assert.equal(hist.find((h) => h.field === 'primary_position').old_value, 'MC');
  repos.sync.finish(runId, { status: 'success', stats: { inserted: 1, updated: 1 } });
  assert.equal(repos.sync.lastSuccess('demo', 'football').id, runId);
  assert.equal(repos.sync.changes(runId).length, 3);
  db.close();
});

test('desativar jogador mantém o registro e as cartas', async () => {
  const { db, repos } = await memoryDb();
  const p = demoPlayer(repos, 'basketball');
  const c = demoCard(repos, 'basketball', p);
  assert.ok(repos.players.deactivate(p.id, { sourceId: 'demo' }));
  assert.equal(repos.players.get(p.id).is_active, 0);
  assert.ok(repos.cards.get(c.id));
  assert.equal(repos.players.deactivate(p.id), false);
  db.close();
});

test('detalhes específicos de cada esporte', async () => {
  const { db, repos } = await memoryDb();
  const fb = demoPlayer(repos, 'football', 2, { details: { preferred_foot: 'left', caps: 10 } });
  const bk = demoPlayer(repos, 'basketball', 2, { details: { draft_year: 2020, draft_pick: 3 } });
  assert.equal(repos.players.get(fb.id).details.preferred_foot, 'left');
  assert.equal(repos.players.get(bk.id).details.draft_pick, 3);
  db.close();
});

test('jogador exige origem (source_id + external_id)', async () => {
  const { db, repos } = await memoryDb();
  assert.throws(() => repos.players.upsertFromSource({ sport: 'football', full_name: 'Sem origem' }), /source_id/);
  assert.throws(
    () => repos.players.upsertFromSource({ sport: 'football', source_id: 'fonte_inexistente', external_id: '1', full_name: 'X' }),
    /FOREIGN KEY/,
  );
  db.close();
});

test('estatísticas reais por temporada e fonte', async () => {
  const { db, repos } = await memoryDb();
  const p = demoPlayer(repos, 'basketball');
  repos.players.saveSeasonStats({ player_id: p.id, season_id: 'bk_2026_27', source_id: 'demo', stats: { pts: 10 } });
  repos.players.saveSeasonStats({ player_id: p.id, season_id: 'bk_2026_27', source_id: 'demo', stats: { pts: 12 } });
  const s = repos.players.seasonStats(p.id);
  assert.equal(s.length, 1);
  assert.equal(s[0].stats.pts, 12);
  db.close();
});
